/**
 * Actions approved from the phone. Only what matters is asked about, in words
 * anyone can follow:
 *  - routine actions (looking at ordinary files, saving a new one) just run.
 *    Once the turn has read something from outside they are asked about, once;
 *  - using the mouse and keyboard is asked about once per task;
 *  - everything else asks every time, with Allow / Allow 15 min / Don't allow.
 *
 * "Allow 15 min" opens a trust window for that chat. A turn that reads outside
 * content leaves the window, unless the owner pressed it on a prompt that
 * already carried that warning.
 */
import { nanoid } from "nanoid";
import type { ApprovalRequest, ApprovalResult, ChannelRef, TurnState } from "@/lib/security/approval";
import { forPhone, shorten } from "@/lib/shared/phoneText";
import { commandText } from "@/lib/shared/bots";
import { useGaps } from "@/stores/gaps";
import { errorMessage } from "@/lib/shared/runError";
import { chatKeyOf, quiet, rt, sendText, updateText } from "./send";

export const TRUST_MS = 15 * 60_000;
/** A phone approval waits longer than a desktop one: the owner may be busy. */
export const REMOTE_APPROVAL_TIMEOUT_MS = 10 * 60_000;
const DETAILS_CHARS = 1500;
const WHY_CHARS = 200;

const OUTSIDE_WARNING =
  "⚠️ Be careful: just before asking, it read something written by someone else (a web page, a download or a program’s output). " +
  "If you didn’t ask for this, don’t allow it.";

export type Decision = "ok" | "trust" | "no" | "timeout";

interface PendingApproval {
  ref: ChannelRef;
  /** "Scout wants to …", as it was asked. */
  says: string;
  /** The exact action, for "details". */
  body: string;
  /** Two digits a person can type back. */
  code: string;
  turn?: TurnState;
  messageId: string;
  decision?: Decision;
  fresh?: boolean;
  resolve: (r: ApprovalResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingApproval>();

/** A shared Discord or Slack channel may have several paired users. Trust belongs to one. */
export const trustKey = (ref: ChannelRef) => (ref.senderId ? chatKeyOf(ref) + ":" + ref.senderId : chatKeyOf(ref));

export function revokeChannel(key: string) {
  settleWhere((ref) => ref.key === key, "no");
  for (const saved of Object.keys(rt().trustUntil)) {
    if (saved.startsWith(key + ":")) rt().setTrust(saved, null);
  }
}

export function pendingActions(ref: ChannelRef) {
  return [...pending.values()]
    .filter((p) => matchesRecipient(p.ref, ref))
    .map((p) => `${p.says}\nReply “yes ${p.code}” or “no ${p.code}”.`);
}

const labelFor = (ref: ChannelRef, decision: Decision) =>
  ({
    ok: "✅ Allowed",
    trust: `✅ Allowed for 15 minutes. Send ${commandText(ref.kind, "lock")} to stop sooner`,
    no: "✖️ Not allowed",
    timeout: "⌛ No answer, so it was not done",
  })[decision];

const RESULTS: Record<Decision, ApprovalResult> = { ok: "ok", trust: "ok", no: "denied", timeout: "timeout" };

export function settle(id: string, decision: Decision): boolean {
  const p = pending.get(id);
  if (!p) return false;
  if (p.fresh && decision === "trust") return false;
  p.decision = decision;
  pending.delete(id);
  clearTimeout(p.timer);
  rt().removeApproval(id);
  if (decision === "trust") {
    rt().setTrust(trustKey(p.ref), Date.now() + TRUST_MS);
    if (p.turn?.untrusted) trustedDespiteWarning.add(p.turn);
  }
  const label = labelFor(p.ref, decision);
  if (p.messageId) quiet(updateText(p.ref, p.messageId, `${label}: ${p.says}`));
  rt().log(p.ref.key, "approval", `${label}: ${p.says}`);
  p.resolve(RESULTS[decision]);
  return true;
}

/** Settle every open prompt matching `match` the same way. */
export function settleWhere(match: (ref: ChannelRef) => boolean, decision: Decision): void {
  for (const [id, p] of pending) if (match(p.ref)) settle(id, decision);
}

export function hasPendingFor(chatKey: string): boolean {
  return [...pending.values()].some((p) => chatKeyOf(p.ref) === chatKey);
}

/** Settle a button press, but only for a prompt sent to this very chat. */
export function settleFromChat(ref: ChannelRef, id: string, decision: Decision): void {
  const p = pending.get(id);
  if (p && matchesRecipient(p.ref, ref)) settle(id, decision);
}

const matchesRecipient = (expected: ChannelRef, actual: ChannelRef) =>
  chatKeyOf(expected) === chatKeyOf(actual) && (!expected.senderId || expected.senderId === actual.senderId);

/** Turns whose owner chose "Allow 15 min" on a prompt that carried the warning. */
const trustedDespiteWarning = new WeakSet<TurnState>();
/** What a turn was already allowed to do for the rest of the task. */
const grants = new WeakMap<TurnState, Set<string>>();

/** The turn has read something that is not the owner's own. */
const sawOutside = (req: ApprovalRequest) => !!req.turn?.untrusted && (!req.turn.ownFilesOnly || !!req.phone?.online);

/** The name of a once-per-task permission, or undefined when every action asks. */
function grantFor(req: ApprovalRequest): string | undefined {
  const importance = req.phone?.importance;
  if (req.fresh || !req.turn || !importance) return undefined;
  // Reading outside content voids a grant given before it.
  return `${importance}:${sawOutside(req) ? "outside" : "own"}`;
}

const isTrusted = (req: ApprovalRequest & { channel: ChannelRef }) =>
  !req.fresh &&
  (rt().trustUntil[trustKey(req.channel)] ?? 0) > Date.now() &&
  (!req.turn?.untrusted || (trustedDespiteWarning.has(req.turn) && !req.phone?.risky));

function remember(turn: TurnState | undefined, grant: string | undefined) {
  if (!turn || !grant) return;
  grants.set(turn, (grants.get(turn) ?? new Set()).add(grant));
}

const nameOf = (agentId?: string) => (agentId && useGaps.getState().findAgent(agentId)?.agent.name) || "Your assistant";

/** A short number no other open question is using. */
function newCode(): string {
  const used = new Set([...pending.values()].map((p) => p.code));
  for (;;) {
    const code = String(10 + Math.floor(Math.random() * (used.size < 60 ? 90 : 9990)));
    if (!used.has(code)) return code;
  }
}

/** Ask the owner's phone. Registered as the remote approver on init. */
export async function remoteApprove(req: ApprovalRequest & { channel: ChannelRef }): Promise<ApprovalResult> {
  if (req.signal?.aborted) return "denied";
  const ref = req.channel;
  const wants = req.phone?.wants ?? req.title.replace(/\?$/, "").replace(/^./, (c) => c.toLowerCase());
  const says = `${nameOf(req.agentId)} wants to ${wants}`;
  const grant = grantFor(req);

  if (grant && (grant === "routine:own" || grants.get(req.turn!)?.has(grant))) {
    rt().log(ref.key, "approval", `Done without asking: ${wants}`);
    return "ok";
  }

  // Inside a trust window: run, but say what ran.
  if (isTrusted(req)) {
    try {
      await sendText(ref, `▶️ ${nameOf(req.agentId)} is about to ${wants}.`);
    } catch {
      rt().setError(ref.key, "Could not announce this action. Check the bot’s channel permissions.");
      return "denied";
    }
    if (req.signal?.aborted || !isTrusted(req)) return "denied";
    // One announcement covers the rest of the task for a once-per-task action.
    remember(req.turn, grant);
    rt().log(ref.key, "approval", `Auto-approved (trust window): ${wants}`);
    return "ok";
  }

  const id = nanoid(8);
  const code = newCode();
  const why = req.phone?.why && shorten(forPhone(req.phone.why), WHY_CHARS);
  // Without a summary the request's own text is what there is to decide on.
  const about = req.phone ? why && `Its reason: ${why}` : shorten(forPhone(req.body), DETAILS_CHARS);
  const text = [
    `🔐 ${says}.`,
    about,
    grant && "If you allow it, it won’t ask again for things like this during this task.",
    req.turn?.untrusted && sawOutside(req) && OUTSIDE_WARNING,
    ref.kind === "discord"
      ? `Reply “yes ${code}” to allow or “no ${code}” to refuse.${req.fresh ? "" : ` “always ${code}” allows everything for 15 minutes.`}`
      : "",
    req.phone && `Reply “details ${code}” to see exactly what it will do.`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const buttons: [string, string][] = [
    ["Allow", `fa:ok:${id}`],
    ["Don’t allow", `fa:no:${id}`],
  ];
  if (!req.fresh) buttons.splice(1, 0, ["Allow 15 min", `fa:trust:${id}`]);

  return new Promise<ApprovalResult>((resolve) => {
    const timer = setTimeout(() => settle(id, "timeout"), REMOTE_APPROVAL_TIMEOUT_MS);
    const cancel = () => settle(id, "no");
    const request: PendingApproval = {
      ref,
      says,
      body: req.body,
      code,
      turn: req.turn,
      messageId: "",
      resolve: (result) => {
        if (result === "ok") remember(req.turn, grant);
        req.signal?.removeEventListener("abort", cancel);
        resolve(result);
      },
      timer,
      fresh: req.fresh,
    };
    req.signal?.addEventListener("abort", cancel, { once: true });
    pending.set(id, request);

    rt().addApproval({
      id,
      key: ref.key,
      chatId: ref.chatId,
      title: req.title,
      body: req.body,
      createdAt: Date.now(),
      fresh: req.fresh,
    });
    rt().log(ref.key, "approval", `Asked: ${says}`);
    void sendText(ref, text, buttons).then(
      (messageId) => {
        rt().setError(ref.key, "");
        request.messageId = messageId;
        if (request.decision) quiet(updateText(ref, messageId, `${labelFor(ref, request.decision)}: ${says}`));
      },
      (error) => {
        if (request.decision) return;
        const problem = `Could not deliver the approval request. Check the bot’s channel permissions. ${errorMessage(error)}`;
        rt().setError(ref.key, problem);
        rt().log(ref.key, "system", problem);
        settle(id, "no");
      },
    );
  });
}

/** Answer a pending approval from the desktop (the Remote view). */
export function answerApproval(id: string, decision: "ok" | "trust" | "no"): boolean {
  return settle(id, decision);
}

const YES = /^(y|yes|ok|okay|approve|approved|allow|go|run it)$/i;
const TRUST = /^(trust|always|allow 15( min)?)$/i;
const NO = /^(n|no|deny|denied|cancel|nope|don['’]?t allow)$/i;
const DETAILS = /^details?$/i;

/** A typed answer ("yes", "no 42", "details 42") to one of this chat's open questions. */
export function typedAnswer(ref: ChannelRef, text: string): boolean {
  const [, word, target] = /^\/?(.+?)(?:\s+(\d{2,4}|[\w-]{8}))?$/s.exec(text) ?? [];
  // "allow 15" is itself an answer, not a question number.
  const whole = TRUST.test(text);
  const said = whole ? text : (word ?? "");
  const decision: Decision | null = YES.test(said) ? "ok" : TRUST.test(said) ? "trust" : NO.test(said) ? "no" : null;
  const details = DETAILS.test(said);
  if (!decision && !details) return false;

  const mine = [...pending.entries()].filter(([, p]) => matchesRecipient(p.ref, ref));
  const named = !whole && target ? mine.find(([id, p]) => p.code === target || id === target) : undefined;
  if (!whole && target && !named) {
    quiet(
      sendText(
        ref,
        `That question is no longer open. Send ${commandText(ref.kind, "pending")} to see what is waiting.`,
      ),
    );
    return true;
  }
  const chosen = named ?? mine[mine.length - 1];
  if (!chosen) return false;
  const [id, p] = chosen;
  if (details) {
    quiet(sendText(ref, `${p.says}. Exactly:\n\n${shorten(p.body, DETAILS_CHARS)}`));
    return true;
  }
  // A bare "yes" in a shared or busy chat could mean anything. Ask for the number.
  if (!named && (ref.kind !== "telegram" || p.fresh)) {
    quiet(sendText(ref, `${p.says}.\n\nReply “yes ${p.code}” to allow or “no ${p.code}” to refuse.`));
    return true;
  }
  return settle(id, decision!);
}
