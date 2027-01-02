import { beforeEach, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DialogProvider } from "@/components/Confirm";
import { RemoteView } from "@/views/Remote";
import { useGaps } from "@/stores/gaps";
import { channelKey, useChannelRuntime } from "@/stores/channelRuntime";
import { resetStores } from "@/test/reset";

beforeEach(() => {
  resetStores();
  useChannelRuntime.setState({ running: {}, lastError: {}, pairing: {}, activity: [], approvals: [] });
});

function openPage(path = "/remote") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <DialogProvider>
        <RemoteView />
      </DialogProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

function createAgent() {
  const team = useGaps.getState().createGap({ name: "Home", description: "" });
  return useGaps.getState().addAgent(team.id, { name: "Scout", role: "helper" });
}

function connect(id: string) {
  useGaps.getState().upsertChannel(id, {
    kind: "discord",
    id: "discord",
    status: "active",
    label: "Discord",
    token: "fixture",
    config: { trigger: "mention", channelId: "123" },
  });
  return channelKey(id, "discord");
}

it("helps someone without an assistant get started instead of showing a disabled connection button", async () => {
  const user = openPage();
  await user.click(screen.getByRole("button", { name: "Create assistant" }));
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("starts Discord setup with the chosen provider and accepts Enter to save", async () => {
  const agent = createAgent();
  const user = openPage();
  expect(screen.getByRole("link", { name: /voice/i })).toHaveAttribute("href", "/settings?tab=models&section=voice");
  await user.click(screen.getByRole("button", { name: "Connect Discord" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Continue" }));
  expect(dialog.getByLabelText("Bot token")).toHaveFocus();
  await user.type(dialog.getByLabelText("Bot token"), "sample");
  await user.type(dialog.getByLabelText("Channel ID"), "123{Enter}");
  expect(useGaps.getState().findAgent(agent.id)?.agent.channels[0]).toMatchObject({
    kind: "discord",
    config: { channelId: "123" },
  });
});

it("connects Slack with both tokens, and needs no channel", async () => {
  const agent = createAgent();
  const user = openPage();
  await user.click(screen.getByRole("button", { name: "Connect Slack" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Continue" }));
  await user.type(dialog.getByLabelText("Bot token"), "xoxb-1");
  expect(dialog.getByRole("button", { name: "Save connection" })).toBeDisabled();
  await user.type(dialog.getByLabelText("App-level token"), "xapp-1{Enter}");
  expect(useGaps.getState().findAgent(agent.id)?.agent.channels[0]).toMatchObject({
    kind: "slack",
    token: "xoxb-1",
    // Only @mentions in channels, unless the user chooses otherwise.
    config: { appToken: "xapp-1", channelId: "", trigger: "mention" },
  });
});

it("opens a live bot's pairing command directly and keeps Discord message controls visible", async () => {
  const agent = createAgent();
  const key = connect(agent.id);
  useChannelRuntime.getState().setRunning(key, true);
  const user = openPage();
  const toggle = screen.getByRole("switch", { name: "Reply without a mention" });
  expect(toggle).not.toBeChecked();
  await user.click(toggle);
  expect(useGaps.getState().findAgent(agent.id)?.agent.channels[0].config).toMatchObject({
    trigger: "all",
    channelId: "123",
  });
  await user.click(screen.getByRole("button", { name: "Pair a phone" }));
  expect(screen.getByText(/^\/pair \d{6}$/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(useChannelRuntime.getState().pairing[key]).toBeUndefined();
});

it("lets a user correct failed credentials without having to close setup", async () => {
  const agent = createAgent();
  const key = connect(agent.id);
  useChannelRuntime.getState().setError(key, "Invalid bot token");
  const user = openPage("/remote?agent=" + agent.id);
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Discord" }));
  await user.click(dialog.getByRole("button", { name: "Continue" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("Invalid bot token");
  expect(dialog.getByRole("listitem", { current: "step" })).toHaveTextContent("Connect");
  await user.click(dialog.getByRole("button", { name: "Edit connection" }));
  expect(dialog.getByLabelText("Channel ID")).toHaveValue("123");
});
