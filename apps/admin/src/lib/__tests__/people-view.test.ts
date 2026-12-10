import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import agentsService from "../../../../api/src/modules/admin-agents/service.ts?raw";
import viewSrc from "../people-view.ts?raw";
import itemsSrc from "../../components/console/review/PeopleItems.tsx?raw";
import listSrc from "../../components/console/review/QueueList.tsx?raw";
import merchantsSrc from "../../pages/Merchants.tsx?raw";
import mineSrc from "../../pages/agents/MyMerchants.tsx?raw";
import { opsMenu } from "../../components/console/ops-menu.js";
import { AgentFilter, AgentMerchantItem, SignupLink } from "../../components/console/review/PeopleItems.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { Merchants } from "../../pages/Merchants.js";
import { MyMerchants } from "../../pages/agents/MyMerchants.js";
import { fetchAgentMerchants, resendAgentInvite, type AgentMerchant } from "../agents-api.js";
import { ApiClientError } from "../api.js";
import { fetchMerchants, type MerchantRow } from "../merchants-api.js";
import {
  AGENT_ROSTER_KEY,
  FILL_WAITING_WORDS,
  agentMerchantsKey,
  agentOptions,
  agentParam,
  agentRowActions,
  agentRowNotes,
  agentStatusView,
  broughtInWords,
  contactWords,
  fleetWords,
  linkState,
  merchantItem,
  merchantsEmpty,
  merchantsKey,
  resendDone,
  resendOutcome,
  waitingWords,
} from "../people-view.js";

/**
 * Phase 7 O5a: Merchants and My merchants on v2. Pins v1's calls, who
 * sees the agent, what a resend may claim, and the renders.
 */

type FrameProps = Extract<QueueListProps<string>, { emptyBody: unknown; filters?: undefined }>;
const who = vi.hoisted(() => ({ role: "admin_super" as string }));
vi.mock("../auth.js", async (load) => ({ ...(await load<object>()), getAdminClaims: () => ({ role: who.role }) }));

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[^\x09\x0a\x0d\x20-\x7e]/;
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const tags = (markup: string, part: string) => (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((t) => t.includes(part));
const html = (el: ReactElement, client = new QueryClient()) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, el)) as ReactElement,
  );

const merchant = (over: Partial<MerchantRow> = {}): MerchantRow => ({
  id: "mer_1",
  name: "Wanjiku Motors",
  initials: "WM",
  approved: false,
  badge: "new_merchant",
  contact: "Jane Wanjiku \u00b7 +254712345678",
  joined: "2026-11-30T22:30:00.000Z",
  towns: ["Nairobi", "Kiambu"],
  fleet: 3,
  drivers: 1,
  live: 2,
  waiting: 0,
  documents_waiting: 0,
  ...over,
});

const signup = (over: Partial<AgentMerchant> = {}): AgentMerchant => ({
  id: "mer_1",
  owner_type: "individual",
  name: "Jane Wanjiku",
  email: "jane@example.com",
  phone: "+254712345678",
  status: "invited",
  onboarding: { step: 1, of: 5, label: "Welcome" },
  invite_pending: true,
  assist_ready: false,
  invited_at: "2026-12-01T08:00:00.000Z",
  onboarding_source: "agent_invite",
  agent: { id: "adm_1", name: "Otieno" },
  created_at: "2026-12-01T08:00:00.000Z",
  last_activity_at: "2026-12-01T08:00:00.000Z",
  ...over,
});

const row = (over: Partial<Parameters<typeof AgentMerchantItem>[0]> = {}) =>
  html(
    createElement(AgentMerchantItem, {
      m: signup(),
      owner: false,
      online: true,
      locked: false,
      resending: false,
      notice: null,
      onResend: () => {},
      onFill: () => {},
      ...over,
    }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Merchants rules", () => {
  it("states the API's own counts, drivers included", () => {
    expect(fleetWords(merchant())).toBe("3 vehicles, 2 live, 1 driver");
    expect(fleetWords(merchant({ fleet: 1, live: 0, drivers: 0 }))).toBe("1 vehicle, 0 live");
    expect(fleetWords(merchant({ fleet: 0, live: 0, drivers: 2 }))).toBe("2 drivers");
    expect(fleetWords(merchant({ fleet: 0, live: 0, drivers: 0 }))).toBe("No vehicles or drivers sent in yet");
  });

  it("never counts a waiting document twice", () => {
    expect(waitingWords({ waiting: 0, documents_waiting: 0 })).toBeNull();
    expect(waitingWords({ waiting: 3, documents_waiting: 0 })).toBe("3 waiting");
    expect(waitingWords({ waiting: 3, documents_waiting: 1 })).toBe("3 waiting, including 1 new document");
    expect(waitingWords({ waiting: 2, documents_waiting: 2 })).toBe("2 new documents waiting");
  });

  it("builds one named row: Nairobi month, comma contact, Verified only from the badge", () => {
    const item = merchantItem(merchant({ waiting: 1 }), false);
    expect(item.to).toBe("/merchants/mer_1");
    expect(item.meta).toBe("Joined Dec 2026");
    expect(item.side).toBe("Jane Wanjiku, +254712345678");
    expect(item.name).not.toMatch(BANNED);
    expect(item.name).toContain("1 waiting");
    expect(item.status.label).toBe("Not verified yet");
    // `approved` alone is never the word.
    expect(merchantItem(merchant({ approved: true }), false).status.label).toBe("Not verified yet");
    expect(merchantItem(merchant({ badge: "verified" }), false).status.label).toBe("Verified");
    expect(contactWords("No contact on file")).toBe("No contact on file");
  });

  it("names the agent to the owner only", () => {
    const m = merchant({ agent: { id: "adm_1", name: "Otieno", via: "agent_link" } });
    expect(merchantItem(m, true).sideNote).toBe("Signed up with the link from Otieno");
    expect(merchantItem(m, false).name).not.toContain("Otieno");
    expect(merchantItem(merchant({ agent: null }), true).sideNote).toBe("Signed up on their own");
    expect(broughtInWords(undefined)).toBeNull();
    expect(broughtInWords({ id: "adm_1", name: "", via: "agent_invite" })).toBe("Added by an agent");
    expect(agentParam(true, "adm_1")).toBe("adm_1");
    expect(agentParam(false, "adm_1")).toBeUndefined();
    expect(agentParam(true, "")).toBeUndefined();
  });

  it("offers v1's agent choices", () => {
    expect(
      agentOptions([
        { id: "adm_1", name: "Otieno", status: "active", merchants: 4 },
        { id: "adm_2", name: "Amina", status: "disabled", merchants: 0 },
      ]),
    ).toEqual([
      { value: "", label: "Everyone" },
      { value: "none", label: "Signed up on their own" },
      { value: "adm_1", label: "Otieno, 4 signed up" },
      { value: "adm_2", label: "Amina (disabled), 0 signed up" },
    ]);
    expect(new Set(["", "none", "adm_1"].map(merchantsEmpty)).size).toBe(3);
  });
});

describe("My merchants rules", () => {
  it("words each status, Verified only when the API says so", () => {
    expect(agentStatusView(signup({ status: "onboarding", onboarding: { step: 3, of: 5, label: "Vehicles" } })).label).toBe("Onboarding, step 3 of 5");
    for (const status of ["invited", "submitted", "changes_requested"] as const)
      expect(agentStatusView(signup({ status })).label).not.toContain("Verified");
    expect(agentStatusView(signup({ status: "verified" })).label).toBe("Verified");
  });

  it("offers v1's actions on v1's terms", () => {
    expect(agentRowActions(signup())).toEqual({ contact: true, resend: true, fill: "waiting" });
    expect(agentRowActions(signup({ status: "onboarding", assist_ready: true }))).toMatchObject({ fill: "ready" });
    for (const status of ["submitted", "changes_requested", "verified"] as const)
      expect(agentRowActions(signup({ status, phone: null, invite_pending: false }))).toEqual({ contact: false, resend: false, fill: "off" });
  });

  it("names the agent to the owner, and says 'your link' to the agent", () => {
    const m = signup({ onboarding_source: "agent_link", owner_type: "company" });
    expect(agentRowNotes(m, true)).toEqual(["Company", "Signed up with the link from Otieno"]);
    expect(agentRowNotes(m, false)).toEqual(["Company", "Signed up with your link"]);
    expect(agentRowNotes(signup(), true)).toEqual(["Added by Otieno"]);
    expect(agentRowNotes(signup(), false)).toEqual([]);
  });

  it("claims a sent invite only because the API awaits the email and says so", () => {
    expect(agentsService).toMatch(/await\s+emailAdapter\.send\(/);
    expect(agentsService).toMatch(/inviteSent\s*=\s*await\s+sendInviteEmail\(/);
    expect(resendDone({ merchant: signup(), invite_sent: true })).toEqual({
      id: "mer_1",
      ok: true,
      text: "We sent a new invite to jane@example.com. The old link no longer works.",
    });
    const failed = resendDone({ merchant: signup(), invite_sent: false });
    expect(failed.ok).toBe(false);
    expect(failed.text).toContain("didn't go out");
    expect(failed.text).toContain("the old link no longer works");
  });

  describe("resendOutcome", () => {
    const m = signup();
    const changed = signup({ invited_at: "2026-12-10T08:00:00.000Z" });
    const run = async (thrown: unknown, read: () => Promise<AgentMerchant | null>) => {
      const spy = vi.fn(read);
      const notice = await resendOutcome(m, { post: () => Promise.reject(thrown), read: spy });
      expect(notice).toMatchObject({ id: "mer_1", ok: false });
      return { text: notice.text, reads: spy.mock.calls.length };
    };

    it("takes a success at its word, with no re-read", async () => {
      const read = vi.fn(async () => m);
      const done = await resendOutcome(m, { post: async () => ({ merchant: m, invite_sent: true }), read });
      expect(done.ok).toBe(true);
      expect(read).not.toHaveBeenCalled();
    });

    it("gives the API's words for an explained refusal, with no re-read", async () => {
      const refused = await run(new ApiClientError(409, "invite_already_accepted", "They've already set a password."), async () => changed);
      expect(refused).toEqual({ text: "They've already set a password.", reads: 0 });
      const limited = await run(new ApiClientError(429, "rate_limited", "Too many requests."), async () => changed);
      expect(limited).toEqual({
        text: "Too many resends for this owner. Nothing was sent. Try again in up to an hour.",
        reads: 0,
      });
    });

    it.each([
      ["no answer", new TypeError("Failed to fetch")],
      ["a 5xx", new ApiClientError(500, "internal", "stack")],
      ["an unexplained 4xx", new ApiClientError(400, "unknown_error", "stack")],
    ])("re-reads once after %s: changed, unchanged, missing or failed", async (_name, err) => {
      const made = await run(err, async () => changed);
      expect(made.reads).toBe(1);
      expect(made.text).toContain("the old link no longer works");
      for (const read of [async () => m, async () => null, () => Promise.reject(new TypeError("offline"))]) {
        const unknown = await run(err, read);
        expect(unknown.reads).toBe(1);
        expect(unknown.text).toContain("couldn't be confirmed");
        expect(unknown.text).not.toContain("stack");
      }
    });
  });

  it("gives the sign-up link a state for everything v1 hid", () => {
    expect(linkState({ url: "https://x/join?a=1", online: false, error: true })).toBe("ready");
    expect(linkState({ url: "", online: false, error: false })).toBe("offline");
    expect(linkState({ url: "", online: true, error: true })).toBe("error");
    expect(linkState({ url: "", online: true, error: false })).toBe("loading");
  });
});

describe("calls", () => {
  it("sends v1's paths and params, and the resend with no body and a key", async () => {
    type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
    const seen: Array<[string, Init]> = [];
    vi.stubGlobal("fetch", (url: string, init: Init) => {
      seen.push([url.replace(/^https?:\/\/[^/]+/, ""), init]);
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: storage });
    await fetchMerchants();
    await fetchMerchants("c2", "none");
    await fetchAgentMerchants({ q: "" });
    await fetchAgentMerchants({ q: "jane", cursor: "c2" });
    await resendAgentInvite("mer_1");
    expect(seen.map(([u]) => u)).toEqual([
      "/admin/merchants",
      "/admin/merchants?cursor=c2&agent=none",
      "/admin/agents/merchants",
      "/admin/agents/merchants?q=jane&cursor=c2",
      "/admin/agents/merchants/mer_1/resend-invite",
    ]);
    const post = seen[4]![1];
    expect(post.method).toBe("POST");
    expect(post.body).toBeUndefined();
    expect(post.headers?.["Idempotency-Key"]).toMatch(/^adm-/);
  });

  it("keeps v1's query keys", () => {
    expect(merchantsKey("none")).toEqual(["admin", "merchants", "list", "none"]);
    expect(agentMerchantsKey("jane")).toEqual(["admin", "agents", "merchants", "jane"]);
    expect(AGENT_ROSTER_KEY).toEqual(["admin", "agents", "roster"]);
  });
});

describe("pages by role", () => {
  beforeEach(() => {
    vi.stubGlobal("document", { title: "" });
  });
  const page = <T,>(data: T[], total = data.length) => ({
    pages: [{ data, total, has_more: total > data.length, next_cursor: total > data.length ? "c2" : null }],
    pageParams: [undefined],
  });

  it("Merchants: filter and agent for the owner only", () => {
    const client = new QueryClient();
    const m = merchant({ agent: { id: "adm_1", name: "Otieno", via: "agent_invite" } });
    client.setQueryData([...merchantsKey(""), "pages"], page([m], 40));
    who.role = "admin_super";
    const owner = html(createElement(Merchants), client);
    expect(text(owner)).toContain("Showing 1 of 40 merchants, most waiting first");
    expect(tags(owner, "<select")).toHaveLength(1);
    expect(text(owner)).toContain("Added by Otieno");
    expect(owner.match(/<h1\b/g)).toHaveLength(1);
    expect(text(owner)).not.toContain("Back to vehicle review");
    who.role = "admin_reviewer";
    const reviewer = html(createElement(Merchants), client);
    expect(tags(reviewer, "<select")).toHaveLength(0);
    expect(reviewer).not.toContain("Otieno");
    expect(tags(reviewer, 'href="/merchants/mer_1"')).toHaveLength(1);
  });

  it("My merchants: title, agent names and the approve line by role", () => {
    const client = new QueryClient();
    client.setQueryData([...agentMerchantsKey(""), "pages"], page([signup()]));
    who.role = "admin_sales";
    const agent = html(createElement(MyMerchants), client);
    expect(text(agent)).toContain("You can't approve anyone");
    expect(text(agent)).toContain("1 merchant, newest first");
    expect(agent).not.toContain("Otieno");
    expect(tags(agent, 'href="/my-merchants/new"')).toHaveLength(1);
    expect(agent.match(/<h1\b/g)).toHaveLength(1);
    expect(agent).not.toMatch(BANNED);
    who.role = "admin_super";
    const owner = html(createElement(MyMerchants), client);
    expect(text(owner)).toContain("Agent sign-ups");
    expect(text(owner)).toContain("Added by Otieno");
    expect(text(owner)).not.toContain("You can't approve anyone");
  });

  it("the menu is unchanged: Merchants by queue, My merchants for sales", () => {
    const open = (role: "admin_reviewer" | "admin_sales" | "admin_finance", queues: string[]) =>
      opsMenu({ role, assigned_queues: queues }).groups.flatMap((g) => g.links.map((l) => l.to));
    expect(open("admin_reviewer", ["merchants"])).toContain("/merchants");
    expect(open("admin_reviewer", [])).not.toContain("/merchants");
    expect(open("admin_sales", [])).toContain("/my-merchants");
    expect(open("admin_sales", ["merchants"])).not.toContain("/merchants");
    expect(open("admin_finance", ["merchants"])).not.toContain("/merchants");
  });
});

describe("pieces", () => {
  const list = (over: Partial<FrameProps> = {}) =>
    html(
      createElement(QueueList<string>, {
        online: true,
        loaded: true,
        error: false,
        refreshFailed: false,
        fetching: false,
        hasMore: false,
        loadingMore: false,
        moreFailed: false,
        onRetry: () => {},
        onShowMore: () => {},
        title: "Merchants",
        lede: "x",
        noun: { one: "merchant", many: "merchants" },
        order: "newest first",
        emptyBody: "None yet.",
        total: 0,
        ...over,
      }),
    );

  it("the list frame with no filters: no chips, its own empty words, every state", () => {
    expect(list()).not.toContain("Filter merchants");
    expect(text(list({ emptyBody: "Nobody matches that search." }))).toContain("Nobody matches that search.");
    expect(text(list())).not.toContain("Nothing waiting");
    expect(text(list({ loaded: false, forbidden: true, error: true }))).toContain("Your account can't open this");
    expect(text(list({ loaded: false, forbidden: true, error: true }))).not.toContain("Try again");
    expect(text(list({ loaded: false, error: true }))).toContain("Try again");
    expect(text(list({ loaded: false, online: false }))).toContain("You're offline");
    expect(list({ loaded: false })).toContain('aria-busy="true"');
    expect(text(list({ rows: [{ id: "a", node: "One" }, { id: "b", node: "Two" }] }))).toContain("2 merchants, newest first");
  });

  it("a row: named call, WhatsApp, resend and fill, with the reason fill is off", () => {
    const out = row();
    expect(tags(out, 'href="tel:+254712345678"')[0]).toContain('aria-label="Call Jane Wanjiku"');
    expect(tags(out, 'href="https://wa.me/254712345678"')[0]).toContain('rel="noopener noreferrer"');
    expect(tags(out, 'aria-label="Resend invite to Jane Wanjiku"')[0]).not.toContain("disabled");
    expect(tags(out, 'aria-label="WhatsApp Jane Wanjiku (opens WhatsApp)"')).toHaveLength(1);
    const fill = tags(out, 'aria-label="Fill in onboarding for Jane Wanjiku"')[0]!;
    // Focusable, so the reason is readable; nothing claims to toggle.
    expect(fill).toContain('aria-disabled="true"');
    expect(fill).not.toMatch(/\sdisabled/);
    expect(out).not.toContain("aria-expanded");
    expect(fill).toContain('aria-describedby="fill-mer_1"');
    expect(out).toContain('id="fill-mer_1"');
    expect(text(out)).toContain(FILL_WAITING_WORDS);
    expect(text(out)).toContain("0712 345 678, jane@example.com");
    expect(out).not.toContain("cr-btn--sm");
    expect(out).not.toMatch(BANNED);
  });

  it("a row: resend is off while locked or offline, and its result is on the row", () => {
    const resend = (o: string) => tags(o, 'aria-label="Resend invite to Jane Wanjiku"')[0]!;
    const locked = row({ locked: true });
    expect(resend(locked)).toContain('aria-disabled="true"');
    expect(resend(locked)).toContain('aria-describedby="resend-mer_1"');
    expect(text(locked)).toContain("Another invite is on its way");
    const off = row({ online: false });
    expect(resend(off)).toContain('aria-disabled="true"');
    expect(text(off)).toContain("Resend invite is off until you're back");
    for (const notice of [null, { id: "mer_1", ok: true, text: "Sent" }, { id: "mer_1", ok: false, text: "No" }]) {
      const out = row({ notice });
      expect(tags(out, 'role="status"')).toHaveLength(1);
      expect(tags(out, 'role="alert"')).toHaveLength(0);
    }
  });

  it("the sign-up link card in each state", () => {
    const card = (state: "ready" | "offline" | "error" | "loading", copy: "idle" | "copied" | "failed" = "idle") =>
      html(createElement(SignupLink, { state, url: "https://m/join?a=ABC", copy, onCopy: () => {}, onRetry: () => {} }));
    expect(card("ready")).toContain("https://wa.me/?text=Sign%20up%20to%20earn%20with%20CRAL%3A%20https%3A%2F%2Fm%2Fjoin%3Fa%3DABC");
    expect(text(card("ready", "copied"))).toContain("Link copied.");
    expect(text(card("ready", "failed"))).toContain("couldn't copy it");
    expect(text(card("error"))).toContain("Your link didn't load. Try again");
    expect(text(card("offline"))).toContain("You're offline");
    expect(text(card("offline"))).not.toContain("Try again");
    expect(text(card("loading"))).toContain("Loading your link");
  });

  it("the agent filter keeps working when its roster fails, and says so", () => {
    const out = html(createElement(AgentFilter, { agent: "", onAgent: () => {}, agents: undefined, error: true, online: true, onRetry: () => {} }));
    expect(tags(out, "<select")).toHaveLength(1);
    expect(out).toMatch(/<label[^>]*>Agent/);
    expect(text(out)).toContain("The list of agents didn't load.");
  });

  it("ASCII sources, no commission, no percentage", () => {
    for (const src of [viewSrc, itemsSrc, listSrc, merchantsSrc, mineSrc]) {
      expect(src).not.toMatch(BANNED);
      expect(src).not.toMatch(/commission/i);
    }
  });
});
