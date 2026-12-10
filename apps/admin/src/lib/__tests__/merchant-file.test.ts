import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import api from "../../../../api/src/modules/admin-merchants/service.ts?raw";
import schedule from "../../../../api/src/modules/payouts/schedule.ts?raw";
import pageSrc from "../../pages/MerchantFile.tsx?raw";
import viewSrc from "../merchant-file-view.ts?raw";
import partsSrc from "../../components/console/review/MerchantFileParts.tsx?raw";
import * as status from "../../components/console/status.js";
import { DeclaredPanel, FleetSection } from "../../components/console/review/MerchantFileParts.js";
import { ApproveModal, ReasonModal, UploadRequestModal } from "../../components/console/review/modals.js";
import { MerchantFile } from "../../pages/MerchantFile.js";
import { ApiClientError } from "../api.js";
import type { AdminRole } from "../auth-api.js";
import {
  CHANGES_HINT,
  FILE_MUTATION,
  approveSheet,
  backLink,
  declaredGroups,
  docChanged,
  docMark,
  driverRow,
  failedWords,
  fileDock,
  fileKey,
  fileSections,
  fleetItem,
  markAnswered,
  messageHref,
  recover,
  reopenSheet,
  sectionDone,
  sheetOpen,
  verifiedWords,
  waitingVehicles,
} from "../merchant-file-view.js";
import {
  approveMerchant,
  decideBusinessDocument,
  fetchMerchantFile,
  reopenMerchantReview,
  requestMerchantChanges,
  setMerchantChecklistItem,
  type MerchantFile as File,
} from "../merchants-api.js";
import { readRun } from "../payouts-view.js";
import { merchantStatusView } from "../people-view.js";
import type { ChecklistBlock, ChecklistItem, CheckResult } from "../vehicles-api.js";

/**
 * Phase 7 O5b: the merchant file on v2. Pins v1's calls, the checklist-first
 * gate, who sees which link, what each sheet says, and the page's states.
 */

// No DOM here: a sheet renders in place instead of into `document.body`.
vi.mock("react-dom", async (load) => ({ ...(await load<object>()), createPortal: (node: unknown) => node }));
const online = (onLine: boolean) => void vi.stubGlobal("navigator", { onLine });
beforeEach(() => {
  vi.stubGlobal("document", { title: "", body: {} });
  online(true);
});
afterEach(() => void vi.unstubAllGlobals());

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[^\x09\x0a\x0d\x20-\x7e]/;
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const text = (markup: string) => decode(markup.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const tags = (markup: string, part: string) => (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).map(decode).filter((t) => t.includes(part));
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

const check = (id: string, result: CheckResult, document: string | null): ChecklistItem => ({ id, group: "g", document, label: `Check ${id}`, help: "", result, note: null, skipped: false });
const block = (items: ChecklistItem[]): ChecklistBlock => {
  const outstanding = items.filter((i) => i.result === "pending").length;
  return {
    items,
    checked: items.length - outstanding,
    total: items.length,
    flagged: items.filter((i) => i.result === "flag").length,
    outstanding,
    complete: outstanding === 0,
    suggested_note: { changes: "The ID is blurred.", reject: "" },
  };
};

const file = (over: Partial<File> = {}, result: CheckResult = "pass"): File => {
  const id = block([check("id_name", result, "national_id")]);
  const whole = block([check("payout", "pass", null)]);
  return {
    id: "mer_1",
    name: "Wanjiku Motors",
    initials: "WM",
    approved: false,
    approved_at: null,
    badge: "new_merchant",
    review_state: "in_review",
    review_note: null,
    changes_requested_at: null,
    owner_type: "individual",
    contact: "Jane Wanjiku \u00b7 +254712345678",
    joined: "2026-11-30T22:30:00.000Z",
    towns: ["Nairobi"],
    note: null,
    can_decide: result !== "pending",
    can_approve: result === "pass",
    approve_blockers: { checklist_outstanding: result === "pending" ? 1 : 0, flagged: result === "flag" ? 1 : 0, documents: result === "pass" ? 0 : 1 },
    outstanding_documents: [],
    business_documents: [
      {
        kind: "national_id",
        label: "National ID",
        state: result === "pass" ? "ok" : "pending",
        document_id: "doc_1",
        review_note: null,
        original_name: "id.pdf",
        expires_at: null,
        reviewed_at: null,
        checklist: id,
      },
    ],
    business_checklist: whole,
    checklist: id,
    declared: {
      person: { full_name: "Jane Wanjiku", national_id: "12345678", kra_pin: "A001234567B" },
      company: null,
      contact: { email: "jane@example.com", phone: "+254712345678", phone_verified: true },
      payout: { method: "mpesa", mpesa_name: "Jane W", bank_name: null, bank_account_name: null, bank_account_number: null },
    },
    events: [],
    stats: { submitted: 2, live: 1, waiting: 1, rejected: 0 },
    review_next: { id: "veh_1", registration: "KDA 001A" },
    fleet: [
      {
        id: "veh_1",
        registration: "KDA 001A",
        title: "Toyota Axio",
        spec: "car \u00b7 2019 \u00b7 \u2014",
        status: "pending",
        bucket: "needs_review",
        docs_accepted: 1,
        docs_total: 3,
        docs_has_issue: true,
        daily_rate: { amount: 450000, currency: "KES" },
        submitted_at: "2026-12-01T08:00:00.000Z",
      },
    ],
    fleet_summary: "",
    drivers: [{ id: "drv_1", full_name: "Peter Mwangi", status: "live", county: "Kiambu" }],
    ...over,
  };
};

const person = (role: AdminRole, assigned_queues: string[] = []) => ({ role, assigned_queues });
const OWNER = person("admin_super");
const REVIEWER = person("admin_reviewer", ["merchants"]);
const REVIEWER_ALL = person("admin_reviewer", ["merchants", "vehicles", "drivers"]);

function page(m: File | null, { me = OWNER, from = "", error }: { me?: object; from?: string; error?: Error } = {}): string {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  client.setQueryData(["admin", "me"], me);
  if (m) client.setQueryData(fileKey("mer_1"), m);
  if (error) client.getQueryCache().build(client, { queryKey: fileKey("mer_1") }).setState({ status: "error", error, fetchStatus: "idle" });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        MemoryRouter,
        { initialEntries: [`/merchants/mer_1${from ? `?from=${from}` : ""}`] },
        createElement(Routes, null, createElement(Route, { path: "/merchants/:merchantId", element: createElement(MerchantFile) })),
      ),
    ) as ReactElement,
  );
}

describe("calls", () => {
  it("keeps v1's paths, bodies, keys and query key", async () => {
    type Init = { method?: string; body?: string; headers?: Record<string, string> };
    const seen: Array<[string, Init]> = [];
    vi.stubGlobal("fetch", (url: string, init: Init) => {
      seen.push([url.replace(/^https?:\/\/[^/]+/, ""), init]);
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    vi.stubGlobal("window", { sessionStorage: { getItem: () => null } });
    await fetchMerchantFile("mer_1");
    await decideBusinessDocument("mer_1", "kra_pin", "reject", "Blurred");
    await decideBusinessDocument("mer_1", "kra_pin", "accept");
    await setMerchantChecklistItem("mer_1", "id_name", "flag", "Not theirs");
    await approveMerchant("mer_1");
    await requestMerchantChanges("mer_1", "Fix the ID");
    await reopenMerchantReview("mer_1");
    const at = "/admin/merchants/mer_1";
    expect(seen.map(([u, i]) => [u, i.method ?? "GET", i.body ?? null])).toEqual([
      [at, "GET", null],
      [`${at}/documents/kra_pin/decision`, "POST", '{"decision":"reject","note":"Blurred"}'],
      [`${at}/documents/kra_pin/decision`, "POST", '{"decision":"accept"}'],
      [`${at}/checklist`, "POST", '{"item_id":"id_name","result":"flag","note":"Not theirs"}'],
      [`${at}/approve`, "POST", null],
      [`${at}/request-changes`, "POST", '{"note":"Fix the ID"}'],
      [`${at}/reopen`, "POST", null],
    ]);
    const keys = seen.map(([, i]) => i.headers?.["Idempotency-Key"]);
    expect(keys.map(Boolean)).toEqual([false, true, true, false, true, true, true]);
    expect(new Set(keys.filter(Boolean)).size).toBe(5);
    expect(fileKey("mer_1")).toEqual(["admin", "merchants", "file", "mer_1"]);
  });

  it("never parks an action offline, and the read after a failure always ends", async () => {
    expect(FILE_MUTATION).toEqual({ networkMode: "always", retry: false });
    expect(await readRun("mer_1", () => Promise.reject(new TypeError("offline")))).toBeNull();
    expect(await readRun<File>("mer_1", () => new Promise(() => {}), 5)).toBeNull();
    expect(await readRun<File>("mer_1", async () => file({ id: "mer_2" }))).toBeNull();
    expect((await readRun<File>("mer_1", async () => file()))?.name).toBe("Wanjiku Motors");
  });
});

describe("rules", () => {
  it("shows a dock from the API's own verdict", () => {
    expect(fileDock(file())).toBe("approve");
    expect(fileDock(file({}, "flag"))).toBe("flagged");
    expect(fileDock(file({ can_approve: false, approve_blockers: { checklist_outstanding: 0, flagged: 0, documents: 1 } }))).toBe("documents");
    expect(fileDock(file({ approved: true }))).toBe("approved");
  });

  it("closes a sheet the file no longer allows", () => {
    const open = file();
    const approved = file({ approved: true });
    expect([sheetOpen("approve", open), sheetOpen("changes", open), sheetOpen("reopen", open)]).toEqual([true, true, false]);
    expect([sheetOpen("approve", approved), sheetOpen("changes", approved), sheetOpen("reopen", approved)]).toEqual([false, false, true]);
    expect(sheetOpen("approve", file({}, "flag"))).toBe(false);
    expect(sheetOpen("changes", file({}, "pending"))).toBe(false);
  });

  it("builds a section per document plus the account-wide checks, worded by owner type", () => {
    expect(fileSections(file()).map((s) => [s.key, s.label, s.doc !== null])).toEqual([
      ["national_id", "National ID", true],
      ["business", "Consistency and payout", false],
    ]);
    expect(fileSections(file({ owner_type: "company" }))[1]!.label).toBe("The business as a whole");
    expect(fileSections(file({ business_checklist: block([]) }))).toHaveLength(1);
    const [doc, whole] = fileSections(file());
    expect(sectionDone(doc!)).toEqual({ words: "National ID accepted - checklist complete.", flagged: false });
    expect(sectionDone(whole!).words).toBe("Consistency and payout checked.");
    expect(sectionDone(fileSections(file({}, "flag"))[0]!).flagged).toBe(true);
  });

  it("says verified only where the API does", () => {
    expect(merchantStatusView(file({}, "pending")).label).toBe("Not verified yet");
    expect(merchantStatusView(file())).toEqual({ tone: "review", label: "Ready to decide" });
    expect(merchantStatusView(file({ badge: "changes_requested" })).label).toBe("Changes sent");
    expect(merchantStatusView(file({ badge: "verified" })).label).toBe("Verified");
    expect(verifiedWords({ approved_at: "2026-12-02T22:30:00.000Z" })).toBe("Verified on 3 Dec 2026");
    const phone = (over: object) => declaredGroups({ declared: { ...file().declared, contact: { ...file().declared.contact, ...over } } })[0]!.rows.at(-1)!.value;
    expect(phone({})).toBe("+254712345678, verified");
    expect(phone({ phone_verified: false })).toBe("+254712345678, not verified");
    expect(phone({ phone: null })).toBeNull();
  });

  it("links only where the person can open the page", () => {
    expect(messageHref(OWNER, { id: "mer_1", name: "A & B" })).toBe("/communications?merchant=mer_1&name=A%20%26%20B");
    for (const me of [undefined, REVIEWER_ALL, person("admin_support"), person("admin_finance"), person("admin_sales")])
      expect(messageHref(me, file())).toBeNull();
    expect(backLink("/vehicles/veh_1", "KDA 001A")).toEqual({ to: "/vehicles/veh_1", label: "Back to KDA 001A" });
    expect(backLink("/vehicles/veh_9", undefined).label).toBe("Back to the vehicle");
    expect(backLink(null, "KDA 001A")).toEqual({ to: "/merchants", label: "All merchants" });
  });

  it("never claims nothing waits: the count is vehicles only", () => {
    expect(waitingVehicles(file())).toBe("1 of their 2 vehicles is waiting for review.");
    expect(waitingVehicles(file({ stats: { submitted: 1, live: 1, waiting: 0, rejected: 0 } }))).toBe("No vehicle of theirs is waiting for review.");
  });

  it("words a failure by what is known", () => {
    const refused = new ApiClientError(409, "merchant_already_approved", "Already verified.");
    expect(failedWords(refused, "reading")).toBe("Already verified.");
    expect(failedWords(refused, "read")).toBe("Already verified.");
    for (const e of [new ApiClientError(500, "server_error", "SQL oops"), new ApiClientError(400, "unknown_error", "raw"), new TypeError("Failed to fetch")]) {
      expect(failedWords(e, "reading")).toBe("We couldn't confirm that. Reading the file again.");
      expect(failedWords(e, "read")).toBe("We couldn't confirm that. This is the file as it stands now.");
      expect(failedWords(e, "unread")).toContain("Check it before you try again.");
    }
    expect(failedWords(refused, "unread")).toContain("couldn't read the file again");
  });

  describe("recover", () => {
    const run = async (read: File | null, err: unknown = new TypeError("x")) => {
      const log: string[] = [];
      let land = (_: File | null) => {};
      const ended = recover<File>(err, {
        keepNote: () => void log.push("keep note"),
        closeSheet: () => void log.push("close"),
        setError: (w) => void log.push(w),
        read: () => {
          log.push("read");
          return new Promise((done) => (land = done));
        },
        onFile: async () => void log.push("file"),
        onUnread: () => void log.push("unread"),
      });
      const before = [...log];
      land(read);
      await ended;
      return { before, after: log.slice(before.length) };
    };
    const start = ["keep note", "close", "We couldn't confirm that. Reading the file again.", "read"];

    it("keeps the note, closes and says so before it reads, then takes the file", async () => {
      expect(await run(file())).toEqual({ before: start, after: ["file", "We couldn't confirm that. This is the file as it stands now."] });
    });

    it("when the read fails too: never a file, and says check before trying again", async () => {
      const { before, after } = await run(null);
      expect(before).toEqual(start);
      expect(after).toEqual(["unread", "We couldn't confirm that. We couldn't read the file again either. Check it before you try again."]);
    });

    it("gives the API's own words for a refusal, and needs no note", async () => {
      const said: string[] = [];
      await recover<File>(new ApiClientError(422, "checklist_flagged", "A check is flagged."), {
        closeSheet: () => {},
        setError: (w) => void said.push(w),
        read: async () => file(),
        onFile: () => {},
        onUnread: () => {},
      });
      expect(said).toEqual(["A check is flagged.", "A check is flagged."]);
    });
  });

  it("closes a document's sheet once that document changes, but not on an answer given in it", () => {
    const at = (over: object) => {
      const m = file();
      return fileSections({ ...m, business_documents: [{ ...m.business_documents[0]!, ...over }] })[0]!;
    };
    const mark = docMark(at({ state: "pending" }));
    expect(docChanged(mark, at({ state: "pending" }))).toBe(false);
    expect(docChanged(mark, at({ state: "ok" }))).toBe(true);
    expect(docChanged(mark, at({ state: "pending", document_id: "doc_2" }))).toBe(true);
    expect(docChanged(mark, undefined)).toBe(true);
    expect(docChanged(markAnswered(mark, at({ state: "ok" })), at({ state: "ok" }))).toBe(false);
    const replaced = at({ state: "pending", document_id: "doc_2" });
    expect(docChanged(markAnswered(mark, replaced), replaced)).toBe(true);
  });

  it("builds fleet and driver rows from the API's fields", () => {
    const v = fleetItem(file().fleet[0]!);
    expect(v).toMatchObject({ sub: "car, 2019", side: "KES 4,500 a day", sideNote: "1 of 3 documents accepted", status: { label: "Needs review" } });
    expect(v.name).toContain("KDA 001A Toyota Axio");
    expect(v.flags).toHaveLength(1);
    expect(fleetItem({ ...file().fleet[0]!, daily_rate: null, docs_has_issue: false })).toMatchObject({ side: "No daily rate", flags: [] });
    expect(driverRow(file().drivers![0]!)).toMatchObject({ to: "/drivers/drv_1", status: { label: "Approved" } });
    expect(driverRow({ id: "d", full_name: "P", status: "new_one", county: "K" }).status.label).toBe("Status not known");
  });
});

describe("sheets", () => {
  const act = { busy: false, onConfirm: () => {}, onClose: () => {} };
  const fn = (name: string) => api.slice(api.indexOf(`export async function ${name}(`)).split("\nexport async function ")[0]!;

  it("Reopen says what it does, and doesn't claim they are told", () => {
    const out = text(html(createElement(ApproveModal, { ...reopenSheet(file()), warn: true, ...act })));
    expect(out).toContain("Reopen Wanjiku Motors's approval?");
    expect(out).toContain("Their listings come off the customer site until you approve again.");
    expect(out).toContain("The daily payout run skips them until then.");
    expect(out).toContain("They aren't told.");
    expect(fn("reopenMerchantReview")).toContain("approved_at: null");
    expect(fn("reopenMerchantReview")).not.toContain("notify(");
    expect(schedule).toContain('.whereNotNull("m.approved_at")');
  });

  it("Approve and Request changes promise the app, and only try SMS and email", () => {
    const out = text(html(createElement(ApproveModal, { ...approveSheet(file({ owner_type: "company" })), ...act })));
    expect(out).toContain("Approve Wanjiku Motors?");
    expect(out).toContain("They see this in the app. We also try SMS and email.");
    expect(out).toContain("1 vehicle is waiting for review.");
    expect(CHANGES_HINT).toContain("We also try SMS and email.");
    for (const name of ["approveMerchant", "requestMerchantChanges"]) expect(fn(name)).toContain("await notify(trx");
  });

  it("keeps a typed note after a failure, and needs one to send", () => {
    const changes = { mode: "changes" as const, subject: "W", suggestedNote: "From the flags", hint: CHANGES_HINT, ...act };
    expect(html(createElement(ReasonModal, { ...changes, initialNote: "My own words" }))).toContain("My own words</textarea>");
    const upload = { docLabel: "National ID", flaggedNote: "Blurred", ...act };
    expect(html(createElement(UploadRequestModal, upload))).toContain("Blurred</textarea>");
    expect(html(createElement(UploadRequestModal, { ...upload, initialNote: "My own words" }))).toContain("My own words</textarea>");
    expect(tags(html(createElement(ReasonModal, { ...changes, suggestedNote: "" })), "cr-btn--primary")[0]).toContain("disabled");
  });
});

describe("pieces", () => {
  it("shows the payout details v1 showed, and nothing more", () => {
    const bank = { ...file().declared, payout: { method: "bank", mpesa_name: "Hidden Name", bank_name: "KCB", bank_account_name: "Wanjiku Ltd", bank_account_number: "0110123456" } };
    const out = text(html(createElement(DeclaredPanel, { m: { declared: bank } })));
    for (const words of ["Method Bank", "Bank KCB", "Account name Wanjiku Ltd", "Account no. 0110123456"]) expect(out).toContain(words);
    expect(out).not.toContain("Hidden Name");
    expect(text(html(createElement(DeclaredPanel, { m: file() })))).toContain("Method M-Pesa Name on the line Jane W Number +254712345678");
    const company = { name: "Wanjiku Ltd", cert_no: null, kra_pin: "P05", email: null, address: "Mombasa Rd" };
    const co = text(html(createElement(DeclaredPanel, { m: { declared: { ...file().declared, company } } })));
    expect(co).toContain("Incorporation no. Not given");
    expect(co).toContain("Contact person");
  });

  it("rows are links only when they can be opened, and still read when they can't", () => {
    const section = (canOpen: boolean) =>
      html(createElement(FleetSection, { id: "fleet", title: "Their fleet", sub: "s", items: [fleetItem(file().fleet[0]!)], canOpen, empty: "None yet." }));
    expect(tags(section(true), 'href="/vehicles/veh_1"')).toHaveLength(1);
    expect(section(false)).not.toContain("<a ");
    expect(tags(section(false), 'aria-hidden="true"').filter((t) => t.startsWith("<span"))).toHaveLength(0);
    expect(text(section(false))).toContain("KDA 001A");
  });
});

describe("page", () => {
  it("has one h1, one alert region, and a Nairobi month", () => {
    const out = page(file());
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(tags(out, 'role="alert"')).toHaveLength(1);
    expect(text(out)).toContain("Individual, Jane Wanjiku, +254712345678, Joined Dec 2026, Nairobi");
  });

  it("is checklist first: no decision until every check is answered", () => {
    const open = text(page(file({}, "pending")));
    expect(open).toContain("Decisions unlock once every check is answered.");
    expect(open).not.toContain("Approve account");
    expect(open).not.toContain("Request changes");
    const ready = text(page(file()));
    expect(ready).toContain("Approve account");
    expect(ready).toContain("Request changes");
    const flagged = text(page(file({}, "flag")));
    expect(flagged).toContain("1 flagged check.");
    expect(flagged).not.toContain("Approve account");
    expect(flagged).toContain("Request changes");
  });

  it("offers Reopen review on an approved file, and no suspend, close or reject anywhere", () => {
    const out = text(page(file({ approved: true, approved_at: "2026-12-02T22:30:00.000Z", badge: "verified" })));
    expect(out).toContain("Verified on 3 Dec 2026");
    expect(out).toContain("Reopen review");
    expect(out).toContain("Review KDA 001A");
    expect(out).not.toContain("Approve account");
    for (const m of [file(), file({ approved: true }), file({}, "flag")]) expect(text(page(m))).not.toMatch(/suspend|close account|reject (account|merchant)|%/i);
  });

  it("scopes links by role and queue", () => {
    const m = file({ approved: true, badge: "verified" });
    const owner = page(m);
    expect(tags(owner, 'href="/communications?merchant=mer_1')).toHaveLength(1);
    expect(tags(owner, 'href="/drivers/drv_1"')).toHaveLength(1);
    const all = page(m, { me: REVIEWER_ALL });
    expect(all).not.toContain("/communications");
    expect(tags(all, 'href="/vehicles/veh_1"')).toHaveLength(1);
    const only = page(m, { me: REVIEWER, from: "veh_1" });
    expect(only).not.toMatch(/href="\/(vehicles|drivers|communications)/);
    expect(text(only)).not.toContain("Review KDA 001A");
    expect(text(only)).not.toContain("Back to KDA 001A");
    expect(text(only)).toContain("Peter Mwangi");
  });

  it("keeps the way back to the vehicle it came from", () => {
    const waiting = page(file({}, "pending"), { from: "veh_1" });
    expect(tags(waiting, 'class="ops-review__back"')[0]).toContain('href="/vehicles/veh_1"');
    expect(text(waiting)).toContain("KDA 001A is waiting on this account.");
    expect(text(page(file({ approved: true }), { from: "veh_1" }))).toContain("Wanjiku Motors is verified.");
    expect(tags(page(file()), 'class="ops-review__back"')[0]).toContain('href="/merchants"');
  });

  it("quotes the note while changes are out", () => {
    const out = text(page(file({ badge: "changes_requested", review_state: "changes_requested", review_note: "Send a clear ID", changes_requested_at: "2026-12-04T08:00:00.000Z" })));
    expect(out).toContain("Changes sent on 4 Dec 2026, waiting on Wanjiku Motors.");
    expect(out).toContain("Send a clear ID");
  });

  it("has its own loading, 403, 404 and error states", () => {
    expect(tags(page(null), 'aria-busy="true"')).toHaveLength(1);
    expect(text(page(null, { error: new ApiClientError(403, "insufficient_scope", "no") }))).toContain("Your account can't open this");
    expect(text(page(null, { error: new ApiClientError(404, "merchant_not_found", "no") }))).toContain("That isn't on file");
    const failed = page(null, { error: new TypeError("x") });
    expect(text(failed)).toContain("Couldn't load that merchant");
    expect(failed.match(/<h1\b/g)).toHaveLength(1);
  });

  it("offline: the file stays readable, and every decision and answer is off", () => {
    const off = (markup: string) => tags(markup, "<button").filter((t) => !t.includes("disabled") && !t.includes("ops-strip") && !t.includes("ops-section__toggle"));
    const m = file({}, "flag");
    expect(off(page(m)).length).toBeGreaterThan(1);
    online(false);
    const out = page(m);
    expect(text(out)).toContain("You're offline. Decisions are off until you're back.");
    // Open scan alone stays on.
    expect(off(out)).toHaveLength(1);
    expect(text(page(null))).toContain("offline");
    expect(tags(page(null), 'aria-busy="true"')).toHaveLength(0);
  });

  it("writes plain ASCII, and the v1 maps are gone", () => {
    for (const src of [pageSrc, viewSrc, partsSrc]) expect(src).not.toMatch(BANNED);
    expect(page(file())).not.toMatch(BANNED);
    for (const name of ["statusTone", "MERCHANT_BADGE", "DOC_DOT", "TONE_DOT", "CHECK_GLYPH", "READY_TONE"]) expect(name in status).toBe(false);
  });
});
