/** The messaging apps a bot can live on, and what differs between them in words. */
import type { BotKind, Channel } from "@/types/domain";

export const BOT_NAME: Record<BotKind, string> = { telegram: "Telegram", discord: "Discord", slack: "Slack" };

export const isBotKind = (kind: Channel["kind"]): kind is BotKind => kind in BOT_NAME;

/** How a command is typed there. Slack keeps every message that starts with "/" for itself. */
export const commandText = (kind: Channel["kind"], name: string) => `${kind === "slack" ? "!" : "/"}${name}`;
