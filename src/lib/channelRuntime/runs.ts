/** Turning an owner's message into a conversation turn, one task per chat. */
import type { ErrorKind } from "@/types/domain";
import type { ChannelRef } from "@/lib/security/approval";
import { invoke } from "@/lib/platform";
import { logger } from "@/lib/platform/log";
import { commandText } from "@/lib/shared/bots";
import { classifyError, errorMessage, recoveryMessage } from "@/lib/shared/runError";
import { forPhone, wantsCode } from "@/lib/shared/phoneText";
import { runConversationTurn } from "@/lib/engine/conversationTurn";
import { pickAgent, runPackTurn } from "@/lib/engine/packTurn";
import { isRestricted } from "@/lib/security/agentPermissions";
import { useConversations } from "@/stores/conversations";
import { useGaps } from "@/stores/gaps";
import { useSettings } from "@/stores/settings";
import { transcribe } from "@/lib/models/localVoice";
import { hasPendingFor, remoteApprove } from "./approvals";
import { chatKeyOf, hostChannels, isPack, quiet, rt, sendText, type Host, type InboundMessage } from "./send";
import { channelKey } from "@/stores/channelRuntime";

/** "typing…" expires after ~5s where there is one; refresh just before. */
const TYPING_REFRESH_MS = 4500;
const LOG_PREVIEW_CHARS = 140;

/** Where the shared wording assumes the reader is at the Mac. */
const PROBLEMS: Partial<Record<ErrorKind, string>> = {
  auth: "I can’t reach my AI account. Open Pebble Agents on your Mac and reconnect it.",
  other:
    "Something went wrong and I couldn’t finish. Try again, or open Pebble Agents on your Mac to see what happened.",
};

const controllers = new Map<string, AbortController>();
const queues = new Map<string, Promise<void>>();

/** Cancel the task running in a chat. Returns whether one was running. */
export function abortChat(chatKey: string): boolean {
  const running = controllers.get(chatKey);
  running?.abort();
  return !!running;
}

/** Fetch an owner's attachments into ~/Downloads/Pebble Agents; returns local paths. */
async function fetchFiles(ref: ChannelRef, files: InboundMessage["files"]): Promise<string[]> {
  const paths: string[] = [];
  for (const f of files) {
    try {
      paths.push(
        await invoke<string>("channel_fetch_file", {
          kind: ref.kind,
          token: ref.token,
          fileRef: f.file_ref,
          name: f.name,
        }),
      );
    } catch (e) {
      rt().log(ref.key, "system", `Couldn't download ${f.name}: ${errorMessage(e)}`);
    }
  }
  return paths;
}

function promptFor(msg: InboundMessage, paths: string[]): string {
  const files = paths.length
    ? `\n\n[The user sent ${paths.length} file(s), saved on this computer at:\n${paths.map((p) => `- ${p}`).join("\n")}]`
    : "";
  return (msg.text || "(no text — see the attached files)") + files;
}

/** Paused: an agent that is, or a pack with agents that all are (an empty pack says so itself). */
const paused = (host: Host) =>
  isPack(host) ? host.agents.length > 0 && host.agents.every((a) => a.status === "paused") : host.status === "paused";

async function runForChat(host: Host, ref: ChannelRef, msg: InboundMessage): Promise<void> {
  const chatKey = chatKeyOf(ref);
  if (paused(host)) {
    quiet(sendText(ref, `${host.name} is paused. Resume it in Pebble Agents to pick this up.`));
    rt().log(ref.key, "system", `Ignored a message: ${host.name} is paused`);
    return;
  }
  if (isPack(host) && !host.agents.length) {
    quiet(sendText(ref, `${host.name} has no agents yet. Add one in Pebble Agents on your Mac.`));
    return;
  }
  const controller = new AbortController();
  controllers.set(chatKey, controller);
  rt().setBusy(chatKey, true);

  const typing = () => quiet(invoke("channel_typing", { kind: ref.kind, token: ref.token, chatId: ref.chatId }));
  typing();
  const typingTimer = setInterval(typing, TYPING_REFRESH_MS);

  try {
    const voice = msg.files.find((f) => f.voice);
    if (voice) {
      const { voiceKey, localMedia } = useSettings.getState();
      const localVoice = localMedia?.voice;
      if (
        (!voiceKey && !localVoice) ||
        !ref.remote ||
        msg.files.length !== 1 ||
        msg.text.trim() ||
        (isPack(host) ? host.agents.some(isRestricted) : isRestricted(host))
      ) {
        await sendText(
          ref,
          "I can’t listen to that yet. Send one voice note on its own, and make sure voice is set up in Pebble Agents under Models and Remote control is on for this bot.",
        );
        return;
      }
      const fetched = await invoke<string>("channel_fetch_file", {
        kind: ref.kind,
        token: ref.token,
        fileRef: voice.file_ref,
        name: voice.name,
        ...(localVoice ? { voiceLocal: true } : { voiceKey }),
      });
      const transcript = localVoice
        ? await transcribe(localVoice, Uint8Array.from(atob(fetched), (c) => c.charCodeAt(0)).buffer)
        : fetched;
      controller.signal.throwIfAborted();
      if (!stillPaired(host, ref)) return;
      const decision = await remoteApprove({
        channel: ref,
        signal: controller.signal,
        fresh: true,
        title: "Run this voice request?",
        body: transcript,
        phone: { wants: `do what you said: “${transcript.trim()}”` },
      });
      if (decision !== "ok" || !stillPaired(host, ref) || controller.signal.aborted) return;
      msg = { ...msg, text: transcript, files: [] };
    }
    const origin = { kind: ref.kind, key: chatKey, from: msg.from };
    const conversations = useConversations.getState();
    const conversationId = isPack(host)
      ? conversations.packConversationFor(host.id, origin)
      : conversations.conversationFor(host.id, origin);
    const responder = isPack(host)
      ? pickAgent(host, conversations.get(conversationId)?.messages ?? [], msg.text)
      : host;
    const prompt = isRestricted(responder)
      ? (msg.text || "I sent attachments.") +
        (msg.files.length ? "\n\n[Attachments are unavailable to this assistant.]" : "")
      : promptFor(msg, await fetchFiles(ref, msg.files));
    const opts = {
      trigger: "channel" as const,
      signal: controller.signal,
      channel: ref,
      headless: true,
      summary: () => `${ref.kind}: ${msg.text.slice(0, 50)}`,
    };
    // A pack's bot talks to the pack chat: the right agent answers, `@Name`
    // picks one, and teammates can help — the same as at the desk.
    const result = isPack(host)
      ? await runPackTurn(host, conversationId, prompt, opts)
      : await runConversationTurn(host, conversationId, prompt, opts);
    const reply = (wantsCode(msg.text) ? result.text : forPhone(result.text)) || "Done.";
    await sendText(ref, reply);
    rt().log(ref.key, "out", reply.slice(0, LOG_PREVIEW_CHARS));
  } catch (err) {
    const kind = classifyError(err);
    quiet(sendText(ref, kind === "cancelled" ? "Stopped." : `⚠️ ${PROBLEMS[kind] ?? recoveryMessage(kind)}`));
    rt().log(ref.key, "system", errorMessage(err).slice(0, LOG_PREVIEW_CHARS));
  } finally {
    clearInterval(typingTimer);
    controllers.delete(chatKey);
    rt().setBusy(chatKey, false);
  }
}

const latest = (host: Host): Host | undefined =>
  isPack(host) ? useGaps.getState().findGap(host.id) : useGaps.getState().findAgent(host.id)?.agent;

export function stillPaired(host: Host, ref: ChannelRef) {
  const current = latest(host);
  return current &&
    rt().running[ref.key] &&
    hostChannels(current).some(
      (c) =>
        channelKey(current.id, c.id) === ref.key &&
        c.status === "active" &&
        c.remoteControl &&
        c.token === ref.token &&
        c.owners?.some((o) => o.id === ref.senderId && o.chatId === ref.chatId),
    )
    ? current
    : undefined;
}

/** One task at a time per chat; later messages wait their turn. */
export function enqueue(host: Host, ref: ChannelRef, msg: InboundMessage): void {
  const chatKey = chatKeyOf(ref);
  if (rt().busy[chatKey]) {
    const stop = commandText(ref.kind, "stop");
    quiet(
      sendText(
        ref,
        hasPendingFor(chatKey)
          ? `I’m waiting for your answer to the question above. I’ll get to this message after that. Send ${stop} to cancel instead.`
          : `Got it. I’ll start on this as soon as I finish what I’m doing. Send ${stop} to cancel that.`,
      ),
    );
  }
  const prev = queues.get(chatKey) ?? Promise.resolve();
  // Re-read the host when the task starts: a queued message should see edits made since.
  const next = prev.then(() => {
    const current = latest(host);
    if (!current) return;
    const channel = hostChannels(current).find(
      (c) =>
        channelKey(current.id, c.id) === ref.key &&
        c.status === "active" &&
        c.token === ref.token &&
        c.owners?.some((owner) => owner.id === msg.sender_id && owner.chatId === msg.chat_id),
    );
    if (channel) return runForChat(current, { ...ref, remote: !!channel.remoteControl }, msg);
  });
  // Settled either way: one message that failed must not drop the ones behind it.
  const settled = next
    .catch((error) => logger("channels").error("message failed", { error }))
    .finally(() => {
      if (queues.get(chatKey) === settled) queues.delete(chatKey);
    });
  queues.set(chatKey, settled);
}
