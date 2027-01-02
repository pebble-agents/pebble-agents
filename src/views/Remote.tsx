import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { PageBody, PageHeader } from "@/components/Page";
import { Button, Card, CardHeader, EmptyState, Toggle } from "@/components/ui";
import { CreateAssistant } from "@/components/CreateAssistant";
import { ConnectModal } from "@/components/remote/ConnectModal";
import { PROVIDER, PROVIDERS } from "@/components/remote/provider";
import { Icon } from "@/components/Icon";
import { ChannelCard, type ChannelKind } from "@/components/remote/ChannelCard";
import { useGaps } from "@/stores/gaps";
import { useSettings } from "@/stores/settings";
import { useChannelRuntime, channelKey, type RemoteActivity } from "@/stores/channelRuntime";
import { answerApproval, hostChannels, isPack, syncKeepAwake, type Host } from "@/lib/channelRuntime";
import { isDesktop } from "@/lib/platform";
import { isBotKind } from "@/lib/shared/bots";
import { relativeTime } from "@/lib/shared/format";

const INTRO: Record<ChannelKind, string> = {
  telegram: "Start a private chat with your bot. You’ll need a token from @BotFather.",
  discord: "Use a channel in your server. Have your bot token and channel ID ready.",
  slack: "Message your bot directly or in a channel. You’ll create a Slack app and copy two tokens.",
};

/**
 * The phone side of Pebble Agents in one place: which packs and agents are reachable,
 * who is paired, what is waiting for approval, and what happened. Packs and
 * agents each get their own section; every bot is one row that opens on tap.
 */
export function RemoteView() {
  const gaps = useGaps((s) => s.gaps);
  const approvals = useChannelRuntime((s) => s.approvals);
  const activity = useChannelRuntime((s) => s.activity);
  const keepAwake = useSettings((s) => s.keepAwake);
  const setKeepAwake = useSettings((s) => s.setKeepAwake);
  const [params, setParams] = useSearchParams();
  // An agent page links here with ?agent=<id> (a pack with ?pack=<id>): open its phone setup.
  const preselect = params.get("agent") ?? params.get("pack") ?? "";
  // Arriving with ?agent= opens the dialog; closing it clears the param.
  const [opened, setConnectOpen] = useState<ChannelKind>();
  const connectOpen = opened || !!preselect;
  const closeConnect = () => {
    setConnectOpen(undefined);
    if (preselect) setParams({}, { replace: true });
  };

  const agents = useMemo(() => gaps.flatMap((g) => g.agents), [gaps]);
  const hosts = useMemo<Host[]>(() => [...gaps, ...agents], [gaps, agents]);
  const connections = useMemo(
    () =>
      hosts.flatMap((h) =>
        hostChannels(h)
          .filter((c) => isBotKind(c.kind) && c.token)
          .map((c) => ({ host: h, kind: c.kind as ChannelKind, key: channelKey(h.id, c.id), channel: c })),
      ),
    [hosts],
  );
  const packBots = connections.filter((c) => isPack(c.host));
  const agentBots = connections.filter((c) => !isPack(c.host));
  const agentName = (key: string) => {
    const connection = connections.find((c) => c.key === key);
    return connection ? `${connection.host.name} · ${PROVIDER[connection.kind].name}` : "Bot";
  };

  return (
    <div>
      <PageHeader
        title="Phone access"
        subtitle="Chat with your assistants on Telegram, Discord or Slack."
        actions={
          connections.length > 0 && (
            <Button variant="primary" icon="plus" onClick={() => setConnectOpen("telegram")}>
              Connect a bot
            </Button>
          )
        }
      />
      <PageBody className="space-y-5">
        {approvals.length > 0 && (
          <Card className="border-warn/30">
            <CardHeader
              title="Waiting for approval"
              hint="Respond here or in the paired chat. The first response counts."
            />
            <ul className="divide-y divide-border">
              {approvals.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium">{a.title}</div>
                    <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-xs text-ink-2">
                      {a.body}
                    </pre>
                    <div className="mt-1 text-[11px] text-ink-3">
                      {agentName(a.key)} · {relativeTime(a.createdAt)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => answerApproval(a.id, "no")}>
                      Deny
                    </Button>
                    {!a.fresh && <Button onClick={() => answerApproval(a.id, "trust")}>Allow 15 min</Button>}
                    <Button variant="primary" onClick={() => answerApproval(a.id, "ok")}>
                      Approve
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-5">
            {connections.length === 0 ? (
              !hosts.length ? (
                <Card>
                  <EmptyState
                    icon="phone"
                    title="Start with an assistant"
                    body="Create an assistant, then connect it to your phone."
                    action={<CreateAssistant />}
                  />
                </Card>
              ) : (
                <section>
                  <h2 className="mb-3 text-sm font-semibold">Connect your first bot</h2>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
                    {PROVIDERS.map((kind) => (
                      <button
                        key={kind}
                        aria-label={`Connect ${PROVIDER[kind].name}`}
                        onClick={() => setConnectOpen(kind)}
                        className="card group flex flex-col items-start gap-3 p-5 text-left transition-colors hover:border-brand/60 hover:bg-surface-2"
                      >
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/10 text-brand">
                          <Icon name={PROVIDER[kind].icon} size={21} />
                        </span>
                        <span className="font-semibold">{PROVIDER[kind].name}</span>
                        <span className="flex-1 text-[13px] leading-relaxed text-ink-2">{INTRO[kind]}</span>
                        <span className="mt-1 flex items-center gap-1.5 text-[13px] font-medium text-brand">
                          Connect {PROVIDER[kind].name}
                          <Icon name="arrowRight" size={15} />
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-3">
                    <Icon name="shield" size={15} className="mt-0.5 shrink-0" />
                    Only paired accounts can use your bot. You decide whether to allow remote control.
                  </p>
                </section>
              )
            ) : (
              <>
                <BotSection title="Teams" hint="One connection for the whole team." bots={packBots} />
                <BotSection title="Assistants" hint="One connection for each assistant." bots={agentBots} />
              </>
            )}
          </div>
          <div className="card divide-y divide-border">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 text-sm font-medium">
                <Icon name="monitor" size={17} className="text-ink-3" />
                Mac permissions and sleep
                <Icon name="chevron" size={14} className="ml-auto text-ink-3 group-open:rotate-90" />
              </summary>
              <div className="space-y-4 px-5 pb-5">
                <Toggle
                  checked={keepAwake}
                  onChange={(on) => {
                    setKeepAwake(on);
                    setTimeout(syncKeepAwake);
                  }}
                  label="Keep awake while remote control is live"
                  description="A sleeping Mac can’t answer. Closing the window keeps Pebble Agents running. Press ⌘Q to quit."
                />
                <Permissions />
              </div>
            </details>
            <Link
              to="/settings?tab=models&section=voice"
              className="flex items-center gap-3 px-5 py-4 text-sm font-medium hover:text-brand"
            >
              <Icon name="message" size={17} className="text-ink-3" />
              Voice requests
              <Icon name="chevron" size={14} className="ml-auto text-ink-3" />
            </Link>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 text-sm font-medium">
                <Icon name="activity" size={17} className="text-ink-3" />
                Recent activity
                <span className="text-xs text-ink-3">{activity.length}</span>
                <Icon name="chevron" size={14} className="ml-auto text-ink-3 group-open:rotate-90" />
              </summary>
              {activity.length === 0 ? (
                <p className="px-5 pb-5 text-xs text-ink-3">
                  Messages, approvals and security events from this session will appear here.
                </p>
              ) : (
                <ul className="max-h-[420px] overflow-y-auto border-t border-border">
                  {activity.map((e, i) => (
                    <ActivityRow key={`${e.at}-${i}`} entry={e} agent={agentName(e.key)} />
                  ))}
                </ul>
              )}
            </details>
          </div>
        </div>
      </PageBody>

      {connectOpen && (
        <ConnectModal key={preselect} onClose={closeConnect} initialAgentId={preselect} initialKind={opened} />
      )}
    </div>
  );
}

const KIND_ICON: Record<RemoteActivity["kind"], string> = {
  in: "arrowRight",
  out: "send",
  approval: "lock",
  security: "shield",
  system: "info",
};

function ActivityRow({ entry, agent }: { entry: RemoteActivity; agent: string }) {
  return (
    <li className="flex gap-3 border-b border-border px-5 py-2.5 last:border-0">
      <Icon
        name={KIND_ICON[entry.kind]}
        size={13}
        className={clsx("mt-0.5 shrink-0", entry.kind === "security" ? "text-warn" : "text-ink-3")}
      />
      <div className="min-w-0 flex-1">
        <div className="break-words text-xs text-ink-2">{entry.text}</div>
        <div className="text-[11px] text-ink-3">
          {agent} · {relativeTime(entry.at)}
        </div>
      </div>
    </li>
  );
}

const PANES = {
  accessibility: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  screen: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
};

function Permissions() {
  const open = (pane: keyof typeof PANES) =>
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(PANES[pane]));
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <div className="text-xs text-ink-3">
        Allow Screen Recording for screenshots and Accessibility for clicks and typing.
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="h-7 px-2 text-xs" icon="monitor" disabled={!isDesktop()} onClick={() => open("screen")}>
          Screen Recording
        </Button>
        <Button
          className="h-7 px-2 text-xs"
          icon="command"
          disabled={!isDesktop()}
          onClick={() => open("accessibility")}
        >
          Accessibility
        </Button>
      </div>
    </div>
  );
}

function BotSection({
  title,
  hint,
  bots,
}: {
  title: string;
  hint: string;
  bots: { host: Host; kind: ChannelKind; key: string }[];
}) {
  if (bots.length === 0) return null;
  return (
    <section className="space-y-2">
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <span className="num text-[11px] text-ink-3">{bots.length}</span>
        <span className="truncate text-xs text-ink-3">{hint}</span>
      </div>
      {bots.map((c) => (
        <ChannelCard key={c.key} host={c.host} kind={c.kind} />
      ))}
    </section>
  );
}
