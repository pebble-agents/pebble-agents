import { useState, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { PROVIDER, type ChannelKind } from "./provider";
import { SLACK_MANIFEST } from "./slackManifest";

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-border bg-surface-2 font-mono text-[10px] text-ink-2">
        {n}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function CopyManifest() {
  const [note, setNote] = useState("");
  return (
    <div className="mt-2 space-y-2">
      <pre
        aria-label="Slack app manifest"
        className="max-h-28 select-all overflow-auto rounded-md border border-border bg-surface-2 p-2 font-mono text-[11px]"
      >
        {SLACK_MANIFEST}
      </pre>
      <Button
        className="h-7 px-2 text-xs"
        onClick={() =>
          navigator.clipboard.writeText(SLACK_MANIFEST).then(
            () => setNote("Copied"),
            () => setNote("Select the text above to copy it manually."),
          )
        }
      >
        Copy manifest
      </Button>
      {note && (
        <span role="status" className="ml-2 text-xs text-ink-3">
          {note}
        </span>
      )}
    </div>
  );
}

export function SetupGuide({ kind }: { kind: ChannelKind }) {
  return (
    <details className="w-full rounded-lg border border-border px-3 py-2">
      <summary className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
        <Icon name="info" size={15} />
        How to set up {PROVIDER[kind].name}
      </summary>
      <div className="mt-3 space-y-3 text-[13px] text-ink-2">
        {kind === "telegram" ? (
          <>
            <Step n={1}>
              In Telegram, open <strong className="text-ink">@BotFather</strong> and send{" "}
              <code className="font-mono">/newbot</code>.
            </Step>
            <Step n={2}>Pick a display name, then a username ending in “bot”.</Step>
            <Step n={3}>
              Copy the token BotFather sends (<code className="font-mono">123456:ABC…</code>), paste it here, and press{" "}
              <strong className="text-ink">Connect &amp; start</strong>.
            </Step>
            <Step n={4}>
              Press <strong className="text-ink">Pair a phone</strong>, then send the{" "}
              <code className="font-mono">/pair</code> code to your bot from Telegram. Only paired phones can use it.
            </Step>
            <Step n={5}>
              Turn on <strong className="text-ink">Remote control</strong> if this agent should be able to act on this
              Mac. Screen requests share images directly in the chat.
            </Step>
          </>
        ) : kind === "slack" ? (
          <>
            <Step n={1}>
              At <strong className="text-ink">api.slack.com/apps</strong> choose{" "}
              <strong className="text-ink">Create New App → From a manifest</strong>, pick your workspace, and paste
              this as JSON. It sets the permissions and turns on Socket Mode.
              <CopyManifest />
            </Step>
            <Step n={2}>
              Under <strong className="text-ink">Basic Information → App-Level Tokens</strong> generate a token with{" "}
              <code className="font-mono">connections:write</code>. It starts with{" "}
              <code className="font-mono">xapp-</code>.
            </Step>
            <Step n={3}>
              Under <strong className="text-ink">Install App</strong> install it, then copy the bot token. It starts
              with <code className="font-mono">xoxb-</code>.
            </Step>
            <Step n={4}>
              To use it in a channel, type <code className="font-mono">/invite</code> and the bot’s name there, then
              copy the Channel ID from the bottom of the channel’s details.
            </Step>
            <Step n={5}>
              Paste them here, <strong className="text-ink">Connect &amp; start</strong>, then send the{" "}
              <code className="font-mono">!pair</code> code to the bot. Commands start with{" "}
              <code className="font-mono">!</code> because Slack keeps <code className="font-mono">/</code> for its own.
            </Step>
            <p className="text-xs text-ink-3">
              Make one Slack app for each pack or agent. Two bots sharing an app would each get only some of the
              messages.
            </p>
          </>
        ) : (
          <>
            <Step n={1}>
              At <strong className="text-ink">discord.com/developers/applications</strong> create an application.
            </Step>
            <Step n={2}>
              Under <strong className="text-ink">Bot</strong>, copy your bot token and enable{" "}
              <strong className="text-ink">Message Content Intent</strong>.
            </Step>
            <Step n={3}>
              In <strong className="text-ink">OAuth2 → URL Generator</strong> select <em>bot</em> with{" "}
              <em>View Channels</em>, <em>Send Messages</em>, <em>Attach Files</em>, <em>Read Message History</em>. Open
              the URL to invite it.
            </Step>
            <Step n={4}>
              Enable Developer Mode (Settings → Advanced), right-click the channel →{" "}
              <strong className="text-ink">Copy Channel ID</strong>.
            </Step>
            <Step n={5}>
              Paste both here, <strong className="text-ink">Connect &amp; start</strong>, then post the{" "}
              <code className="font-mono">/pair</code> code in that channel. Turn on Remote control to approve actions
              here. Reply <code>yes</code> or <code>no</code> with the number in the request, like <code>yes 42</code>.
            </Step>
          </>
        )}
        <p className="text-xs text-ink-3">
          Tokens stay on this device. They are removed from exported packs and backups.
        </p>
      </div>
    </details>
  );
}
