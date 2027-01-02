import { useState } from "react";
import type { Channel } from "@/types/domain";
import { Button, Toggle } from "@/components/ui";
import { useDialog } from "@/hooks/useDialog";
import { isPack, remoteApprove, revokeChannel, syncKeepAwake, type Host } from "@/lib/channelRuntime";
import { commandText } from "@/lib/shared/bots";
import { isRestricted } from "@/lib/security/agentPermissions";
import { channelKey } from "@/stores/channelRuntime";
import { useGaps } from "@/stores/gaps";
import type { ChannelKind } from "./provider";

/** Whether paired phones may act on this Mac, and a way to test that approvals reach them. */
export function RemoteControls({
  host,
  kind,
  channel,
  running,
}: {
  host: Host;
  kind: ChannelKind;
  channel: Channel;
  running: boolean;
}) {
  const { confirm } = useDialog();
  const upsertChannel = useGaps((s) => s.upsertChannel);
  const addSkill = useGaps((s) => s.addSkill);
  const toggleSkill = useGaps((s) => s.toggleSkill);
  const key = channelKey(host.id, channel.id);
  const owners = channel.owners ?? [];
  const pack = isPack(host);
  const restricted = !pack && isRestricted(host);

  const setRemote = async (on: boolean) => {
    if (on) {
      const ok = await confirm({
        title: `Let ${host.name} control this Mac from your phone?`,
        body:
          `It can look through your files and save new documents without asking. Anything important, like deleting, changing a file, running a program or using the screen, waits for your yes on the phone. ` +
          `The ${commandText(kind, "screenshot")} and ${commandText(kind, "live")} commands share your screen in the chat immediately. Anyone in that chat can see it.`,
        confirmLabel: "Turn on",
        danger: false,
      });
      if (!ok) return;
    }
    if (!on) revokeChannel(key);
    upsertChannel(host.id, { ...channel, remoteControl: on });
    // Remote control is only as good as the agent's machine tools: make sure
    // the Computer skill (shell, files, screen, keyboard) is on. A pack's
    // agents keep the skills you gave them: which of them may touch the
    // machine stays your call, on each agent.
    if (on && !pack) {
      const computer = host.skills.find((s) => s.kind === "computer");
      if (!computer) {
        addSkill(host.id, {
          name: "Computer",
          description: "Run commands, edit files, see the screen, click and type. Asks before anything important",
          kind: "computer",
          enabled: true,
        });
      } else if (!computer.enabled) {
        toggleSkill(host.id, computer.id);
      }
    }
    syncKeepAwake();
  };

  const withComputer = pack ? host.agents.filter((a) => a.skills.some((s) => s.kind === "computer" && s.enabled)) : [];

  const [testResult, setTestResult] = useState("");
  const [testing, setTesting] = useState(false);
  const testApproval = async () => {
    const owner = owners[0];
    if (!channel.token || !owner) return;
    setTesting(true);
    setTestResult("Waiting for a response from " + owner.name + "…");
    try {
      const result = await remoteApprove({
        channel: {
          key,
          kind,
          token: channel.token,
          chatId: owner.chatId,
          senderId: owner.id,
          remote: !!channel.remoteControl,
        },
        fresh: true,
        title: "Confirm this test request?",
        body: "This checks approval delivery for " + host.name + ". No action will run.",
      });
      setTestResult(
        result === "ok"
          ? "Test approved."
          : result === "timeout"
            ? "Test expired."
            : "Test declined or delivery failed.",
      );
    } catch {
      setTestResult("The test couldn’t be sent.");
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      {!restricted && (
        <Toggle
          checked={!!channel.remoteControl}
          onChange={setRemote}
          label="Remote control"
          description={
            pack
              ? withComputer.length
                ? `Assistants with computer access: ${withComputer.map((a) => a.name).join(", ")}.`
                : "Enable the Computer skill for the assistants you want to control this Mac."
              : "Let paired people request actions on this Mac and see your screen."
          }
        />
      )}
      {channel.remoteControl && !restricted && (
        <p className="text-xs leading-relaxed text-ink-2">
          Send <code>{commandText(kind, "screenshot")}</code> for one image or <code>{commandText(kind, "live")}</code>{" "}
          for three images five seconds apart. <code>{commandText(kind, "stop")}</code> cancels updates. Everyone in the
          chat can see the images.
        </p>
      )}
      {owners.length > 0 && running && (
        <div className="space-y-1">
          <Button variant="outline" disabled={testing} onClick={() => void testApproval()}>
            {testing ? "Waiting for approval…" : "Send test to " + owners[0].name}
          </Button>
          {testResult && (
            <p role="status" className="text-xs text-ink-3">
              {testResult}
            </p>
          )}
        </div>
      )}
    </>
  );
}
