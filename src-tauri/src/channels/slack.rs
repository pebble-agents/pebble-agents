//! Slack bot over Socket Mode: this Mac dials out to Slack and events arrive
//! on that WebSocket, so nothing here needs a public address or a server.
//!
//! Two tokens, both kept on this device: the app-level one (`xapp-`) opens the
//! socket, the bot one (`xoxb-`) reads names and files and posts replies.

use std::collections::{HashMap, VecDeque};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde_json::Value;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

use super::files::read_file_capped;
use super::*;

type Socket = WebSocket<MaybeTlsStream<TcpStream>>;

/// How long a read waits before the stop flag is looked at again.
const READ_SLICE: Duration = Duration::from_secs(1);
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(15);
/// Quiet for this long: ask whether Slack is still there.
const PING_AFTER: Duration = Duration::from_secs(30);
/// Quiet for this long, ping included: the connection is dead (the Mac slept,
/// the network changed). Open a new one.
const GIVE_UP_AFTER: Duration = Duration::from_secs(60);
const MAX_BACKOFF_SECS: u64 = 30;
/// Event ids remembered so that a redelivered event does not run twice.
const SEEN_EVENTS: usize = 500;

/* --------------------------------- Web API -------------------------------- */

/// What a Slack error code means for the person setting the bot up.
fn explain(reply: &Value) -> String {
    match reply["error"].as_str().unwrap_or("") {
        "" => "Slack sent an answer that made no sense. Try again.".into(),
        "invalid_auth" | "not_authed" | "token_revoked" | "token_expired" | "account_inactive" => {
            "Slack rejected the token. Copy it again from your Slack app's settings.".into()
        }
        "not_allowed_token_type" => "That is the wrong kind of Slack token.".into(),
        "missing_scope" => format!(
            "The Slack app is missing a permission ({}). Add it, then reinstall the app.",
            reply["needed"].as_str().unwrap_or("unknown")
        ),
        "not_in_channel" | "channel_not_found" => "The bot is not in that Slack channel. Invite it there first.".into(),
        code => format!("Slack refused: {code}"),
    }
}

/// Call a Web API method. Slack answers 200 even when it refuses, so `ok` is
/// what counts. A rate limit is waited out twice before giving up.
fn slack_call(token: &str, method: &str, form: &[(&str, &str)]) -> Result<Value, String> {
    let token = token.trim();
    let url = format!("{}/{method}", slack_api());
    let agent = ureq_agent();
    let mut waits = 0;
    let resp = loop {
        let sent = agent
            .post(&url)
            .set("Authorization", &format!("Bearer {token}"))
            .send_form(form);
        match sent {
            Err(ureq::Error::Status(429, resp)) if waits < 2 => {
                waits += 1;
                let secs: u64 = resp.header("Retry-After").and_then(|v| v.parse().ok()).unwrap_or(1);
                std::thread::sleep(Duration::from_secs(secs.clamp(1, 30)));
            }
            other => break other.map_err(|e| format!("Could not reach Slack: {}", redact(e, token)))?,
        }
    };
    let reply: Value = serde_json::from_str(&resp.into_string().unwrap_or_default()).unwrap_or_default();
    if reply["ok"].as_bool() == Some(true) {
        Ok(reply)
    } else {
        Err(explain(&reply))
    }
}

/* --------------------------------- Socket --------------------------------- */

/// Ask Slack for a fresh, single-use WebSocket address and connect to it.
fn connect(app_token: &str) -> Result<Socket, String> {
    let reply = slack_call(app_token, "apps.connections.open", &[])?;
    connect_to(reply["url"].as_str().unwrap_or(""))
}

/// Errors never quote the address: it carries a ticket that opens the socket.
fn connect_to(url: &str) -> Result<Socket, String> {
    const FAILED: &str = "Could not open the live connection to Slack. Check your network.";
    let (scheme, rest) = url.split_once("://").ok_or(FAILED)?;
    // Only a local fake (see api_root) may be reached without TLS.
    if scheme != "wss" && !cfg!(debug_assertions) {
        return Err(FAILED.into());
    }
    let host = rest.split(['/', '?']).next().unwrap_or("");
    let address = if host.contains(':') {
        host.to_string()
    } else {
        format!("{host}:443")
    };
    let tcp = address
        .to_socket_addrs()
        .map_err(|_| FAILED)?
        .find_map(|a| TcpStream::connect_timeout(&a, HANDSHAKE_TIMEOUT).ok())
        .ok_or(FAILED)?;
    let settings = tcp.try_clone().map_err(|_| FAILED)?;
    let _ = settings.set_read_timeout(Some(HANDSHAKE_TIMEOUT));
    let _ = settings.set_write_timeout(Some(HANDSHAKE_TIMEOUT));
    let (socket, _) = tungstenite::client_tls(url, tcp).map_err(|_| FAILED)?;
    settings.set_read_timeout(Some(READ_SLICE)).map_err(|_| FAILED)?;
    Ok(socket)
}

/// One bot's view of the event stream. It outlives any single connection:
/// Slack replaces those every few hours and redelivers what went missing.
struct Listener {
    channel_id: String,
    token: String,
    bot_id: String,
    /// Channels the owner listed. Direct messages to the bot always count.
    allowed: Vec<String>,
    /// Unix seconds; anything written earlier is not acted on (see telegram.rs).
    since: i64,
    seen: VecDeque<String>,
    names: HashMap<String, String>,
}

impl Listener {
    /// Serve one connection until it ends or the bot is stopped.
    fn listen(&mut self, mut socket: Socket, running: &AtomicBool, mut emit: impl FnMut(InboundMessage)) {
        let mut heard = Instant::now();
        let mut pinged = false;
        while running.load(Ordering::Relaxed) && heard.elapsed() < GIVE_UP_AFTER {
            let text = match socket.read() {
                Ok(Message::Text(text)) => text,
                Ok(Message::Close(_)) => break,
                Ok(_) => {
                    heard = Instant::now();
                    pinged = false;
                    continue;
                }
                Err(tungstenite::Error::Io(e))
                    if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) =>
                {
                    if !pinged && heard.elapsed() > PING_AFTER {
                        pinged = true;
                        if socket.send(Message::Ping(Vec::new().into())).is_err() {
                            return;
                        }
                    }
                    continue;
                }
                Err(_) => return,
            };
            heard = Instant::now();
            pinged = false;
            let Ok(envelope) = serde_json::from_str::<Value>(text.as_str()) else {
                continue;
            };
            // Slack resends anything not acknowledged within three seconds, so
            // this comes before any work.
            if let Some(id) = envelope["envelope_id"].as_str() {
                let ack = serde_json::json!({ "envelope_id": id }).to_string();
                if socket.send(Message::text(ack)).is_err() {
                    return;
                }
            }
            if envelope["type"].as_str() == Some("disconnect") {
                break;
            }
            // Stopped while this was in flight: nothing more may run.
            if !running.load(Ordering::Relaxed) {
                break;
            }
            if let Some(message) = self.inbound(&envelope) {
                emit(message);
            }
        }
        let _ = socket.close(None);
        let _ = socket.flush();
    }

    fn inbound(&mut self, envelope: &Value) -> Option<InboundMessage> {
        let payload = &envelope["payload"];
        match envelope["type"].as_str()? {
            "interactive" => slack_press(&self.channel_id, payload),
            "events_api" => {
                let id = payload["event_id"].as_str()?.to_string();
                if self.seen.contains(&id) {
                    return None;
                }
                self.seen.push_back(id);
                if self.seen.len() > SEEN_EVENTS {
                    self.seen.pop_front();
                }
                let mut message = self.message(&payload["event"])?;
                message.from = self.name_of(&message.sender_id);
                Some(message)
            }
            _ => None,
        }
    }

    /// Turn a message event into an inbound message, or None to ignore it.
    fn message(&self, event: &Value) -> Option<InboundMessage> {
        // Edits, deletions, joins and the like arrive as subtypes.
        let plain = matches!(
            event["subtype"].as_str(),
            None | Some("file_share" | "thread_broadcast")
        );
        if event["type"].as_str() != Some("message") || !plain {
            return None;
        }
        // Never react to bots (including ourselves): it would loop.
        let sender = event["user"].as_str()?;
        if event["bot_id"].is_string() || sender == self.bot_id {
            return None;
        }
        let sent_at: i64 = event["ts"].as_str()?.split('.').next()?.parse().ok()?;
        if sent_at < self.since {
            return None;
        }
        let chat = event["channel"].as_str()?;
        let direct = event["channel_type"].as_str() == Some("im");
        if !direct && !self.allowed.iter().any(|c| c == chat) {
            return None;
        }
        let raw = event["text"].as_str().unwrap_or("");
        let text = plain_text(raw, &self.bot_id);
        let files = slack_files(event);
        if text.is_empty() && files.is_empty() {
            return None;
        }
        Some(InboundMessage {
            channel_id: self.channel_id.clone(),
            chat_id: chat.into(),
            sender_id: sender.into(),
            from: sender.into(),
            text,
            kind: "message".into(),
            mentioned: Some(direct || mentions(raw, &self.bot_id)),
            files,
        })
    }

    /// Events carry only a user id. Falls back to it when Slack won't say more.
    fn name_of(&mut self, user: &str) -> String {
        if let Some(name) = self.names.get(user) {
            return name.clone();
        }
        let Ok(reply) = slack_call(&self.token, "users.info", &[("user", user)]) else {
            return user.into();
        };
        let info = &reply["user"];
        let name = [
            &info["profile"]["display_name"],
            &info["profile"]["real_name"],
            &info["name"],
        ]
        .iter()
        .find_map(|v| v.as_str().filter(|s| !s.is_empty()))
        .unwrap_or(user)
        .to_string();
        self.names.insert(user.into(), name.clone());
        name
    }
}

/// A button press on an approval. Whether it may answer is decided in the webview.
fn slack_press(channel_id: &str, payload: &Value) -> Option<InboundMessage> {
    if payload["type"].as_str() != Some("block_actions") {
        return None;
    }
    let user = &payload["user"];
    let id = user["id"].as_str()?;
    Some(InboundMessage {
        channel_id: channel_id.into(),
        chat_id: payload["channel"]["id"].as_str()?.into(),
        sender_id: id.into(),
        from: user["username"].as_str().unwrap_or(id).into(),
        text: payload["actions"][0]["value"].as_str()?.into(),
        kind: "callback".into(),
        mentioned: None,
        files: vec![],
    })
}

fn slack_files(event: &Value) -> Vec<FileRef> {
    let Some(files) = event["files"].as_array() else {
        return vec![];
    };
    files
        .iter()
        .filter_map(|f| {
            Some(FileRef {
                // Slack's clips are not the Ogg voice notes the app can transcribe.
                voice: false,
                file_ref: f["url_private_download"].as_str().or(f["url_private"].as_str())?.into(),
                name: f["name"].as_str().unwrap_or("attachment").into(),
            })
        })
        .collect()
}

/* ---------------------------------- Text ---------------------------------- */

fn mentions(raw: &str, bot_id: &str) -> bool {
    raw.contains(&format!("<@{bot_id}>")) || raw.contains(&format!("<@{bot_id}|"))
}

/// Slack's markup (`<@U1>`, `<https://…|label>`, `&amp;`) as a person reads it,
/// without the bot's own mention.
fn plain_text(raw: &str, bot_id: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(start) = rest.find('<') {
        let Some(len) = rest[start..].find('>') else { break };
        out.push_str(&rest[..start]);
        let inner = &rest[start + 1..start + len];
        let (target, label) = inner.split_once('|').unwrap_or((inner, ""));
        rest = &rest[start + len + 1..];
        if target.strip_prefix('@') == Some(bot_id) {
            continue;
        }
        let shown = match target.chars().next() {
            Some(sign @ ('@' | '#')) if !label.is_empty() => format!("{sign}{label}"),
            Some('@' | '#') => target.to_string(),
            Some('!') if !label.is_empty() => label.to_string(),
            Some('!') => format!("@{}", &target[1..]),
            _ if label.is_empty() => target.to_string(),
            _ if target.starts_with("mailto:") || target.starts_with("tel:") => label.to_string(),
            _ if target.contains(label) => target.to_string(),
            _ => format!("{label} ({target})"),
        };
        out.push_str(&shown);
    }
    out.push_str(rest);
    out.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .trim()
        .to_string()
}

/// Keep `<!channel>`, `<@U1>` and links in an agent's words from meaning
/// anything to Slack.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/* -------------------------------- Commands -------------------------------- */

/// Sleep, but wake up promptly when the bot is stopped.
fn pause(running: &AtomicBool, secs: u64) {
    for _ in 0..secs * 4 {
        if !running.load(Ordering::Relaxed) {
            return;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Connect a Slack bot. Both tokens are tried before this returns, so a typo
/// fails here and not as a bot that never hears anything.
#[tauri::command]
pub async fn slack_start(
    app: tauri::AppHandle,
    state: State<'_, ChannelState>,
    channel_id: String,
    token: String,
    app_token: String,
    allowed_channels: Vec<String>,
) -> Result<BotInfo, String> {
    let token = token.trim().to_string();
    let app_token = app_token.trim().to_string();
    if !token.starts_with("xoxb-") {
        return Err("The bot token starts with xoxb-. Copy it from OAuth & Permissions in your Slack app.".into());
    }
    if !app_token.starts_with("xapp-") {
        return Err(
            "The app-level token starts with xapp-. Create it under Basic Information in your Slack app.".into(),
        );
    }

    let (me, socket) = {
        let (token, app_token) = (token.clone(), app_token.clone());
        tauri::async_runtime::spawn_blocking(move || -> Result<(BotInfo, Socket), String> {
            let reply = slack_call(&token, "auth.test", &[]).map_err(|e| format!("Bot token: {e}"))?;
            let me = BotInfo {
                id: reply["user_id"]
                    .as_str()
                    .filter(|id| !id.is_empty())
                    .ok_or("Slack did not say who this bot is.")?
                    .into(),
                username: reply["user"].as_str().unwrap_or("").into(),
            };
            let socket = connect(&app_token).map_err(|e| format!("App-level token: {e}"))?;
            Ok((me, socket))
        })
        .await
        .map_err(|e| e.to_string())??
    };

    let running = {
        let mut bots = state.running.lock().unwrap();
        if bots.contains_key(&channel_id) {
            return Ok(me); // already running
        }
        let flag = Arc::new(AtomicBool::new(true));
        bots.insert(channel_id.clone(), flag.clone());
        flag
    };

    let mut listener = Listener {
        channel_id,
        token,
        bot_id: me.id.clone(),
        allowed: allowed_channels,
        since: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0),
        seen: VecDeque::new(),
        names: HashMap::new(),
    };
    std::thread::spawn(move || {
        let mut next = Ok(socket);
        let mut backoff = 1;
        loop {
            let started = Instant::now();
            if let Ok(socket) = next {
                listener.listen(socket, &running, |message| {
                    let _ = app.emit("channel://message", message);
                });
            }
            // A connection that lasted was a routine refresh: be quick about it.
            backoff = if started.elapsed() > GIVE_UP_AFTER {
                1
            } else {
                (backoff * 2).min(MAX_BACKOFF_SECS)
            };
            pause(&running, backoff);
            if !running.load(Ordering::Relaxed) {
                return;
            }
            next = connect(&app_token);
        }
    });

    Ok(me)
}

/// One button: `[label, value]`.
type Button = (String, String);

/// Post a (possibly long) message. Buttons, if any, ride on the last part.
/// Returns that part's timestamp, which is how Slack names a message.
#[tauri::command]
pub async fn slack_send(
    token: String,
    chat_id: String,
    text: String,
    buttons: Option<Vec<Button>>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let chunks = chunk_text(&text, SLACK_CHUNK);
        let last = chunks.len() - 1;
        let mut ts = String::new();
        for (i, chunk) in chunks.iter().enumerate() {
            let body = escape(chunk);
            let mut form = vec![
                ("channel", chat_id.as_str()),
                ("text", body.as_str()),
                // Shown exactly as written: "*.txt" in an approval must not turn into bold.
                ("mrkdwn", "false"),
                ("parse", "none"),
                ("unfurl_links", "false"),
                ("unfurl_media", "false"),
            ];
            let row = buttons
                .as_ref()
                .filter(|b| i == last && !b.is_empty())
                .map(|b| button_row(b));
            if let Some(row) = &row {
                form.push(("attachments", row));
            }
            let reply = slack_call(&token, "chat.postMessage", &form)?;
            ts = reply["ts"]
                .as_str()
                .filter(|ts| !ts.is_empty())
                .ok_or("Slack did not confirm delivery.")?
                .to_string();
        }
        Ok(ts)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Buttons go in an attachment, so the message's own text stays its body.
fn button_row(buttons: &[Button]) -> String {
    let elements: Vec<Value> = buttons
        .iter()
        .map(|(label, value)| {
            serde_json::json!({
                "type": "button",
                "text": { "type": "plain_text", "text": label },
                "action_id": value,
                "value": value,
            })
        })
        .collect();
    serde_json::json!([{ "blocks": [{ "type": "actions", "elements": elements }] }]).to_string()
}

/// Replace a sent message's text and drop its buttons (an answered approval).
#[tauri::command]
pub async fn slack_edit(token: String, chat_id: String, message_id: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let body = escape(&chunk_text(&text, SLACK_CHUNK).remove(0));
        let form = [
            ("channel", chat_id.as_str()),
            ("ts", message_id.as_str()),
            ("text", body.as_str()),
            ("parse", "none"),
            ("attachments", "[]"),
        ];
        slack_call(&token, "chat.update", &form).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Upload a local file to a Slack conversation: ask where to put it, put it
/// there, then share it.
#[tauri::command]
pub async fn slack_send_file(
    token: String,
    chat_id: String,
    path: String,
    caption: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (bytes, filename) = read_file_capped(&path)?;
        let length = bytes.len().to_string();
        let slot = slack_call(
            &token,
            "files.getUploadURLExternal",
            &[("filename", &filename), ("length", &length)],
        )?;
        let (Some(url), Some(id)) = (slot["upload_url"].as_str(), slot["file_id"].as_str()) else {
            return Err("Slack did not accept the file.".into());
        };
        // The address is a one-time key to the upload, so errors don't quote it.
        ureq_agent()
            .post(url)
            .set("Content-Type", "application/octet-stream")
            .send_bytes(&bytes)
            .map_err(|_| "The upload to Slack failed.")?;
        let files = serde_json::json!([{ "id": id, "title": filename }]).to_string();
        let comment = escape(caption.as_deref().unwrap_or(""));
        let mut form = vec![("files", files.as_str()), ("channel_id", chat_id.as_str())];
        if !comment.is_empty() {
            form.push(("initial_comment", &comment));
        }
        slack_call(&token, "files.completeUploadExternal", &form).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::channels::files::channel_fetch_file;
    use serde_json::json;
    use std::net::TcpListener;
    use std::thread::JoinHandle;

    /// `FORGE_SLACK_API` is process-wide, so tests touching it take turns.
    static API_ENV: Mutex<()> = Mutex::new(());

    struct Fake {
        _turn: std::sync::MutexGuard<'static, ()>,
        root: String,
        seen: JoinHandle<Vec<String>>,
    }

    /// A stand-in for Slack that gives these answers in order. "ROOT" in an
    /// answer becomes its own address.
    fn fake(answers: Vec<(u16, &'static str)>) -> Fake {
        let turn = API_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let server = tiny_http::Server::http("127.0.0.1:0").expect("bind");
        let root = format!("http://{}", server.server_addr().to_ip().expect("ip"));
        std::env::set_var("FORGE_SLACK_API", &root);
        let own = root.clone();
        let seen = std::thread::spawn(move || {
            answers
                .into_iter()
                .map(|(status, body)| {
                    let mut req = server.recv().expect("request");
                    let auth = req
                        .headers()
                        .iter()
                        .find(|h| h.field.equiv("Authorization"))
                        .map(|h| h.value.to_string())
                        .unwrap_or_default();
                    let mut sent = String::new();
                    let _ = req.as_reader().read_to_string(&mut sent);
                    let line = format!("{} [{auth}] {sent}", req.url());
                    req.respond(tiny_http::Response::from_string(body.replace("ROOT", &own)).with_status_code(status))
                        .expect("respond");
                    line
                })
                .collect()
        });
        Fake {
            _turn: turn,
            root,
            seen,
        }
    }

    impl Fake {
        fn requests(self) -> Vec<String> {
            let seen = self.seen.join().unwrap();
            std::env::remove_var("FORGE_SLACK_API");
            seen
        }
    }

    fn listener() -> Listener {
        Listener {
            channel_id: "c".into(),
            token: "xoxb-1".into(),
            bot_id: "B".into(),
            allowed: vec!["C1".into()],
            since: 1000,
            seen: VecDeque::new(),
            names: HashMap::from([("U1".into(), "Ada".into())]),
        }
    }

    fn event(over: Value) -> Value {
        let mut event = json!({
            "type": "message", "user": "U1", "channel": "D1", "channel_type": "im", "ts": "1000.0001", "text": "hi"
        });
        for (k, v) in over.as_object().unwrap() {
            event[k] = v.clone();
        }
        event
    }

    #[test]
    fn only_direct_messages_and_listed_channels_get_through() {
        let l = listener();
        assert_eq!(l.message(&event(json!({}))).unwrap().chat_id, "D1");
        let in_channel = |id: &str| l.message(&event(json!({ "channel": id, "channel_type": "channel" })));
        assert_eq!(in_channel("C1").unwrap().chat_id, "C1");
        assert!(in_channel("C2").is_none(), "a channel nobody listed must stay silent");
    }

    #[test]
    fn bots_edits_and_old_messages_are_ignored() {
        let l = listener();
        for over in [
            json!({ "bot_id": "B9" }),
            json!({ "user": "B" }),
            json!({ "subtype": "message_changed" }),
            json!({ "subtype": "channel_join" }),
            json!({ "ts": "999.9999" }),
            json!({ "text": "" }),
        ] {
            assert!(l.message(&event(over.clone())).is_none(), "{over}");
        }
        assert!(l
            .message(&event(json!({ "subtype": "thread_broadcast", "bot_id": null })))
            .is_some());
    }

    #[test]
    fn a_mention_is_noticed_and_removed() {
        let l = listener();
        let say = |text: &str| {
            let m = l
                .message(&event(
                    json!({ "channel": "C1", "channel_type": "channel", "text": text }),
                ))
                .unwrap();
            (m.text, m.mentioned)
        };
        assert_eq!(say("<@B> open my notes"), ("open my notes".into(), Some(true)));
        assert_eq!(say("<@B2> hello"), ("@B2 hello".into(), Some(false)));
        // A direct message is addressed to the bot already.
        assert_eq!(l.message(&event(json!({}))).unwrap().mentioned, Some(true));
    }

    #[test]
    fn slack_markup_reads_as_plain_text() {
        for (raw, want) in [
            ("a &lt;b&gt; &amp;amp; c", "a <b> &amp; c"),
            ("see <https://x.dev/a?b=1&amp;c=2>", "see https://x.dev/a?b=1&c=2"),
            ("<https://x.dev|x.dev>", "https://x.dev"),
            ("<https://x.dev|the docs>", "the docs (https://x.dev)"),
            ("<mailto:a@b.co|a@b.co>", "a@b.co"),
            ("<#C1|general> <!here> <@U2|bo>", "#general @here @bo"),
            ("2 < 3", "2 < 3"),
        ] {
            assert_eq!(plain_text(raw, "B"), want);
        }
    }

    #[test]
    fn attachments_are_referenced_not_fetched() {
        let m = listener()
            .message(&event(json!({
                "subtype": "file_share", "text": "",
                "files": [
                    { "name": "a.pdf", "url_private_download": "https://files.slack.com/a.pdf" },
                    { "id": "F2", "file_access": "check_file_info" }
                ]
            })))
            .unwrap();
        assert_eq!(
            m.files,
            vec![FileRef {
                voice: false,
                file_ref: "https://files.slack.com/a.pdf".into(),
                name: "a.pdf".into()
            }]
        );
    }

    #[test]
    fn a_button_press_arrives_as_a_callback() {
        let press = json!({
            "type": "block_actions", "user": { "id": "U1", "username": "ada" }, "channel": { "id": "D1" },
            "actions": [{ "value": "fa:ok:abc" }]
        });
        let m = slack_press("c", &press).unwrap();
        assert_eq!(
            (
                m.kind.as_str(),
                m.text.as_str(),
                m.sender_id.as_str(),
                m.chat_id.as_str()
            ),
            ("callback", "fa:ok:abc", "U1", "D1")
        );
    }

    /// Serves one WebSocket: sends `frames`, collects as many acknowledgements.
    fn fake_socket(frames: Vec<Value>, acks: usize) -> (Socket, JoinHandle<Vec<String>>) {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("ws://{}/?ticket=1", server.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let mut ws = tungstenite::accept(server.accept().unwrap().0).unwrap();
            for frame in frames {
                ws.send(Message::text(frame.to_string())).unwrap();
            }
            let got = (0..acks)
                .map(|_| ws.read().unwrap().into_text().unwrap().to_string())
                .collect();
            // Wait for the other side to leave.
            while ws.read().is_ok() {}
            got
        });
        (connect_to(&url).unwrap(), handle)
    }

    #[test]
    fn every_event_is_acknowledged_but_a_redelivered_one_runs_once() {
        let envelope = |id: &str, event_id: &str| {
            json!({
                "type": "events_api", "envelope_id": id,
                "payload": { "event_id": event_id, "event": event(json!({ "text": "delete it" })) }
            })
        };
        let mut l = listener();
        let running = AtomicBool::new(true);
        let mut got = vec![];

        let first = vec![
            json!({ "type": "hello" }),
            envelope("e1", "Ev1"),
            envelope("e2", "Ev1"),
            json!({ "type": "disconnect", "reason": "refresh_requested" }),
        ];
        let (socket, server) = fake_socket(first, 2);
        l.listen(socket, &running, |m| got.push(m));
        assert_eq!(
            server.join().unwrap(),
            [r#"{"envelope_id":"e1"}"#, r#"{"envelope_id":"e2"}"#]
        );

        // Sent again over the connection that replaces it.
        let (socket, server) = fake_socket(vec![envelope("e3", "Ev1"), json!({ "type": "disconnect" })], 1);
        l.listen(socket, &running, |m| got.push(m));
        server.join().unwrap();

        assert_eq!(got.len(), 1);
        assert_eq!((got[0].text.as_str(), got[0].from.as_str()), ("delete it", "Ada"));
    }

    #[test]
    fn stopping_closes_a_quiet_connection_promptly() {
        let (socket, server) = fake_socket(vec![], 0);
        let running = Arc::new(AtomicBool::new(true));
        let flag = running.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            flag.store(false, Ordering::Relaxed);
        });
        let started = Instant::now();
        listener().listen(socket, &running, |_| panic!("nothing was sent"));
        assert!(started.elapsed() < Duration::from_secs(5));
        server.join().unwrap();
    }

    /// rustls panics here if a dependency ever brings a second crypto provider,
    /// and a panic in a release build ends the app.
    #[test]
    fn a_secure_connection_that_fails_is_an_error_without_the_ticket() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("wss://{}/?ticket=SECRET", server.local_addr().unwrap());
        std::thread::spawn(move || drop(server.accept()));
        let err = connect_to(&url).err().unwrap();
        assert!(!err.contains("SECRET"), "{err}");
    }

    #[test]
    fn a_message_is_sent_as_written_with_buttons_on_it() {
        let slack = fake(vec![(200, r#"{"ok":true,"ts":"17.5"}"#)]);
        let ts = tauri::async_runtime::block_on(slack_send(
            "xoxb-1".into(),
            "D1".into(),
            "rm <!channel>".into(),
            Some(vec![("Allow".into(), "fa:ok:abc".into())]),
        ))
        .unwrap();
        assert_eq!(ts, "17.5");
        let seen = &slack.requests()[0];
        assert!(seen.starts_with("/chat.postMessage [Bearer xoxb-1]"), "{seen}");
        assert!(seen.contains("text=rm+%26lt%3B%21channel%26gt%3B"), "{seen}");
        assert!(seen.contains("mrkdwn=false"), "{seen}");
        assert!(
            seen.contains("attachments=") && seen.contains("fa%3Aok%3Aabc"),
            "{seen}"
        );
    }

    #[test]
    fn a_refusal_is_an_error_even_though_slack_answers_200() {
        let slack = fake(vec![(
            200,
            r#"{"ok":false,"error":"missing_scope","needed":"chat:write"}"#,
        )]);
        let err = tauri::async_runtime::block_on(slack_send("xoxb-SECRET".into(), "D1".into(), "hi".into(), None))
            .unwrap_err();
        slack.requests();
        assert!(err.contains("chat:write"), "{err}");
        assert!(!err.contains("SECRET"), "{err}");
    }

    #[test]
    fn a_file_is_uploaded_then_shared() {
        let path = std::env::temp_dir().join(format!("forge-slack-{}.txt", std::process::id()));
        std::fs::write(&path, b"hello").unwrap();
        let slack = fake(vec![
            (200, r#"{"ok":true,"upload_url":"ROOT/upload","file_id":"F1"}"#),
            (200, "OK"),
            (200, r#"{"ok":true}"#),
        ]);
        let sent = tauri::async_runtime::block_on(slack_send_file(
            "xoxb-1".into(),
            "D1".into(),
            path.to_string_lossy().into(),
            Some("Your screen".into()),
        ));
        let _ = std::fs::remove_file(&path);
        sent.unwrap();
        let seen = slack.requests();
        assert!(
            seen[0].starts_with("/files.getUploadURLExternal") && seen[0].contains("length=5"),
            "{seen:?}"
        );
        // The upload address is its own key: the bot token stays out of it.
        assert_eq!(seen[1], "/upload [] hello");
        assert!(
            seen[2].contains("channel_id=D1") && seen[2].contains("initial_comment=Your+screen"),
            "{seen:?}"
        );
    }

    fn fetch(url: String) -> Result<String, String> {
        tauri::async_runtime::block_on(channel_fetch_file(
            "slack".into(),
            "xoxb-1".into(),
            url,
            "a.txt".into(),
            None,
            Some(true),
        ))
    }

    #[test]
    fn the_bot_token_is_only_ever_sent_to_slacks_file_host() {
        let _turn = API_ENV.lock().unwrap_or_else(|e| e.into_inner());
        for url in [
            "https://evil.example/a",
            "https://files.slack.com.evil.example/a",
            "http://files.slack.com/a",
            "https://files.slack.com@evil.example/a",
        ] {
            assert!(fetch(url.into()).unwrap_err().contains("unexpected host"), "{url}");
        }
    }

    #[test]
    fn a_private_file_is_fetched_with_the_token_and_a_login_page_is_not_a_file() {
        let slack = fake(vec![(200, "OggS voice"), (302, "sign in")]);
        let root = slack.root.clone();
        assert!(fetch(format!("{root}/a")).is_ok());
        assert!(fetch(format!("{root}/a")).unwrap_err().contains("files:read"));
        assert_eq!(slack.requests()[0], "/a [Bearer xoxb-1] ");
    }
}
