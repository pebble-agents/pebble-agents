import { useState } from "react";
import clsx from "clsx";
import type { Channel } from "@/types/domain";
import { Button, Field } from "@/components/ui";
import { isDesktop } from "@/lib/platform";
import type { ChannelKind } from "./provider";

const TOKEN_HINT: Record<ChannelKind, string> = { telegram: "123456789:AA…", discord: "MTA2…", slack: "xoxb-…" };

export function CredentialsForm({
  kind,
  channel,
  onSave,
  onCancel,
}: {
  kind: ChannelKind;
  channel?: Channel;
  onSave: (patch: Partial<Channel>, start: boolean) => void;
  onCancel?: () => void;
}) {
  const [token, setToken] = useState(channel?.token ?? "");
  const [channelId, setChannelId] = useState(channel?.config?.channelId ?? "");
  const [trigger, setTrigger] = useState(channel?.config?.trigger ?? (kind === "slack" ? "mention" : "all"));
  const [appToken, setAppToken] = useState(channel?.config?.appToken ?? "");
  // Slack needs no channel: people can message the bot directly.
  const ready = token.trim() && { telegram: true, discord: channelId.trim(), slack: appToken.trim() }[kind];
  const config: Channel["config"] = {
    channelId: channelId.trim(),
    trigger,
    ...(kind === "slack" ? { appToken: appToken.trim() } : {}),
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onSave({ token: token.trim(), ...(kind === "telegram" ? {} : { config }) }, true);
      }}
    >
      <p className="text-[13px] text-ink-2">
        {kind === "telegram" ? (
          <>
            Create a bot with <strong className="font-medium text-ink">@BotFather</strong> in Telegram (send{" "}
            <code className="font-mono text-xs">/newbot</code>) and paste the token it gives you.
          </>
        ) : kind === "slack" ? (
          <>Paste both tokens from your Slack app. The guide above creates the app for you.</>
        ) : (
          <>Paste your Discord bot token and the ID of the channel it should listen in.</>
        )}
      </p>
      <div className={clsx("grid gap-3", kind !== "telegram" && "sm:grid-cols-2")}>
        <Field label="Bot token">
          <input
            className="input font-mono"
            type="password"
            autoFocus
            autoComplete="off"
            placeholder={TOKEN_HINT[kind]}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </Field>
        {kind === "slack" && (
          <Field label="App-level token">
            <input
              className="input font-mono"
              type="password"
              autoComplete="off"
              placeholder="xapp-…"
              value={appToken}
              onChange={(e) => setAppToken(e.target.value)}
            />
          </Field>
        )}
        {kind === "discord" && (
          <Field label="Channel ID">
            <input
              className="input font-mono"
              placeholder="123456789012345678"
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
            />
          </Field>
        )}
      </div>
      {kind === "slack" && (
        <Field
          label="Channel IDs (optional)"
          hint="Direct messages always work. List the channels it may also answer in, separated by commas."
        >
          <input
            className="input font-mono"
            placeholder="C0123456789"
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
          />
        </Field>
      )}
      {kind !== "telegram" && (
        <Field label={kind === "slack" ? "In channels, respond to" : "Respond to"}>
          <select className="input" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
            <option value="all">Every message from a paired person</option>
            <option value="mention">Only when @mentioned</option>
          </select>
        </Field>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary" icon="bolt" disabled={!ready}>
          {isDesktop() ? "Connect & start" : "Save connection"}
        </Button>
      </div>
    </form>
  );
}
