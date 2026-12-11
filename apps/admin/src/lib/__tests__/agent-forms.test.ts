import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import assistApi from "../../../../api/src/modules/admin-agents/assist.ts?raw";
import assistRules from "../../../../api/src/lib/assist.ts?raw";
import apiSrc from "../agents-api.ts?raw";
import stateSrc from "../assist-panel-state.ts?raw";
import viewSrc from "../agent-forms-view.ts?raw";
import piecesSrc from "../../components/console/review/AgentForms.tsx?raw";
import addSrc from "../../pages/agents/AddMerchant.tsx?raw";
import panelSrc from "../../pages/agents/AssistPanel.tsx?raw";
import { agentMayStay } from "../../components/console/ops-menu.js";
import { AddDone, AddForm, AssistSteps, type AddFormProps, type AssistStepsProps } from "../../components/console/review/AgentForms.js";
import { AddMerchant } from "../../pages/agents/AddMerchant.js";
import { AssistPanel } from "../../pages/agents/AssistPanel.js";
import {
  ADD_LIMIT_WORDS,
  ADD_TIMEOUT_MS,
  CHECK_TIMEOUT_MS,
  FORBIDDEN_WORDS,
  LINK_MS,
  OFFLINE_FORM_WORDS,
  addBody,
  addOutcome,
  addReady,
  addedWords,
  agentFormsOpenTo,
  checkAdded,
  codeFailure,
  listName,
  sendFailure,
  type AddInput,
} from "../agent-forms-view.js";
import { addAgentMerchant, confirmAssist, startAssist, type AgentMerchant } from "../agents-api.js";
import { ApiClientError } from "../api.js";
import { ASSIST_IDLE, assistStep, linkLifeMs, type AssistEvent, type AssistState } from "../assist-panel-state.js";

/**
 * Phase 7 O5c: Add merchant and "Fill in onboarding" on v2. Pins v1's
 * three calls, that a lost answer can't invite a blind second press, that
 * the code and the link are never cached, and the words.
 */

const who = vi.hoisted(() => ({ role: "admin_sales" as string }));
vi.mock("../auth.js", async (load) => ({ ...(await load<object>()), getAdminClaims: () => ({ role: who.role }) }));

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[^\x09\x0a\x0d\x20-\x7e]/;
const LIST = "My merchants";
const LINK = "https://merchant.example/assist#token=SECRET";
const noop = () => undefined;
const err = (status: number, code: string, message = "api words", field?: string) => new ApiClientError(status, code, message, field);
const html = (el: ReactElement) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)) as ReactElement,
  ).replace(/&#x27;/g, "'");
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const tags = (markup: string, part: string) => (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((t) => t.includes(part));

const merchant = (over: Partial<AgentMerchant> = {}): AgentMerchant => ({
  id: "mer_1",
  owner_type: "individual",
  name: "Jane Wanjiku",
  email: "jane@example.com",
  phone: "+254712345678",
  status: "invited",
  onboarding: { step: 1, of: 5, label: "Welcome" },
  invite_pending: true,
  assist_ready: false,
  invited_at: "2026-12-10T08:00:00.000Z",
  onboarding_source: "agent_invite",
  agent: { id: "adm_1", name: "Otieno" },
  created_at: "2026-12-10T08:00:00.000Z",
  last_activity_at: "2026-12-10T08:00:00.000Z",
  ...over,
});
const INPUT: AddInput = { owner_type: "individual", name: "Jane Wanjiku", email: "Jane@Example.com", phone: "0712345678" };

const form = (over: Partial<AddFormProps> = {}) =>
  html(
    createElement(AddForm, {
      ownerType: "individual",
      name: "Jane",
      email: "jane@example.com",
      phone: "0712 345 678",
      busy: false,
      checking: false,
      online: true,
      problem: null,
      attempt: 0,
      list: LIST,
      returned: false,
      onOwnerType: noop,
      onChange: noop,
      onSubmit: noop,
      onCheck: noop,
      onStartAgain: noop,
      ...over,
    }),
  );
const steps = (over: Partial<AssistStepsProps> = {}) =>
  html(
    createElement(AssistSteps, {
      id: "mer_1",
      name: "Jane Wanjiku",
      step: "start",
      sentTo: "",
      resent: false,
      code: "",
      wrongCode: false,
      portalUrl: null,
      busy: null,
      online: true,
      alert: null,
      onSend: noop,
      onCode: noop,
      onConfirm: noop,
      onClose: noop,
      ...over,
    }),
  );

beforeEach(() => {
  who.role = "admin_sales";
  vi.stubGlobal("document", { title: "" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("calls", () => {
  it("keeps v1's paths, bodies and keys; confirm sends no key", async () => {
    type Init = { method?: string; body?: string; headers?: Record<string, string> };
    const seen: Array<[string, Init]> = [];
    vi.stubGlobal("fetch", (url: string, init: Init) => {
      seen.push([url.replace(/^https?:\/\/[^/]+/, ""), init]);
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    const storage = { getItem: () => null, setItem: noop, removeItem: noop };
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: storage });
    await addAgentMerchant(addBody({ owner_type: "company", name: " Kamau Ltd ", email: " a@b.co ", phone: " 0712345678 " }));
    await startAssist("mer_1");
    await confirmAssist("mer_1", "chl_1", "123456");
    expect(seen.map(([u, i]) => `${i.method} ${u}`)).toEqual([
      "POST /admin/agents/merchants",
      "POST /admin/agents/merchants/mer_1/assist/start",
      "POST /admin/agents/merchants/mer_1/assist",
    ]);
    const [add, start, confirm] = seen.map(([, i]) => i) as [Init, Init, Init];
    expect(JSON.parse(add.body!)).toEqual({ owner_type: "company", name: "Kamau Ltd", email: "a@b.co", phone: "0712345678" });
    expect(add.headers?.["Idempotency-Key"]).toMatch(/^adm-/);
    expect(start.body).toBeUndefined();
    expect(start.headers?.["Idempotency-Key"]).toMatch(/^adm-/);
    expect(JSON.parse(confirm.body!)).toEqual({ challenge_id: "chl_1", code: "123456" });
    expect(confirm.headers).not.toHaveProperty("Idempotency-Key");
  });

  it("keeps v1's button check", () => {
    const ok = { name: "Jo", email: "a@b", phone: "071234567" };
    expect(addReady(ok)).toBe(true);
    expect(addReady({ ...ok, name: " J " })).toBe(false);
    expect(addReady({ ...ok, email: "ab" })).toBe(false);
    expect(addReady({ ...ok, phone: "07123456" })).toBe(false);
  });
});

describe("the owner's code and the link", () => {
  it("never reach React Query, storage, the console or this app's address", () => {
    for (const src of [panelSrc, piecesSrc, stateSrc, viewSrc, apiSrc])
      expect(src).not.toMatch(
        /react-query|localStorage|sessionStorage|indexedDB|cookie|clipboard|postMessage|console\.|useNavigate|history\.|location\b/,
      );
    expect(viewSrc).not.toMatch(/portal_url|access_token/);
  });

  it("the link is on the page only at the last step, opening outside this app", () => {
    for (const step of ["start", "code"] as const) expect(steps({ step, portalUrl: LINK })).not.toContain("SECRET");
    expect(steps({ step: "ready", portalUrl: null })).not.toContain("Open onboarding (");
    const [a] = tags(steps({ step: "ready", portalUrl: LINK }), "SECRET");
    expect(a).toContain('target="_blank"');
    expect(a).toContain('rel="noopener noreferrer"');
  });

  it("keeps the link until the API's expires_at, an hour at most", () => {
    expect(assistRules).toMatch(/ASSIST_TTL_SECONDS\s*=\s*60 \* 60/);
    const at = Date.parse("2026-12-10T08:00:00.000Z");
    expect(linkLifeMs("2026-12-10T08:30:00.000Z", at)).toBe(LINK_MS / 2);
    // A wrong clock neither keeps it longer nor drops it at once.
    expect(linkLifeMs("2026-12-10T12:00:00.000Z", at)).toBe(LINK_MS);
    expect(linkLifeMs("2026-12-10T07:00:00.000Z", at)).toBe(LINK_MS);
    expect(linkLifeMs("", at)).toBe(LINK_MS);
  });

  const play = (...events: AssistEvent[]): AssistState => events.reduce(assistStep, ASSIST_IDLE);
  const on = (s: AssistState, ...events: AssistEvent[]): AssistState => events.reduce(assistStep, s);
  const sent = (attempt: number, id = "chl_1"): AssistEvent => ({ type: "sent", attempt, id, to: "07** 678" });
  const typed: AssistEvent = { type: "code", value: "123456" };
  const accepted = (attempt: number): AssistEvent => ({ type: "accepted", attempt, url: LINK, expiresAt: "2026-12-10T09:00:00.000Z" });
  const refused = (attempt: number, e: unknown): AssistEvent => ({ type: "failed", attempt, failure: codeFailure(e) });
  const ready = () => play({ type: "send" }, sent(1), typed, { type: "confirm" }, accepted(2));

  it("an accepted code is dropped and the link shows", () => {
    expect(ready()).toMatchObject({ code: "", challenge: null, busy: null, link: { url: LINK } });
  });

  it("closing (a press on the link closes too), another owner and the end of the hour each drop the link", () => {
    expect(piecesSrc).toMatch(/href=\{p\.portalUrl\}[^>]*onClick=\{p\.onClose\}/);
    for (const e of [{ type: "close" }, { type: "open" }, { type: "over" }] as const)
      expect(JSON.stringify(assistStep(ready(), e))).not.toContain("SECRET");
    // Nobody pressed anything, so focus isn't moved.
    expect(assistStep(ready(), { type: "over" }).alert).toMatchObject({ takeFocus: false });
    expect(assistStep(ASSIST_IDLE, { type: "over" })).toBe(ASSIST_IDLE);
  });

  it("closing drops a typed code", () => {
    expect(play({ type: "send" }, sent(1), typed, { type: "close" })).toMatchObject({ code: "", challenge: null });
  });

  it("a late answer after a close or a switch changes nothing", () => {
    for (const e of [{ type: "close" }, { type: "open" }] as const) {
      const gone = play({ type: "send" }, sent(1), typed, { type: "confirm" }, e);
      for (const late of [accepted(2), sent(2), refused(2, err(401, "otp_incorrect"))]) expect(assistStep(gone, late)).toBe(gone);
    }
    const closed = play({ type: "close" });
    expect(assistStep(closed, { type: "send" })).toBe(closed);
  });

  it("a double press is one press", () => {
    const sending = play({ type: "send" });
    expect(assistStep(sending, { type: "send" })).toBe(sending);
    const confirming = play({ type: "send" }, sent(1), typed, { type: "confirm" });
    expect(assistStep(confirming, { type: "confirm" })).toBe(confirming);
    expect(assistStep(confirming, { type: "send" })).toBe(confirming);
    const short = play({ type: "send" }, sent(1), { type: "code", value: "123" });
    expect(assistStep(short, { type: "confirm" })).toBe(short);
  });

  it("a new code empties the boxes; a failure keeps or empties them, and each is a new alert", () => {
    expect(play({ type: "send" }, sent(1), typed, { type: "send" }, sent(2, "chl_2"))).toMatchObject({
      code: "",
      challenge: { id: "chl_2", resent: true },
    });
    const wrong = play({ type: "send" }, sent(1), typed, { type: "confirm" }, refused(2, err(401, "otp_incorrect")));
    expect(wrong).toMatchObject({ code: "123456", wrongCode: true, alert: { takeFocus: false } });
    expect(on(wrong, { type: "confirm" }, refused(3, err(401, "otp_incorrect"))).alert!.id).not.toBe(wrong.alert!.id);
    expect(on(wrong, { type: "confirm" }, refused(3, err(410, "otp_expired")))).toMatchObject({ code: "", wrongCode: false });
    // A resend with no answer: whatever code they hold has no challenge here.
    const lost: AssistEvent = { type: "failed", attempt: 2, failure: sendFailure(new TypeError("x")) };
    expect(play({ type: "send" }, sent(1), typed, { type: "send" }, lost)).toMatchObject({ code: "", challenge: null, busy: null });
  });

  it("a code refused by the API isn't repeated back", () => {
    for (const e of [err(401, "otp_incorrect"), err(410, "otp_expired"), err(500, "x"), new TypeError("Failed to fetch")])
      expect(codeFailure(e).words).not.toMatch(/\d/);
  });
});

describe("one press of Add", () => {
  const press = async (thrown: unknown, read: (q: string) => Promise<{ data: AgentMerchant[] }>) => {
    const spy = vi.fn(read);
    const out = await addOutcome(INPUT, LIST, { post: () => Promise.reject(thrown), read: spy });
    return { out, spy };
  };
  const none = async () => ({ data: [] as AgentMerchant[] });

  it("takes the API's answer, with no read", async () => {
    const read = vi.fn(none);
    for (const [sent, invite] of [[true, "sent"], [false, "failed"]] as const)
      expect(await addOutcome(INPUT, LIST, { post: async () => ({ merchant: merchant(), invite_sent: sent }), read })).toMatchObject({
        kind: "added",
        invite,
      });
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["no answer", new TypeError("Failed to fetch")],
    ["a timeout", new DOMException("timed out", "TimeoutError")],
    ["a 5xx", err(500, "internal_error", "stack")],
    ["an unexplained 4xx", err(400, "unknown_error", "stack")],
  ])("after %s it looks for them by email before anything can be sent again", async (_n, thrown) => {
    const missing = await press(thrown, none);
    expect(missing.spy.mock.calls).toEqual([["jane@example.com"]]);
    expect(missing.out).toMatchObject({ kind: "unclear", email: "jane@example.com", locked: true });
    expect((missing.out as { words: string }).words).toContain("couldn't confirm");
    expect((missing.out as { words: string }).words).not.toContain("stack");

    const unread = await press(thrown, () => Promise.reject(new TypeError("offline")));
    expect(unread.out).toMatchObject({ kind: "unclear", locked: true });

    // A near match is someone else.
    expect((await press(thrown, async () => ({ data: [merchant({ email: "xjane@example.com" })] }))).out.kind).toBe("unclear");
    const fresh = merchant({ created_at: new Date().toISOString() });
    expect((await press(thrown, async () => ({ data: [fresh] }))).out).toMatchObject({ kind: "added", invite: "unknown" });
  });

  it("claims nothing for someone who was there before, or who already has a password", async () => {
    const old = merchant({ created_at: new Date(Date.now() - 6 * 60_000).toISOString() });
    const accepted = merchant({ created_at: new Date().toISOString(), invite_pending: false });
    for (const m of [old, accepted]) {
      const { out } = await press(new TypeError("x"), async () => ({ data: [m] }));
      if (out.kind !== "listed") throw new Error(out.kind);
      const { title, body } = addedWords(out, LIST);
      expect(title).toBe("Already on My merchants");
      expect(body.includes("Resend")).toBe(m.invite_pending);
      expect(text(html(createElement(AddDone, { outcome: out, list: LIST, onAnother: noop })))).not.toMatch(/Added|emailed|reviewer/);
    }
  });

  it("an empty answer is no answer", async () => {
    const post = async () => null as never;
    expect(await addOutcome(INPUT, LIST, { post, read: none })).toMatchObject({ kind: "unclear", locked: true });
  });

  it("a hung press and a hung read still end", async () => {
    vi.useFakeTimers();
    const hang = () => new Promise<never>(noop);
    const out = addOutcome(INPUT, LIST, { post: hang, read: hang });
    await vi.advanceTimersByTimeAsync(ADD_TIMEOUT_MS + CHECK_TIMEOUT_MS);
    expect(await out).toMatchObject({ kind: "unclear", locked: true });
  });

  it("Check again unlocks only on a list that loaded without them", async () => {
    expect(await checkAdded(INPUT.email, LIST, none, true)).toMatchObject({ locked: false });
    expect(await checkAdded(INPUT.email, LIST, () => Promise.reject(new Error("x")), true)).toMatchObject({ locked: true });
    expect(await checkAdded(INPUT.email, LIST, async () => ({ data: [merchant()] }), true)).toMatchObject({ kind: "listed" });
  });

  it("a search the API would refuse as too long is cut, and the email still matches in full", async () => {
    const long = `${"a".repeat(120)}@example.com`;
    const read = vi.fn(async (_q: string) => ({ data: [merchant({ email: long })] }));
    expect((await checkAdded(long, LIST, read, false)).kind).toBe("listed");
    expect(read.mock.calls[0]![0]).toHaveLength(100);
  });

  it("an explained refusal ties to its field, with no read", async () => {
    const taken = await press(err(409, "account_exists", "That phone number is already on a CRAL account.", "phone"), none);
    expect(taken.spy).not.toHaveBeenCalled();
    expect(taken.out).toMatchObject({ kind: "refused", field: "phone", fieldWords: "That phone number is already on a CRAL account." });
    expect((taken.out as { words: string }).words).toContain("they're on My merchants");
    expect((await press(err(422, "invalid_phone", "Not valid.", "phone"), none)).out).toMatchObject({ field: "phone" });
    for (const field of ["name", "email", "phone", undefined]) {
      const { out } = await press(err(422, "invalid_request", "zod words", field), none);
      expect(out).toMatchObject({ kind: "refused", field: field ?? null });
      expect(JSON.stringify(out)).not.toContain("zod");
    }
    expect((await press(err(403, "insufficient_scope"), none)).out).toMatchObject({ words: FORBIDDEN_WORDS, field: null });
    expect((await press(err(429, "rate_limited"), none)).out).toMatchObject({ words: ADD_LIMIT_WORDS });
    expect((await press(err(409, "other", "Say why."), none)).out).toMatchObject({ words: "Say why.", field: null });
  });

  it("says the email went only when the API said so", () => {
    const words = (invite: "sent" | "failed" | "unknown") => addedWords({ kind: "added", merchant: merchant(), invite }, LIST).body;
    expect(words("sent")).toContain("We emailed jane@example.com a link");
    expect(words("sent")).toContain("7 days");
    expect(words("failed")).toContain("didn't go out");
    expect(words("unknown")).toContain("don't add them again");
    for (const invite of ["failed", "unknown"] as const) expect(words(invite)).not.toContain("We emailed");
  });
});

describe("assist failures", () => {
  it("a text that failed ends the code step: the API voids the older code first", () => {
    expect(assistApi).toMatch(/await\s+smsAdapter\.send\(/);
    expect(sendFailure(err(503, "sms_send_failed"))).toMatchObject({ startOver: true });
    expect(sendFailure(err(503, "sms_send_failed")).words).toContain("any earlier code no longer works");
  });

  it("words every send failure", () => {
    const lost = sendFailure(new TypeError("x"));
    expect(lost.startOver).toBe(true);
    expect(lost.words).toContain("A text may have gone out, but that code can't be used here.");
    expect(sendFailure(err(429, "rate_limited"))).toMatchObject({ startOver: false });
    expect(sendFailure(err(429, "rate_limited")).words).not.toContain("still work");
    expect(sendFailure(err(409, "phone_not_verified", "Not verified yet.")).words).toBe("Not verified yet.");
    expect(sendFailure(err(403, "insufficient_scope")).words).toBe(FORBIDDEN_WORDS);
  });

  it("words every code failure", () => {
    expect(codeFailure(err(401, "otp_incorrect"))).toMatchObject({ wrongCode: true, clearCode: false, startOver: false });
    expect(codeFailure(err(410, "otp_expired", "Used."))).toMatchObject({ words: "Used.", clearCode: true, wrongCode: false });
    expect(codeFailure(new TypeError("x")).words).toContain("couldn't confirm");
    expect(codeFailure(err(500, "internal_error", "stack")).words).not.toContain("stack");
    expect(codeFailure(err(409, "onboarding_submitted", "Already sent.")).words).toBe("Already sent.");
    expect(codeFailure(err(403, "insufficient_scope")).words).toBe(FORBIDDEN_WORDS);
  });
});

describe("Add merchant", () => {
  it("one h1, a label on every field, v1's input modes, no autofill of the agent's own details", () => {
    const out = form();
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(text(out)).toContain("you never see or set it");
    for (const id of ["am-name", "am-email", "am-phone"]) {
      expect(tags(out, `for="${id}"`)).toHaveLength(1);
      expect(tags(out, `id="${id}"`)[0]).toContain('autoComplete="off"');
    }
    expect(tags(out, 'id="am-email"')[0]).toContain('inputMode="email"');
    expect(tags(out, 'id="am-phone"')[0]).toContain('type="tel"');
    // The API's own limits.
    const max = ["am-name", "am-email", "am-phone"].map((id) => /maxLength="(\d+)"/.exec(tags(out, `id="${id}"`)[0]!)?.[1]);
    expect(max).toEqual(["200", "320", "30"]);
    expect(tags(out, 'type="radio"')).toHaveLength(2);
    expect(out).toContain("<legend");
    expect(text(form({ ownerType: "company" }))).toContain("Company name");
    expect(out).not.toContain("cr-btn--sm");
    expect(out).not.toContain("%");
    expect(out).not.toMatch(BANNED);
  });

  it("a refusal: one alert, the detail on its field, and what was typed still there", () => {
    const out = form({ problem: { kind: "refused", words: "Nobody was added: check the email.", field: "email", fieldWords: "Already used." } });
    expect(tags(out, 'role="alert"')).toHaveLength(1);
    expect(tags(out, 'role="alert"')[0]).toContain('tabindex="-1"');
    const email = tags(out, 'id="am-email"')[0]!;
    expect(email).toContain('aria-invalid="true"');
    expect(email).toContain('aria-describedby="am-email-msg"');
    expect(email).toContain('value="jane@example.com"');
    expect(tags(out, 'id="am-phone"')[0]).not.toContain("aria-invalid");
    expect(text(out)).toContain("Already used.");
  });

  it("in doubt: no Add button, Check again and the list instead", () => {
    const doubt: AddFormProps["problem"] = { kind: "unclear", email: "jane@example.com", words: "Unsure.", locked: true };
    const out = form({ problem: doubt });
    expect(out).not.toContain('type="submit"');
    expect(text(out)).toContain("Check again");
    expect(tags(out, 'href="/my-merchants"')).toHaveLength(1);
    // What was typed stays readable and can't change under the doubt; Start again is the way out.
    for (const id of ["am-name", "am-email", "am-phone"]) expect(tags(out, `id="${id}"`)[0]).toMatch(/readonly/i);
    expect(tags(out, "<fieldset")[0]).toContain("disabled");
    expect(text(out)).toContain("Start again");
    const unlocked = form({ problem: { ...doubt, locked: false } });
    expect(unlocked).toContain('type="submit"');
    expect(unlocked).not.toMatch(/readonly/i);
  });

  it("offline is told and never blocks", () => {
    const out = form({ online: false });
    expect(text(out)).toContain(OFFLINE_FORM_WORDS);
    expect(tags(out, 'type="submit"')[0]).not.toContain("disabled");
    expect(tags(form({ name: "" }), 'type="submit"')[0]).toContain("disabled");
  });

  it("done: the words for each outcome under one h1", () => {
    const done = (invite: "sent" | "failed" | "unknown") =>
      html(createElement(AddDone, { outcome: { kind: "added", merchant: merchant(), invite }, list: LIST, onAnother: noop }));
    expect(done("sent")).toMatch(/<h1[^>]*>Invite sent<\/h1>/);
    expect(text(done("sent"))).toContain("a CRAL reviewer checks the account");
    expect(text(done("failed"))).not.toContain("Invite sent");
    expect(text(done("unknown"))).not.toContain("Invite sent");
    expect(done("sent")).not.toMatch(BANNED);
  });

  it("opens for a sales agent and the owner; anyone else is told", () => {
    const open = (role: string) => {
      who.role = role;
      return text(html(createElement(AddMerchant)));
    };
    expect(open("admin_sales")).toContain("Add and send invite");
    expect(open("admin_super")).toContain("Add and send invite");
    for (const role of ["admin_reviewer", "admin_support", "admin_finance"]) {
      expect(open(role)).toContain("Your account can't open this");
      expect(open(role)).not.toContain("Add and send invite");
    }
    expect(agentFormsOpenTo(undefined)).toBe(true);
    expect(listName(true)).toBe("Agent sign-ups");
    expect(agentMayStay("/my-merchants/new")).toBe(true);
  });

  it("a press is never parked offline to go later", () => {
    expect(addSrc).toMatch(/networkMode:\s*"always"/);
  });
});

describe("Fill in onboarding", () => {
  it("keeps the consent words at each step", () => {
    const start = text(html(createElement(AssistPanel, { m: merchant({ assist_ready: true }), onClose: noop })));
    expect(start).toContain("that's their consent");
    expect(start).toContain("They still add the payout details, accept the terms and send it for review themselves.");
    const code = text(steps({ step: "code", sentTo: "07** *** 678" }));
    expect(code).toContain("We texted a code to the owner's phone (07** *** 678).");
    expect(code).toContain("Only take it from them in person.");
    expect(text(steps({ step: "code", sentTo: "x", resent: true }))).toContain("a new code to the owner's phone (x). The old one no longer works.");
    expect(text(steps({ step: "ready", portalUrl: LINK }))).toContain("Your access ends in an hour, and the owner can end it sooner.");
  });

  it("the code: labelled boxes, Start at six digits, always a way out", () => {
    const out = steps({ step: "code", code: "12345" });
    expect(tags(out, 'for="assist-mer_1-code"')).toHaveLength(1);
    expect(tags(out, 'id="assist-mer_1-code"')[0]).toContain('inputMode="numeric"');
    expect(tags(out, 'type="submit"')[0]).toContain("disabled");
    expect(tags(steps({ step: "code", code: "123456" }), 'type="submit"')[0]).not.toContain("disabled");
    for (const busy of [null, "send", "confirm"] as const)
      expect(steps({ step: "code", busy })).toMatch(/<button type="button" class="cr-btn cr-btn--ghost[^>]*>(?:<span[^>]*>)*Cancel/);
    expect(tags(steps({ step: "code", wrongCode: true, alert: { id: 1, words: "No.", takeFocus: false } }), 'aria-invalid="true"')).toHaveLength(6);
  });

  it("one alert, an h3 under the row's h2, offline told and not blocking", () => {
    const out = steps({ alert: { id: 1, words: "Something.", takeFocus: true }, online: false });
    expect(tags(out, 'role="alert"')).toHaveLength(1);
    expect(out).not.toMatch(/<h[12]\b/);
    expect(tags(out, 'id="assist-mer_1"')[0]).toMatch(/^<h3/);
    expect(text(out)).toContain(OFFLINE_FORM_WORDS);
    expect(out).not.toMatch(/<button[^>]*disabled/);
    expect(out).not.toContain("cr-btn--sm");
    for (const step of ["start", "code", "ready"] as const) expect(steps({ step, portalUrl: LINK })).not.toMatch(BANNED);
  });

  it("the sources are plain ASCII", () => {
    for (const src of [viewSrc, stateSrc, piecesSrc, addSrc, panelSrc]) expect(src).not.toMatch(BANNED);
  });
});
