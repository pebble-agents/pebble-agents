import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Agent, Channel } from "@/types/domain";
import type { ChannelRef } from "@/lib/security/approval";
import { handleInbound, remoteApprove, startChannel, startPairing, type InboundMessage } from "@/lib/channelRuntime";
import { redactText } from "@/lib/platform/log";
import { sendFileTool } from "@/lib/tools/computer";
import { useChannelRuntime, channelKey } from "@/stores/channelRuntime";
import { useGaps } from "@/stores/gaps";
import { resetStores } from "@/test/reset";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

const runTurn = vi.hoisted(() => vi.fn(async () => ({ text: "done", inputTokens: 0, outputTokens: 0, costUsd: 0 })));
vi.mock("@/lib/engine/conversationTurn", () => ({ runConversationTurn: runTurn }));

const OWNER = "U1";
const DM = "D1";
let agent: Agent;
let key: string;

const channel = (): Channel => useGaps.getState().findAgent(agent.id)!.agent.channels[0];
const ref = (): ChannelRef => ({ kind: "slack", token: "xoxb-1", chatId: DM, senderId: OWNER, key, remote: true });
const msg = (text: string, over: Partial<InboundMessage> = {}): InboundMessage => ({
  channel_id: key,
  chat_id: DM,
  sender_id: OWNER,
  from: "Ada",
  text,
  kind: "message",
  mentioned: true,
  files: [],
  ...over,
});
const calls = (cmd: string) => invoke.mock.calls.filter(([c]) => c === cmd).map(([, args]) => args);
const lastSent = () => calls("slack_send").slice(-1)[0]?.text as string | undefined;

beforeEach(() => {
  (window as any).__TAURI_INTERNALS__ = {};
  invoke.mockReset();
  invoke.mockImplementation(async (cmd: string) =>
    cmd === "slack_send" ? "17.5" : cmd === "slack_start" ? { id: "B", username: "pebble" } : undefined,
  );
  runTurn.mockClear();
  resetStores();
  useChannelRuntime.setState({ pairing: {}, trustUntil: {}, busy: {}, approvals: [], activity: [], running: {} });
  const gap = useGaps.getState().createGap({ name: "G", description: "" });
  agent = useGaps.getState().addAgent(gap.id, { name: "Scout", role: "helper" });
  useGaps.getState().upsertChannel(agent.id, {
    id: "slack",
    kind: "slack",
    label: "Slack",
    status: "active",
    token: "xoxb-1",
    remoteControl: true,
    config: { appToken: "xapp-1", channelId: "C1, C2", trigger: "mention" },
    owners: [{ id: OWNER, name: "Ada", chatId: DM, pairedAt: 1 }],
  });
  key = channelKey(agent.id, "slack");
});

afterEach(() => {
  delete (window as any).__TAURI_INTERNALS__;
});

it("starts with both tokens and the channels the user listed", async () => {
  await startChannel(useGaps.getState().findAgent(agent.id)!.agent, channel());
  expect(calls("slack_start")).toEqual([
    { channelId: key, token: "xoxb-1", appToken: "xapp-1", allowedChannels: ["C1", "C2"] },
  ]);
  expect(useChannelRuntime.getState()).toMatchObject({ running: { [key]: true }, botName: { [key]: "pebble" } });
});

describe("who gets through", () => {
  it("answers an owner in the chat they paired, and nobody else", async () => {
    await handleInbound(msg("hello", { sender_id: "U2" }));
    await handleInbound(msg("hello", { chat_id: "C1" }));
    expect(runTurn).not.toHaveBeenCalled();
    expect(lastSent()).toContain("send !pair");

    await handleInbound(msg("hello"));
    await vi.waitFor(() => expect(lastSent()).toBe("done"));
    expect(runTurn).toHaveBeenCalledTimes(1);
  });

  it("stays silent in a channel until it is mentioned", async () => {
    await handleInbound(msg("lunch?", { sender_id: "U2", chat_id: "C1", mentioned: false }));
    expect(invoke).not.toHaveBeenCalled();
  });

  it("pairs with !pair, since Slack keeps /pair for itself", async () => {
    const code = startPairing(agent, channel());
    await handleInbound(msg(`!pair ${code}`, { sender_id: "U2", chat_id: "C1", from: "Bo", mentioned: false }));
    expect(channel().owners).toContainEqual(expect.objectContaining({ id: "U2", chatId: "C1", name: "Bo" }));
    expect(lastSent()).toContain("!stop — ");
    expect(lastSent()).not.toContain("/stop");
  });

  it("runs commands written with !, and leaves other text alone", async () => {
    await handleInbound(msg("!stop"));
    expect(lastSent()).toBe("Nothing is running.");
    await handleInbound(msg("!important: call Bo"));
    await vi.waitFor(() => expect(runTurn).toHaveBeenCalledTimes(1));
    expect(runTurn.mock.calls[0]).toContain("!important: call Bo");
  });
});

describe("approvals", () => {
  const ask = async () => {
    const answer = remoteApprove({ title: "Delete a file?", body: "rm *.txt", channel: ref() });
    await vi.waitFor(() => expect(useChannelRuntime.getState().approvals).toHaveLength(1));
    await vi.waitFor(() => expect(calls("slack_send")).toHaveLength(1));
    return { answer, id: useChannelRuntime.getState().approvals[0].id };
  };

  it("asks with buttons, takes only the requester's press, and then removes the buttons", async () => {
    const { answer, id } = await ask();
    expect(calls("slack_send")[0].buttons).toEqual([
      ["Allow", `fa:ok:${id}`],
      ["Allow 15 min", `fa:trust:${id}`],
      ["Don’t allow", `fa:no:${id}`],
    ]);
    const press = (over: Partial<InboundMessage>) =>
      handleInbound(msg(`fa:ok:${id}`, { kind: "callback", mentioned: undefined, ...over }));
    await press({ sender_id: "U2" });
    await press({ chat_id: "C1" });
    expect(useChannelRuntime.getState().approvals).toHaveLength(1);
    await press({});
    await expect(answer).resolves.toBe("ok");
    await vi.waitFor(() =>
      expect(calls("slack_edit")).toEqual([
        { token: "xoxb-1", chatId: DM, messageId: "17.5", text: expect.stringMatching(/^✅ Allowed: /) },
      ]),
    );
  });

  it("never takes a bare yes, which in a channel could mean anything", async () => {
    const { answer } = await ask();
    await handleInbound(msg("yes"));
    expect(useChannelRuntime.getState().approvals).toHaveLength(1);
    const code = /“no (\d+)”/.exec(lastSent()!)![1];
    await handleInbound(msg(`no ${code}`));
    await expect(answer).resolves.toBe("denied");
  });
});

it("sends a file to the Slack chat the request came from", async () => {
  useChannelRuntime.getState().setTrust(`${key}:${DM}:${OWNER}`, Date.now() + 60_000);
  const result = await sendFileTool.run({ path: "/Users/ada/a.pdf" }, { agent, channel: ref() });
  expect(result).toBe("Sent /Users/ada/a.pdf to slack.");
  expect(calls("slack_send_file")).toEqual([{ token: "xoxb-1", chatId: DM, path: "/Users/ada/a.pdf" }]);
});

it("keeps both Slack tokens out of the log", () => {
  const text = redactText("xoxb-1234567890-abc and xapp-1-A0123-456-abcdef");
  expect(text).not.toMatch(/1234567890|A0123/);
});
