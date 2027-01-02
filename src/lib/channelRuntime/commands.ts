/**
 * Owner slash-commands. Each command is one entry in COMMANDS; adding or
 * removing a command touches nothing else (update DESCRIPTIONS to match).
 */
import type { BotKind, Channel } from "@/types/domain";
import type { ChannelRef } from "@/lib/security/approval";
import { commandText } from "@/lib/shared/bots";
import { logger } from "@/lib/platform/log";
import { invoke } from "@/lib/platform";
import { sendImageToChannel } from "@/lib/tools";
import { useConversations } from "@/stores/conversations";
import { useSettings } from "@/stores/settings";
import { settleWhere, trustKey, pendingActions } from "./approvals";
import { removeOwner } from "./pairing";
import { abortChat, stillPaired } from "./runs";
import { chatKeyOf, isPack, quiet, rt, sendText, type Host, type InboundMessage } from "./send";
import { isRestricted, runtimeFor } from "@/lib/security/agentPermissions";

const DESCRIPTIONS = {
  pending: "show questions waiting for your answer",
  status: "what I’m doing right now",
  stop: "stop the current task",
  new: "start a fresh conversation",
  live: "three pictures of your screen, five seconds apart",
  screenshot: "a picture of your screen right now",
  lock: "stop “Allow 15 min” early",
  unpair: "disconnect this chat",
};

export const helpFor = (kind: BotKind) =>
  [
    "Just message me what you need — I'll do it and report back.",
    "I only stop to ask about things that matter, like deleting or installing something.",
    "To pick who answers in a team, start with their @Name.",
    "",
    ...Object.entries(DESCRIPTIONS).map(([name, does]) => `${commandText(kind, name)} — ${does}`),
  ].join("\n");

export interface CommandContext {
  /** The agent or pack this bot fronts. */
  host: Host;
  channel: Channel;
  ref: ChannelRef;
  msg: InboundMessage;
  chatKey: string;
}

type Command = (c: CommandContext) => void | Promise<void>;

function remoteState({ host, channel, chatKey, ref }: CommandContext): string {
  const settings = useSettings.getState();
  const until = rt().trustUntil[trustKey(ref)] ?? 0;
  const busy = !!rt().busy[chatKey];
  const labels = {
    library: settings.provider?.model ?? "Model library",
    "claude-code": "Claude Code",
    api: "Claude API",
    codex: "Codex CLI",
  };
  const who = isPack(host)
    ? `${host.name} · ${host.agents.map((a) => `${a.name}${a.status === "paused" ? " (paused)" : ""}`).join(", ")}`
    : `${host.name} · ${labels[runtimeFor(host, settings.runtime)]}`;
  return [
    who,
    busy
      ? `Working on something (send ${commandText(ref.kind, "stop")} to cancel)`
      : "Free, waiting for your next message",
    channel.remoteControl
      ? "I can use your Mac, and ask before anything important"
      : "I can chat, but not use your Mac",
    until > Date.now()
      ? `You allowed everything until ${new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
      : "",
    settings.keepAwake ? "Your Mac is being kept awake" : "Your Mac may go to sleep, and then I can’t answer",
  ]
    .filter(Boolean)
    .join("\n");
}

const help: Command = ({ host, ref }) =>
  quiet(
    sendText(
      ref,
      `${host.name} — ${isPack(host) ? host.agents.map((a) => a.name).join(", ") : host.role}\n\n${helpFor(ref.kind)}`,
    ),
  );

const log = logger("channels");
const NO_SCREEN =
  "⚠️ I couldn’t take a picture of your screen. Pebble Agents may need permission: System Settings, Privacy & Security, Screen Recording.";
const live = new Map<string, AbortController>();
async function sendFrames({ ref, host, chatKey }: CommandContext, controller: AbortController) {
  const allowed = () => {
    const current = stillPaired(host, ref);
    return (
      !controller.signal.aborted &&
      current &&
      (isPack(current) ? current.agents.length > 0 && !current.agents.some(isRestricted) : !isRestricted(current))
    );
  };
  try {
    if (!allowed()) {
      await sendText(ref, "I can’t show your screen here. Turn on Remote control for this bot in Pebble Agents first.");
      return;
    }
    for (let i = 1; i <= 3; i++) {
      if (!allowed()) return;
      const shot = await invoke<{ path: string }>("screen_capture");
      if (!allowed()) return;
      await sendImageToChannel(ref, shot.path, "Live screen " + i + " of 3");
      if (i < 3) await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  } catch (e) {
    log.warn("live screen failed", { error: e });
    if (allowed()) quiet(sendText(ref, NO_SCREEN));
  } finally {
    if (live.get(chatKey) === controller) live.delete(chatKey);
  }
}

const COMMANDS: Record<string, Command> = {
  start: help,
  help,
  pending: ({ ref }) => quiet(sendText(ref, pendingActions(ref).join("\n\n") || "Nothing is waiting for your answer.")),
  status: (c) => quiet(sendText(c.ref, remoteState(c))),
  live: (c) => {
    if (live.has(c.chatKey)) return;
    const controller = new AbortController();
    live.set(c.chatKey, controller);
    void sendFrames(c, controller);
  },
  stop: ({ ref, chatKey }) => {
    const screen = live.get(chatKey);
    screen?.abort();
    live.delete(chatKey);
    if (screen) quiet(sendText(ref, "Screen updates stopped."));
    settleWhere((r) => chatKeyOf(r) === chatKey, "no");
    if (!abortChat(chatKey) && !screen) quiet(sendText(ref, "Nothing is running."));
  },
  new: ({ host, ref, msg, chatKey }) => {
    const origin = { kind: ref.kind, key: chatKey, from: msg.from };
    if (isPack(host)) useConversations.getState().newConversation("", origin, host.id);
    else useConversations.getState().newConversation(host.id, origin);
    quiet(sendText(ref, "Started a fresh conversation."));
  },
  lock: ({ ref, chatKey }) => {
    rt().setTrust(trustKey(ref), null);
    rt().setTrust(chatKey, null);
    quiet(sendText(ref, "🔒 Done. I’ll ask before anything important again."));
  },
  unpair: ({ host, channel, ref, msg }) => {
    removeOwner(host.id, channel, msg.sender_id);
    rt().log(ref.key, "security", `${msg.from} unpaired`);
    quiet(sendText(ref, "Disconnected. Pair again from Pebble Agents any time."));
  },
  screenshot: async ({ channel, ref, host }) => {
    if (isPack(host) ? host.agents.length > 0 && host.agents.every(isRestricted) : isRestricted(host)) {
      quiet(sendText(ref, "I’m not allowed to see your screen."));
      return;
    }
    if (!channel.remoteControl) {
      quiet(
        sendText(
          ref,
          "I can’t see your screen yet. In Pebble Agents on your Mac, open Phone access and turn on Remote control.",
        ),
      );
      return;
    }
    // An owner asking for it directly is the approval.
    try {
      const shot = await invoke<{ path: string }>("screen_capture");
      await sendImageToChannel(ref, shot.path, "Your screen");
    } catch (e) {
      log.warn("screenshot failed", { error: e });
      quiet(sendText(ref, NO_SCREEN));
    }
  },
};

/** The command a message invokes, if any (`/stop`, `/stop@bot`). */
export function commandFor(text: string): Command | undefined {
  const name = /^\/(\w+)(?:@\w+)?\b/.exec(text)?.[1]?.toLowerCase();
  return name && Object.prototype.hasOwnProperty.call(COMMANDS, name) ? COMMANDS[name] : undefined;
}
