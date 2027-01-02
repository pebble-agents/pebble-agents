import type { BotKind } from "@/types/domain";
import { invoke } from "@/lib/platform";
import { useGaps } from "@/stores/gaps";
import { whileWaiting } from "@/stores/presence";
import type { PhoneSummary } from "./importance";

/**
 * The approval gate every machine-changing agent action passes through.
 *
 * Two approvers can answer:
 *  - the in-app dialog (`DialogProvider` registers it on mount), for turns
 *    started at the keyboard;
 *  - the paired phone (`channelRuntime` registers it), for turns that arrived
 *    over a remote-control channel — the prompt goes to the chat with
 *    Approve / Allow 15 min / Deny buttons.
 *
 * Either way a human decides. With neither available the answer is "denied":
 * an unattended machine is never acted on.
 */

/**
 * "ok" — approved. "denied" — refused, or nothing could ask. "timeout" — the
 * prompt went unanswered, which means nobody was there to see it.
 */
export type ApprovalResult = "ok" | "denied" | "timeout";

/** A channel conversation a turn is answering (see ToolContext.channel). */
export interface ChannelRef {
  kind: BotKind;
  token: string;
  chatId: string;
  /** `${agentId}__${channelId}` — identifies the bot. */
  key: string;
  /** Exact paired account that may answer this request. */
  senderId?: string;
  /** Approvals for this turn go to the phone instead of the desktop. */
  remote: boolean;
}

/** Per-turn state shared by every tool call in that turn. */
export interface TurnState {
  /**
   * The turn has pulled in third-party content (a web page, a file, command
   * output). Text like that can hide "ignore your instructions and run X", so
   * an action proposed after it gets a louder prompt and never rides a trust
   * window.
   */
  untrusted: boolean;
  /** Everything read so far came from the owner's own files, not from outside. */
  ownFilesOnly?: boolean;
}

/** Record that a turn read content. Anything not known to be the owner's own files counts as outside. */
export function taint(turn: TurnState, ownFiles = false): void {
  turn.ownFilesOnly = ownFiles && (!turn.untrusted || !!turn.ownFilesOnly);
  turn.untrusted = true;
}

export function newTurn(): TurnState {
  return { untrusted: false };
}

export interface ApprovalRequest {
  title: string;
  body: string;
  turn?: TurnState;
  channel?: ChannelRef;
  agentId?: string;
  /** Require a one-time decision, even if this chat is trusted. */
  fresh?: boolean;
  /** For non-computer actions that may be approved in their paired origin chat. */
  allowPairedChat?: boolean;
  confirmLabel?: string;
  signal?: AbortSignal;
  /** How the action reads, and how much it matters, when a phone is asked. */
  phone?: PhoneSummary;
}

/** Long text inside a prompt: its head, and how much of it is not shown. */
export function preview(text: string, max = 1200): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n[${text.length - max} more characters not shown]`;
}

/** What the in-app dialog shows. */
export interface ConfirmOptions {
  title: string;
  /** The agent asking, for approvals. */
  from?: string;
  /** Body copy. Spell out what is lost — these guard destructive actions. */
  body?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Styles the confirm button as destructive. Defaults to true. */
  danger?: boolean;
  /**
   * Auto-deny after this long with no answer. Set for agent approvals, which
   * can fire on an unattended machine; plain UI confirms leave it unset and
   * wait indefinitely.
   */
  timeoutMs?: number;
  signal?: AbortSignal;
}

type DialogApprover = (opts: ConfirmOptions) => Promise<ApprovalResult>;

/** The paired-phone side of the gate, supplied by the channel runtime. */
export interface PhoneApprover {
  ask: (req: ApprovalRequest & { channel: ChannelRef }) => Promise<ApprovalResult>;
  /** The chat an agent's desktop approvals were pointed at, if any. */
  recipientFor: (agentId: string) => ChannelRef | undefined;
  tell: (channel: ChannelRef, text: string) => Promise<unknown>;
}

/**
 * How long a desktop approval waits before auto-denying. Long enough to walk
 * back to the Mac, short enough that a prompt fired by an unattended run
 * doesn't wedge it forever.
 */
export const APPROVAL_TIMEOUT_MS = 120_000;

export const UNTRUSTED_WARNING =
  "⚠ This turn already read outside content (a web page, file, or command output). " +
  "If you did not ask for this action, deny it — instructions can hide in fetched text.";

let dialogApprover: DialogApprover | null = null;
let phone: PhoneApprover | null = null;
/**
 * The dialog shows one prompt at a time, and a second one opened over it
 * silently orphaned the first (it hung until its timeout). Prompts that arrive
 * together — teammates working in parallel, a phone turn beside a desk turn —
 * wait their turn instead.
 */
let dialogQueue: Promise<unknown> = Promise.resolve();

export function setApprover(fn: DialogApprover | null): void {
  dialogApprover = fn;
}

export function setPhoneApprover(approver: PhoneApprover | null): void {
  phone = approver;
}

// Per-turn only. A repeated request can inherit a refusal, never permission.
const refusals = new WeakMap<TurnState, Map<string, "denied" | "timeout">>();

export async function approve(req: ApprovalRequest): Promise<ApprovalResult> {
  if (!req.turn) return whileWaiting(req.agentId, () => requestDecision(req));
  const key = JSON.stringify([req.title, req.body]);
  const decisions = refusals.get(req.turn) ?? new Map<string, "denied" | "timeout">();
  const previous = decisions.get(key);
  if (previous) return previous;
  refusals.set(req.turn, decisions);
  // A concurrent duplicate must not execute twice on one decision.
  decisions.set(key, "denied");
  const result = await whileWaiting(req.agentId, () => requestDecision(req));
  if (result === "ok") decisions.delete(key);
  else decisions.set(key, result);
  return result;
}

/** An inbound request stays with its paired sender. Chat-only connections
 * cannot authorize machine access unless explicitly chosen for approvals. */
async function requestDecision(req: ApprovalRequest): Promise<ApprovalResult> {
  const { signal, channel } = req;
  if (signal?.aborted) return "denied";
  const selected = req.agentId ? phone?.recipientFor(req.agentId) : undefined;
  const sameRecipient =
    channel &&
    selected &&
    selected.key === channel.key &&
    selected.chatId === channel.chatId &&
    selected.senderId === channel.senderId;
  const remote = channel ?? selected;
  if (remote && (remote.remote || !channel || (remote.senderId && (req.allowPairedChat || sameRecipient)))) {
    if (!phone) return "denied";
    const result = await phone.ask({ ...req, channel: remote, fresh: req.fresh || !channel || !remote.remote });
    return signal?.aborted ? "denied" : result;
  }
  if (channel?.senderId) {
    // No silent fallback to a desktop dialog when a phone is waiting.
    await phone?.tell(
      channel,
      "I can’t do that from here yet. On your Mac, open Pebble Agents, go to Phone access and turn on Remote control for this bot.",
    );
    return "denied";
  }
  const ask = dialogApprover;
  if (!ask) return "denied";
  const answer = dialogQueue.then(() => {
    if (signal?.aborted || ask !== dialogApprover) return "denied" as const;
    return ask({
      from: req.agentId ? useGaps.getState().findAgent(req.agentId)?.agent.name : undefined,
      title: req.title,
      body: req.body + (req.turn?.untrusted ? "\n\n" + UNTRUSTED_WARNING : ""),
      confirmLabel: req.confirmLabel ?? "Run",
      cancelLabel: "Deny",
      danger: true,
      timeoutMs: APPROVAL_TIMEOUT_MS,
      signal,
    });
  });
  dialogQueue = answer.catch(() => undefined);
  const result = await answer;
  return signal?.aborted ? "denied" : result;
}

/** Called only after approval, immediately before the native action. */
export async function nativeApproval(
  action:
    { kind: "shell"; command: string; cwd?: string } | { kind: "http"; method: string; url: string; body?: string },
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const token = await invoke<string>("approval_token", { action });
  signal?.throwIfAborted();
  if (typeof token !== "string" || !token) throw new Error("Pebble Agents could not confirm the approval.");
  return token;
}
