import { ApiClientError } from "./api.js";
import type { AgentMerchant, AgentMerchantStatus, AgentSummary, InviteResult } from "./agents-api.js";
import type { MerchantBadge, MerchantRow } from "./merchants-api.js";
import { finishItem, type Noun, type QueueItem, type StatusView } from "./queue-view.js";

/**
 * The People group's list rules (Phase 7 O5a), pure so they are tested
 * without a DOM: Merchants (`merchants` queue) and a sales agent's
 * My merchants. No API call lives here; "Verified" only where the API
 * says so, and who brought a merchant in only where the API sends it.
 */

export const MERCHANT_NOUN: Noun = { one: "merchant", many: "merchants" };

export const listOf = (parts: Array<string | null | undefined | false>): string =>
  parts.filter((p): p is string => Boolean(p)).join(", ");

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The API joins a contact line with a middle dot; screens use a comma. */
export const contactWords = (contact: string): string => contact.split(" \u00b7 ").join(", ");

// ---------------------------------------------------------------------
// Merchants
// ---------------------------------------------------------------------

/** v1's query keys; the paged list adds `"pages"` (`useQueuePages`). */
export const merchantsKey = (agent: string) => ["admin", "merchants", "list", agent] as const;
export const AGENT_ROSTER_KEY = ["admin", "agents", "roster"] as const;

/** Only the owner may filter by agent: the API answers anyone else 403. */
export const agentParam = (owner: boolean, agent: string): string | undefined => (owner && agent ? agent : undefined);

const MERCHANT_STATUS: Record<MerchantBadge, StatusView> = {
  verified: { tone: "verified", label: "Verified" },
  changes_requested: { tone: "pending", label: "Changes sent" },
  new_merchant: { tone: "neutral", label: "Not verified yet" },
};

/** The file's badge: every check answered and nothing decided reads as waiting on a decision. */
export const merchantStatusView = (m: { badge: MerchantBadge; can_decide?: boolean }): StatusView =>
  m.badge === "new_merchant" && m.can_decide ? { tone: "review", label: "Ready to decide" } : MERCHANT_STATUS[m.badge];

/** "3 vehicles, 2 live, 1 driver": the API's own counts. Live is vehicles only. */
export function fleetWords(m: Pick<MerchantRow, "fleet" | "live" | "drivers">): string {
  return (
    listOf([
      m.fleet > 0 && count(m.fleet, "vehicle", "vehicles"),
      m.fleet > 0 && `${m.live} live`,
      m.drivers > 0 && count(m.drivers, "driver", "drivers"),
    ]) || "No vehicles or drivers sent in yet"
  );
}

/** What waits on a reviewer. `documents_waiting` is already inside `waiting`. */
export function waitingWords(m: Pick<MerchantRow, "waiting" | "documents_waiting">): string | null {
  if (m.waiting === 0) return null;
  const docs = count(m.documents_waiting, "new document", "new documents");
  if (m.documents_waiting === m.waiting) return `${docs} waiting`;
  return m.documents_waiting > 0 ? `${m.waiting} waiting, including ${docs}` : `${m.waiting} waiting`;
}

/** Who brought them in, or null where the API sends no `agent` (every role but the owner). */
export function broughtInWords(agent: MerchantRow["agent"]): string | null {
  if (agent === undefined) return null;
  if (agent === null) return "Signed up on their own";
  const name = agent.name || "an agent";
  return agent.via === "agent_link" ? `Signed up with the link from ${name}` : `Added by ${name}`;
}

const NAIROBI_MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", month: "short", year: "numeric" });

export const joinedWords = (iso: string): string => `Joined ${NAIROBI_MONTH.format(new Date(iso))}`;

export function merchantItem(m: MerchantRow, owner: boolean): QueueItem {
  const waiting = waitingWords(m);
  const agent = owner ? broughtInWords(m.agent) : null;
  return finishItem({
    id: m.id,
    to: `/merchants/${m.id}`,
    title: m.name,
    sub: listOf([fleetWords(m), m.towns.length ? m.towns.join(", ") : "no county on file"]),
    side: contactWords(m.contact),
    ...(agent ? { sideNote: agent } : {}),
    flags: waiting ? [{ words: waiting, tone: "pending" }] : [],
    meta: joinedWords(m.joined),
    status: merchantStatusView({ badge: m.badge }),
  });
}

/** The owner's agent filter. An agent's figure is everyone they signed up, not the rows listed here. */
export function agentOptions(agents: AgentSummary[]): { value: string; label: string }[] {
  return [
    { value: "", label: "Everyone" },
    { value: "none", label: "Signed up on their own" },
    ...agents.map((a) => ({ value: a.id, label: `${a.name}${a.status === "disabled" ? " (disabled)" : ""}, ${a.merchants} signed up` })),
  ];
}

export function merchantsEmpty(agent: string): string {
  if (agent === "none") return "Nobody who signed up on their own has sent us a vehicle or driver yet.";
  if (agent) return "Nobody this agent signed up has sent us a vehicle or driver yet.";
  return "No merchant has sent us a vehicle or driver yet.";
}

// ---------------------------------------------------------------------
// My merchants (agent sign-ups, for the owner)
// ---------------------------------------------------------------------

export const agentMerchantsKey = (q: string) => ["admin", "agents", "merchants", q] as const;
export const SIGNUP_LINK_KEY = ["admin", "agents", "link"] as const;
/** The API refuses a longer search. */
export const SEARCH_MAX = 100;

export function myMerchantsWords(owner: boolean): { title: string; lede: string } {
  return owner
    ? { title: "Agent sign-ups", lede: "Every owner a sales agent signed up, and how far each one has got." }
    : {
        title: "My merchants",
        lede: "The owners you signed up, and how far each one has got. You can't approve anyone: a CRAL reviewer checks every account and every vehicle.",
      };
}

const AGENT_STATUS: Record<AgentMerchantStatus, StatusView> = {
  invited: { tone: "neutral", label: "Invited" },
  onboarding: { tone: "review", label: "Onboarding" },
  submitted: { tone: "pending", label: "Submitted" },
  changes_requested: { tone: "rejected", label: "Changes sent" },
  verified: { tone: "verified", label: "Verified" },
};

export function agentStatusView(m: Pick<AgentMerchant, "status" | "onboarding">): StatusView {
  const view = AGENT_STATUS[m.status];
  return m.status === "onboarding" ? { ...view, label: `Onboarding, step ${m.onboarding.step} of ${m.onboarding.of}` } : view;
}

export const ownerName = (m: Pick<AgentMerchant, "name" | "email">): string => m.name ?? m.email;

/** The lines under an owner's name. The agent is named to the CRAL owner only. */
export function agentRowNotes(m: AgentMerchant, owner: boolean): string[] {
  const link = m.onboarding_source === "agent_link";
  const agent = m.agent?.name || "an agent";
  const source = owner
    ? m.agent && (link ? `Signed up with the link from ${agent}` : `Added by ${agent}`)
    : link && "Signed up with your link";
  return [
    listOf([m.owner_type === "company" && "Company", m.status === "onboarding" && `Got as far as: ${m.onboarding.label}`]),
    source || "",
  ].filter(Boolean);
}

/** Which of v1's actions a row offers. The assist code goes to the owner's own verified phone (AG3). */
export function agentRowActions(m: Pick<AgentMerchant, "phone" | "invite_pending" | "status" | "assist_ready">): {
  contact: boolean;
  resend: boolean;
  fill: "off" | "waiting" | "ready";
} {
  const before = m.status === "invited" || m.status === "onboarding";
  return { contact: m.phone !== null, resend: m.invite_pending, fill: !before ? "off" : m.assist_ready ? "ready" : "waiting" };
}

/** The row's Fill in onboarding button, so closing its panel can hand focus back. */
export const fillButtonId = (id: string): string => `fill-btn-${id}`;

export const FILL_WAITING_WORDS = "To fill in onboarding with them, the owner first verifies their phone in onboarding (Your details).";

// ---------------------------------------------------------------------
// Resend invite
// ---------------------------------------------------------------------

/** What happened to a resend, shown on its own row. */
export interface RowNotice {
  id: string;
  ok: boolean;
  text: string;
}

/**
 * The API sends the email before it answers and reports the outcome in
 * `invite_sent`. The old link is replaced first, so it is dead either way.
 */
export function resendDone(res: InviteResult): RowNotice {
  const { id, email } = res.merchant;
  return res.invite_sent
    ? { id, ok: true, text: `We sent a new invite to ${email}. The old link no longer works.` }
    : { id, ok: false, text: `The email to ${email} didn't go out, and the old link no longer works. Try again in a few minutes.` };
}

/** The limiter's window is fixed, so the wait is an hour at most (5 an hour per owner). */
export const RESEND_LIMIT_WORDS = "Too many resends for this owner. Nothing was sent. Try again in up to an hour.";

/** The API answered and said why, so there is nothing left to find out. */
const explained = (err: unknown): err is ApiClientError => err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error";

/**
 * One press of Resend invite, never throwing. The API's own words when it
 * explained a refusal. Otherwise (no answer, a 5xx) the owner is read
 * again: a changed `invited_at` is the only proof a new link was made.
 */
export async function resendOutcome(
  m: Pick<AgentMerchant, "id" | "email" | "invited_at">,
  calls: {
    post: () => Promise<InviteResult>;
    /** The owner as they stand now, or null when they aren't found. */
    read: () => Promise<Pick<AgentMerchant, "invited_at"> | null>;
  },
): Promise<RowNotice> {
  const failed = (text: string): RowNotice => ({ id: m.id, ok: false, text });
  try {
    return resendDone(await calls.post());
  } catch (err) {
    if (explained(err)) return failed(err.code === "rate_limited" ? RESEND_LIMIT_WORDS : err.message);
    const now = await calls.read().catch(() => null);
    return failed(
      now && now.invited_at !== m.invited_at
        ? `A new invite was made for ${m.email}, so the old link no longer works, but we couldn't confirm the email went out.`
        : `The new invite to ${m.email} couldn't be confirmed. Ask if it arrived before you send another.`,
    );
  }
}

/** How long Resend waits for the list to be read again after a press. */
export const REREAD_MS = 10_000;

// ---------------------------------------------------------------------
// The sign-up link
// ---------------------------------------------------------------------

export type LinkState = "ready" | "offline" | "error" | "loading";

export function linkState({ url, online, error }: { url: string; online: boolean; error: boolean }): LinkState {
  if (url) return "ready";
  if (!online) return "offline";
  return error ? "error" : "loading";
}

/** WhatsApp with no number: the agent picks who to send it to. */
export const shareHref = (url: string): string => `https://wa.me/?text=${encodeURIComponent(`Sign up to earn with CRAL: ${url}`)}`;
