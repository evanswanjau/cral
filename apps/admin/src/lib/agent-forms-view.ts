import type { AgentMerchant, InviteResult } from "./agents-api.js";
import { ApiClientError } from "./api.js";
import { endBy } from "./payouts-view.js";
import { SEARCH_MAX, ownerName } from "./people-view.js";

/**
 * Rules for a sales agent's two forms (Phase 7 O5c), pure so they are
 * tested without a DOM: Add merchant and the "Fill in onboarding" panel.
 * No API call lives here, and nothing here holds the owner's code or the
 * assist link.
 */

export type OwnerType = "individual" | "company";

export interface AddInput {
  owner_type: OwnerType;
  name: string;
  email: string;
  phone: string;
}

export const FORBIDDEN_WORDS = "Your account can't open this. Ask the owner if you need it.";
/** Told, never enforced: the browser can be wrong, so every button stays on. */
export const OFFLINE_FORM_WORDS = "You look offline. What you typed stays here.";

/** The API takes a sales agent or the owner; anyone else's press is a 403. */
export const agentFormsOpenTo = (role: string | undefined): boolean =>
  role === undefined || role === "admin_sales" || role === "admin_super";

/** The list's name as the reader sees it (`myMerchantsWords`). */
export const listName = (owner: boolean): string => (owner ? "Agent sign-ups" : "My merchants");

/** The API answered and said why, so nothing is left to find out. */
const explained = (err: unknown): err is ApiClientError =>
  err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error";

// ---------------------------------------------------------------------
// Add merchant
// ---------------------------------------------------------------------

/** v1's own check before the button comes on. */
export const addReady = (v: Pick<AddInput, "name" | "email" | "phone">): boolean =>
  v.name.trim().length >= 2 && v.email.includes("@") && v.phone.trim().length >= 9;

/** v1's body. */
export const addBody = (v: AddInput): AddInput => ({
  owner_type: v.owner_type,
  name: v.name.trim(),
  email: v.email.trim(),
  phone: v.phone.trim(),
});

export type AddField = "name" | "email" | "phone";

export type AddOutcome =
  /** `unknown`: they're on the list, but the press never said how the email went. */
  | { kind: "added"; merchant: AgentMerchant; invite: "sent" | "failed" | "unknown" }
  /** Found on the list, but nothing says this press put them there. */
  | { kind: "listed"; merchant: AgentMerchant }
  | { kind: "refused"; words: string; field: AddField | null; fieldWords: string | null }
  /** Nobody knows. `locked`: look at the list before anything is sent again. */
  | { kind: "unclear"; email: string; words: string; locked: boolean };

export const ADD_LIMIT_WORDS = "Too many tries in the last hour, so nobody was added. Try again in up to an hour.";

const FIELD_NAMES: Record<AddField, string> = { name: "name", email: "email", phone: "phone number" };

/** An explained refusal: one line for the alert, the detail on its own field. */
export function addRefusal(err: ApiClientError, list: string): Extract<AddOutcome, { kind: "refused" }> {
  const refused = (words: string) => ({ kind: "refused" as const, words, field: null, fieldWords: null });
  if (err.status === 403) return refused(FORBIDDEN_WORDS);
  if (err.code === "rate_limited") return refused(ADD_LIMIT_WORDS);
  const field = (["name", "email", "phone"] as const).find((f) => f === err.field);
  const invalid = err.code === "invalid_request";
  if (!field) return refused(invalid ? "Nobody was added: something in the form isn't right. Check each answer." : err.message);
  const words =
    err.code === "account_exists"
      ? `Nobody was added just now: check the ${FIELD_NAMES[field]}. If you added them before, they're on ${list}.`
      : `Nobody was added: check the ${FIELD_NAMES[field]}.`;
  return { kind: "refused", words, field, fieldWords: invalid ? INVALID_WORDS[field] : err.message };
}

/** The API's own validation says too little to act on ("Invalid email"). */
const INVALID_WORDS: Record<AddField, string> = {
  name: "Use 2 to 200 letters.",
  email: "That doesn't look like an email address.",
  phone: "That doesn't look like a phone number.",
};
/** The API's limits (`AddMerchantSchema`). */
export const ADD_MAX: Record<AddField, number> = { name: 200, email: 320, phone: 30 };

export interface AddCalls {
  post: () => Promise<InviteResult>;
  /** The list, searched. */
  read: (q: string) => Promise<{ data: AgentMerchant[] }>;
}

/** A press that hangs (a token refresh has no timeout of its own) ends as unclear. */
export const ADD_TIMEOUT_MS = 45_000;
export const CHECK_TIMEOUT_MS = 35_000;
/** An owner found after a lost answer counts as just added only this recently. */
export const JUST_ADDED_MS = 5 * 60 * 1000;

/**
 * One press of Add, never throwing. The API sends the email before it
 * answers and reports it in `invite_sent`. With no usable answer (no
 * connection, a 5xx) the list is searched, so a second press isn't the
 * only way to find out.
 */
export async function addOutcome(input: AddInput, list: string, calls: AddCalls): Promise<AddOutcome> {
  try {
    const res = (await endBy(calls.post(), ADD_TIMEOUT_MS)) as InviteResult | null;
    if (res?.merchant) return { kind: "added", merchant: res.merchant, invite: res.invite_sent ? "sent" : "failed" };
  } catch (err) {
    if (explained(err)) return addRefusal(err, list);
  }
  return checkAdded(input.email, list, calls.read, false);
}

/**
 * Is this email on the list now? `asked`: the agent pressed Check again,
 * so a list without them unlocks Add. The check right after a failed
 * press doesn't: the press may still be landing.
 */
export async function checkAdded(
  typed: string,
  list: string,
  read: AddCalls["read"],
  asked: boolean,
): Promise<AddOutcome> {
  const email = typed.trim().toLowerCase();
  let rows: AgentMerchant[];
  try {
    rows = (await endBy(read(email.slice(0, SEARCH_MAX)), CHECK_TIMEOUT_MS)).data;
  } catch {
    return {
      kind: "unclear",
      email,
      locked: true,
      words: `We couldn't confirm that ${email} was added, and ${list} didn't load. Press Check again before you add them again.`,
    };
  }
  const merchant = rows.find((m) => m.email.toLowerCase() === email);
  if (merchant)
    return merchant.invite_pending && Math.abs(Date.now() - Date.parse(merchant.created_at)) <= JUST_ADDED_MS
      ? { kind: "added", merchant, invite: "unknown" }
      : { kind: "listed", merchant };
  return asked
    ? { kind: "unclear", email, locked: false, words: `${email} isn't on ${list}. You can add them again.` }
    : {
        kind: "unclear",
        email,
        locked: true,
        words: `We couldn't confirm that ${email} was added. They aren't on ${list} yet. Wait a minute, then press Check again.`,
      };
}

/** Sent only where the API says so: it awaits the email (`admin-agents/service.ts`). */
export function addedWords(
  done: Extract<AddOutcome, { kind: "added" | "listed" }>,
  list: string,
): { title: string; body: string } {
  const m = done.merchant;
  const name = ownerName(m);
  if (done.kind === "listed")
    return {
      title: `Already on ${list}`,
      body: `${name} (${m.email}) is on ${list}, so don't add them again.${m.invite_pending ? " If their invite hasn't arrived, use Resend invite there." : ""}`,
    };
  const { invite } = done;
  if (invite === "sent")
    return {
      title: "Invite sent",
      body: `We emailed ${m.email} a link for ${name} to set their password and finish setting up. The link works for 7 days.`,
    };
  if (invite === "failed")
    return {
      title: "Saved - the email didn't go",
      body: `The account for ${name} is saved, but the email to ${m.email} didn't go out.${m.invite_pending ? ` Use Resend invite on ${list} in a few minutes.` : ""}`,
    };
  return {
    title: "Added - check the email",
    body: `${name} is on ${list}, so don't add them again. We couldn't confirm the email to ${m.email} went out. Ask if it arrived. If not, use Resend invite on ${list}.`,
  };
}

// ---------------------------------------------------------------------
// Fill in onboarding (assist)
// ---------------------------------------------------------------------

/** How long the link's session lasts (`ASSIST_TTL_SECONDS` in the API). The panel drops the link then. */
export const LINK_MS = 60 * 60 * 1000;
export const LINK_OVER_WORDS = "That access has ended. Text the owner a new code.";

export interface AssistFailure {
  words: string;
  /** The code step is over: no code they have can work. */
  startOver: boolean;
  wrongCode: boolean;
  /** Empty the boxes: that code is spent. */
  clearCode: boolean;
}

const fail = (words: string, over: Partial<AssistFailure> = {}): AssistFailure => ({
  words,
  startOver: false,
  wrongCode: false,
  clearCode: false,
  ...over,
});

/**
 * Texting the code failed. With no answer the owner may hold a code whose
 * challenge we never got, and an earlier one may be void: start over.
 */
export function sendFailure(err: unknown): AssistFailure {
  const code = err instanceof ApiClientError ? err.code : null;
  // The API voids the older code before it texts the new one.
  if (code === "sms_send_failed")
    return fail("We couldn't send the text, and any earlier code no longer works. Try again in a moment.", {
      startOver: true,
    });
  if (explained(err)) {
    if (err.status === 403) return fail(FORBIDDEN_WORDS);
    if (code === "rate_limited")
      return fail("Too many codes in the last hour, so no new one was sent. Try again in up to an hour.");
    return fail(err.message);
  }
  return fail("A text may have gone out, but that code can't be used here. Text the owner a code again when they're ready.", {
    startOver: true,
  });
}

/** The owner's code was refused, or no answer came. The code is single use. */
export function codeFailure(err: unknown): AssistFailure {
  if (explained(err)) {
    if (err.status === 403) return fail(FORBIDDEN_WORDS);
    if (err.code === "otp_incorrect") return fail("That code is incorrect. Check it with the owner.", { wrongCode: true });
    if (err.code === "otp_expired") return fail(err.message, { clearCode: true });
    if (err.code === "rate_limited") return fail("Too many tries in the last hour. Try again in up to an hour.");
    return fail(err.message);
  }
  return fail("We couldn't confirm that code. Press Start again. If it says the code was already used, send a new code.");
}
