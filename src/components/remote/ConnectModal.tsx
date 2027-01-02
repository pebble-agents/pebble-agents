import { useState } from "react";
import clsx from "clsx";
import { Icon } from "@/components/Icon";
import { Button, Field, Modal } from "@/components/ui";
import { hostChannels, type Host } from "@/lib/channelRuntime";
import { channelKey, useChannelRuntime } from "@/stores/channelRuntime";
import { useGaps } from "@/stores/gaps";
import { ChannelCard } from "./ChannelCard";
import { PROVIDER, PROVIDERS, type ChannelKind } from "./provider";

/** Setup in three steps: choose who and where, connect the bot, pair the phone. */
export function ConnectModal({
  onClose,
  initialAgentId = "",
  initialKind = "telegram",
}: {
  onClose: () => void;
  /** A pack's or an agent's id to open on. */
  initialAgentId?: string;
  initialKind?: ChannelKind;
}) {
  const gaps = useGaps((s) => s.gaps);
  const hosts: Host[] = [...gaps, ...gaps.flatMap((g) => g.agents)];
  // Keyed on initialAgentId by the parent, so a new preselect starts fresh.
  const [hostId, setHostId] = useState(initialAgentId);
  const [kind, setKind] = useState<ChannelKind>(initialKind);
  const [chosen, setChosen] = useState(false);
  const host = hosts.find((item) => item.id === hostId) ?? gaps[0]?.agents[0] ?? gaps[0];

  const connection = host && hostChannels(host).find((c) => c.kind === kind);
  const running = useChannelRuntime((s) => !!connection && !!s.running[channelKey(host.id, connection.id)]);
  const step = !chosen ? 0 : running ? 2 : 1;
  return (
    <Modal open onClose={onClose} title="Connect to your phone" width={620}>
      <ol aria-label="Setup progress" className="mb-5 grid grid-cols-3 gap-2">
        {["Choose", "Connect", "Pair"].map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? "step" : undefined}
            className={clsx(
              "flex items-center gap-1.5 border-b-2 pb-2 text-xs font-medium",
              i <= step ? "border-brand text-brand" : "border-border text-ink-3",
            )}
          >
            {i < step ? <Icon name="check" size={14} /> : i + 1} {label}
          </li>
        ))}
      </ol>
      {!chosen || !host ? (
        <div className="space-y-4">
          <Field label="Who do you want to chat with?">
            <select className="input" value={host?.id ?? ""} onChange={(event) => setHostId(event.target.value)}>
              {gaps.map((gap) => (
                <optgroup key={gap.id} label={gap.name}>
                  {(gap.agents.length !== 1 || host?.id === gap.id) && (
                    <option value={gap.id}>Everyone in {gap.name}</option>
                  )}
                  {gap.agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          <fieldset>
            <legend className="label mb-2">Messaging app</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {PROVIDERS.map((p) => (
                <button
                  key={p}
                  aria-pressed={kind === p}
                  onClick={() => setKind(p)}
                  className={clsx(
                    "flex items-center gap-2 rounded-lg border px-3 py-3 text-sm font-medium",
                    kind === p ? "border-brand bg-brand/10 text-brand" : "border-border hover:bg-surface-2",
                  )}
                >
                  <Icon name={PROVIDER[p].icon} size={16} />
                  {PROVIDER[p].name}
                  {kind === p && <Icon name="check" className="ml-auto" size={15} />}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex justify-end">
            <Button variant="primary" disabled={!host} onClick={() => setChosen(true)}>
              Continue
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <ChannelCard key={`${host.id}-${kind}`} host={host} kind={kind} setup />
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => setChosen(false)}>
              Back
            </Button>
            <Button onClick={onClose}>{connection?.owners?.length ? "Done" : "Close setup"}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
