import type { BotKind } from "@/types/domain";
import { BOT_NAME } from "@/lib/shared/bots";

export type ChannelKind = BotKind;

export const PROVIDER: Record<ChannelKind, { name: string; icon: string }> = {
  telegram: { name: BOT_NAME.telegram, icon: "send" },
  discord: { name: BOT_NAME.discord, icon: "message" },
  slack: { name: BOT_NAME.slack, icon: "hash" },
};

export const PROVIDERS = Object.keys(PROVIDER) as ChannelKind[];
