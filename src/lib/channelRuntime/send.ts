/** Outbound messages and the shared bits every channel module reads. */
import type { Agent, Channel, Gap } from "@/types/domain";
import type { ChannelRef } from "@/lib/security/approval";
import { invoke } from "@/lib/platform";
import { useChannelRuntime } from "@/stores/channelRuntime";
import { logger } from "@/lib/platform/log";

export interface InboundMessage {
  channel_id: string;
  chat_id: string;
  sender_id: string;
  from: string;
  text: string;
  kind: "message" | "callback";
  mentioned?: boolean;
  files: { file_ref: string; name: string; voice?: boolean }[];
}

export const rt = () => useChannelRuntime.getState();

/** Who a phone bot belongs to: one agent, or a whole pack (whose messages go to the pack chat). */
export type Host = Agent | Gap;
export const isPack = (h: Host): h is Gap => "agents" in h;
export const hostChannels = (h: Host): Channel[] => h.channels ?? [];
export const chatKeyOf = (ref: Pick<ChannelRef, "key" | "chatId">) => `${ref.key}:${ref.chatId}`;

const log = logger("channels");

/** Fire and forget: a failed notification must never break the flow that sent it, but it is logged. */
export const quiet = (p: Promise<unknown>) => void p.catch((error) => log.warn("background send failed", { error }));

/** Send text (chunked natively); buttons ride on the last chunk. Discord has none. */
export async function sendText(ref: ChannelRef, text: string, buttons?: [string, string][]): Promise<string> {
  if (ref.kind === "discord") {
    return invoke<string>("discord_send_bot", { token: ref.token, channelId: ref.chatId, text });
  }
  if (ref.kind === "slack") {
    return invoke<string>("slack_send", { token: ref.token, chatId: ref.chatId, text, buttons: buttons ?? null });
  }
  const id = await invoke<number>("telegram_send", {
    token: ref.token,
    chatId: ref.chatId,
    text,
    buttons: buttons ?? null,
  });
  return String(id);
}

/** Replace a prompt's text, dropping its buttons. On Discord it posts anew. */
export async function updateText(ref: ChannelRef, messageId: string, text: string): Promise<void> {
  if (ref.kind === "telegram" && messageId && messageId !== "0") {
    await invoke("telegram_edit", { token: ref.token, chatId: ref.chatId, messageId: Number(messageId), text });
  } else if (ref.kind === "slack" && messageId) {
    await invoke("slack_edit", { token: ref.token, chatId: ref.chatId, messageId, text });
  } else {
    await sendText(ref, text);
  }
}

/** Send a one-off message to a Discord channel via an incoming webhook. */
export async function discordSend(webhook: string, text: string): Promise<void> {
  await invoke("discord_send", { webhook, text });
}
