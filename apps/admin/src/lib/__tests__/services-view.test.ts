import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { formatKes } from "@cral/ui/v2";
import adminServiceSchemas from "../../../../api/src/modules/admin-service-requests/schemas.ts?raw";
import adminServiceRoutes from "../../../../api/src/modules/admin-service-requests/routes.ts?raw";
import adminServiceSrc from "../../../../api/src/modules/admin-service-requests/service.ts?raw";
import queuePage from "../../pages/services/Queue.tsx?raw";
import casePage from "../../pages/services/Case.tsx?raw";
import servicesApiSrc from "../services-api.ts?raw";
import ordersViewSrc from "../orders-view.ts?raw";
import modalsSrc from "../../components/console/review/modals.tsx?raw";
import { ApiClientError } from "../api.js";
import { serviceRequestsPath, type ServiceRequestCase, type ServiceRequestQueueRow, type ServiceRequestStatus } from "../services-api.js";
import {
  QUOTE_AMOUNT_WORDS,
  QUOTE_DISTANCE_WORDS,
  QUOTE_NUMBERS_WORDS,
  SERVICE_COMPLETE_POINTS,
  SERVICE_FILTERS,
  SERVICE_NOUN,
  SERVICE_QUOTE_FOOT,
  SERVICE_STATUS_VIEW,
  SERVICE_STATUS_WORDS,
  serviceActions,
  serviceHasQuote,
  serviceItem,
  serviceListParams,
  serviceQuoteBody,
  serviceQuoteFigure,
  serviceQuoteLabel,
  serviceQuoteRows,
  serviceQuoteSheetPoints,
  serviceReasonWords,
  serviceRequestRows,
  serviceTitle,
} from "../orders-view.js";
import { emptyView } from "../queue-view.js";
import { opsMenu } from "../../components/console/ops-menu.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { CaseLoadState } from "../../components/console/review/CaseParts.js";
import { FactSection } from "../../components/console/review/OrderParts.js";

/**
 * Phase 7 O3a2: Ops Services (towing) list and case on v2. Pins the
 * filters and status words against the API's enum, the list call exactly
 * as v1 plus the cursor ("Open" sends no status), v1's quote check and
 * body for odd amounts, the confirm sheet's figure (the cents sent; a
 * blank amount is "Subject to discussion"), the actions per status, the
 * quote labelled by status with no paid words, the same calls and keys,
 * no Idempotency-Key, role scoping unchanged, and the renders.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u2192\u203a\u2190\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const STATUSES: ServiceRequestStatus[] = ["requested", "quoted", "accepted", "declined", "completed", "cancelled"];

const row = (over: Partial<ServiceRequestQueueRow> = {}): ServiceRequestQueueRow => ({
  id: "svc_1",
  reason: "mechanical_breakdown",
  status: "requested",
  pickup_location: "Yaya Centre",
  destination_location: null,
  requester_name: "Wanjiru Kamau",
  requester_email: "wanjiru@example.com",
  distance_km: null,
  quoted_amount: null,
  created_at: "2026-12-04T21:30:00.000Z",
  ...over,
});

const kase = (over: Partial<ServiceRequestCase> = {}): ServiceRequestCase => ({
  ...row(),
  contact_phone: "+254712345678",
  description: null,
  quote_note: null,
  quoted_at: null,
  decline_reason: null,
  cancel_reason: null,
  ...over,
});

const quoted = (over: Partial<ServiceRequestCase> = {}) =>
  kase({
    status: "quoted",
    distance_km: 40,
    quoted_amount: { amount: 499_950, currency: "KES" },
    quote_note: "Flatbed, two hours",
    quoted_at: "2026-12-05T08:00:00.000Z",
    ...over,
  });

const labels = (rows: Array<{ label: string }>) => rows.map((r) => r.label);
const valueOf = (rows: Array<{ label: string; value: string }>, label: string) => rows.find((r) => r.label === label)?.value;

describe("service filters and status words", () => {
  const apiEnum = (/status:\s*z\s*\.enum\(\[([^\]]+)\]\)/.exec(adminServiceSchemas)?.[1] ?? "").match(/"([a-z_]+)"/g)?.map((s) => s.slice(1, -1));

  it("the API takes every status plus all, and no open", () => {
    expect(apiEnum).toEqual([...STATUSES, "all"]);
    expect(apiEnum).not.toContain("open");
  });

  it("keep v1's filters, keys and labels", () => {
    expect(SERVICE_FILTERS).toEqual([
      { key: "open", label: "Open" },
      { key: "requested", label: "Needs a quote" },
      { key: "quoted", label: "Quoted" },
      { key: "accepted", label: "Accepted" },
      { key: "all", label: "All" },
    ]);
    for (const f of SERVICE_FILTERS) if (f.key !== "open") expect(apiEnum).toContain(f.key);
  });

  it("name every status in sentence case, never the paid boosted tone", () => {
    expect(Object.keys(SERVICE_STATUS_VIEW).sort()).toEqual([...STATUSES].sort());
    expect(Object.keys(SERVICE_STATUS_WORDS).sort()).toEqual([...STATUSES].sort());
    for (const s of STATUSES) {
      const v = SERVICE_STATUS_VIEW[s];
      expect(v.label.charAt(0)).toBe(v.label.charAt(0).toUpperCase());
      expect(v.label.slice(1)).toBe(v.label.slice(1).toLowerCase());
      expect(v.tone).not.toBe("boosted");
    }
    expect(SERVICE_STATUS_WORDS.accepted).toBe("Accepted - dispatch this");
    expect(SERVICE_STATUS_WORDS.cancelled).toBe("Cancelled by the renter");
  });

  it("keep v1's reason words, and the code for one v1 didn't know", () => {
    expect(serviceReasonWords("mechanical_breakdown")).toBe("Mechanical breakdown");
    expect(serviceReasonWords("accident")).toBe("Accident");
    expect(serviceReasonWords("flood")).toBe("flood");
  });
});

describe("the list call", () => {
  it("Open sends no status param, with or without a cursor", () => {
    expect(serviceRequestsPath(serviceListParams("open"))).toBe("/admin/service-requests");
    expect(serviceRequestsPath(serviceListParams("open", "cur_9"))).toBe("/admin/service-requests?cursor=cur_9");
  });

  it("every other filter sends its key as v1, All as status=all", () => {
    expect(serviceRequestsPath(serviceListParams("all"))).toBe("/admin/service-requests?status=all");
    expect(serviceRequestsPath(serviceListParams("requested"))).toBe("/admin/service-requests?status=requested");
    expect(serviceRequestsPath(serviceListParams("accepted", "cur_9"))).toBe("/admin/service-requests?status=accepted&cursor=cur_9");
    expect(serviceRequestsPath()).toBe("/admin/service-requests");
  });

  it("keeps v1's key prefix and call, plus the cursor", () => {
    expect(flat(queuePage)).toContain('useQueuePages(["admin","service-requests","list",filter],(cursor)=>fetchServiceRequests(serviceListParams(filter,cursor)))');
    expect(flat(queuePage)).toContain('useState<ServiceFilter>("open")');
    expect(flat(servicesApiSrc)).toContain('if(params.status&&params.status!=="open")q.set("status",params.status);');
    expect(flat(servicesApiSrc)).toContain("apiGet<ServiceRequestsResponse>(serviceRequestsPath(params))");
  });

  it("the list key ends in pages under the prefix the case re-reads", () => {
    expect(flat(casePage)).toContain('invalidateQueries({queryKey:["admin","service-requests","list"]})');
  });

  it("empty words: Open is clear, All has none yet, others name the filter", () => {
    const noun = SERVICE_NOUN;
    expect(emptyView({ filter: "open", waitingFilter: "open", filterLabel: "Open", noun, waitingBody: "No towing requests need a quote, a follow-up or dispatch." })).toEqual({
      kind: "clear",
      title: "Nothing waiting",
      body: "No towing requests need a quote, a follow-up or dispatch.",
    });
    expect(emptyView({ filter: "all", waitingFilter: "open", filterLabel: "All", noun }).body).toBe("No towing requests yet.");
    expect(emptyView({ filter: "quoted", waitingFilter: "open", filterLabel: "Quoted", noun }).body).toBe("No towing requests under Quoted.");
  });
});

describe("service rows", () => {
  it("name what, where, who, the Nairobi filing day and the status in the link", () => {
    const item = serviceItem(row());
    expect(item.to).toBe("/services/svc_1");
    expect(item.title).toBe("Mechanical breakdown at Yaya Centre");
    expect(item.name).toBe("Mechanical breakdown at Yaya Centre, Wanjiru Kamau, Filed 5 Dec 2026, Needs a quote");
  });

  it("fall back to the email when no name, as v1", () => {
    expect(serviceItem(row({ requester_name: null })).sub).toBe("wanjiru@example.com");
  });

  it("carry no money, percentage or deposit", () => {
    const name = serviceItem(row({ status: "quoted", quoted_amount: { amount: 500_000, currency: "KES" } })).name;
    expect(name).not.toMatch(/KES|%|deposit/i);
  });
});

describe("actions per status (v1's canQuote, canDecline, canComplete)", () => {
  it("match v1 for every status", () => {
    expect(STATUSES.map((s) => [s, serviceActions(s)])).toEqual([
      ["requested", { quote: true, decline: true, complete: false }],
      ["quoted", { quote: true, decline: true, complete: false }],
      ["accepted", { quote: false, decline: true, complete: true }],
      ["declined", { quote: false, decline: false, complete: false }],
      ["completed", { quote: false, decline: false, complete: false }],
      ["cancelled", { quote: false, decline: false, complete: false }],
    ]);
  });

  it("match the API's own state checks", () => {
    const f = flat(adminServiceSrc);
    expect(f).toContain('if(!["requested","quoted"].includes(row.status))');
    expect(f).toContain('if(["completed","cancelled","declined"].includes(row.status))');
    expect(f).toContain('if(row.status!=="accepted")');
  });
});

describe("the quote check and body (v1's, byte for byte)", () => {
  const body = (amount: string, distanceKm = "", note = "") => serviceQuoteBody({ distanceKm, amount, note });

  it("sends the cents v1 sent for odd amounts", () => {
    expect(body("5000")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 500_000, note: null } });
    expect(body("4999.5")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 499_950, note: null } });
    expect(body("1e5")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 10_000_000, note: null } });
    expect(body(" 5000 ")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 500_000, note: null } });
    expect(body("0x10")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 1600, note: null } });
    expect(body("0")).toEqual({ ok: true, body: { distance_km: null, amount_cents: 0, note: null } });
  });

  it("a blank amount is subject to discussion (null), never zero", () => {
    expect(body("")).toEqual({ ok: true, body: { distance_km: null, amount_cents: null, note: null } });
    expect(body("   ")).toEqual({ ok: true, body: { distance_km: null, amount_cents: null, note: null } });
  });

  it("refuses a word in either field with v1's message", () => {
    expect(body("abc")).toEqual({ ok: false, words: QUOTE_NUMBERS_WORDS });
    expect(body("5000", "forty")).toEqual({ ok: false, words: "Distance and amount must be numbers." });
    expect(body("1e400")).toEqual({ ok: false, words: QUOTE_NUMBERS_WORDS });
  });

  it("refuses what the API's schema would refuse, before the sheet opens", () => {
    expect(adminServiceSchemas).toMatch(/distance_km: z\.number\(\)\.nonnegative\(\)\.max\(9999\)/);
    expect(adminServiceSchemas).toMatch(/amount_cents: z\.number\(\)\.int\(\)\.nonnegative\(\)/);
    expect(body("-5")).toEqual({ ok: false, words: QUOTE_AMOUNT_WORDS });
    expect(body("-0.01")).toEqual({ ok: false, words: "The amount can't be below zero." });
    expect(body("5000", "-1")).toEqual({ ok: false, words: QUOTE_DISTANCE_WORDS });
    expect(body("5000", "10000")).toEqual({ ok: false, words: "The distance must be between 0 and 9999 km." });
    expect(body("5000", "1e5")).toEqual({ ok: false, words: QUOTE_DISTANCE_WORDS });
    expect(body("5000", "9999")).toEqual({ ok: true, body: { distance_km: 9999, amount_cents: 500_000, note: null } });
    expect(body("5000", "0")).toEqual({ ok: true, body: { distance_km: 0, amount_cents: 500_000, note: null } });
    expect(body("", "-1")).toEqual({ ok: false, words: QUOTE_DISTANCE_WORDS });
  });

  it("sends the distance as a number and the note trimmed, or null", () => {
    expect(body("5000", "40", "  Flatbed  ")).toEqual({ ok: true, body: { distance_km: 40, amount_cents: 500_000, note: "Flatbed" } });
    expect(body("5000", "12.5", "   ")).toEqual({ ok: true, body: { distance_km: 12.5, amount_cents: 500_000, note: null } });
  });

  it("keeps v1's expressions in the source, and the page sends the checked body", () => {
    const f = flat(ordersViewSrc);
    expect(f).toContain("distance_km:distanceKm.trim()?Number(distanceKm):null");
    expect(f).toContain("amount_cents:amount.trim()?Math.round(Number(amount)*100):null");
    expect(f).toContain("note:note.trim()||null");
    expect(f).toContain("if((distanceKm.trim()&&!Number.isFinite(Number(distanceKm)))||(amount.trim()&&!Number.isFinite(Number(amount))))");
    expect(flat(casePage)).toContain("mutationFn:(body:ServiceQuoteBody)=>quoteServiceRequest(id!,body)");
    expect(flat(casePage)).toContain("onConfirm={()=>quoteMut.mutate(quoteBody)}");
  });
});

describe("the quote confirm sheet", () => {
  const points = (amount: string, distanceKm = "", note = "") => {
    const out = serviceQuoteBody({ distanceKm, amount, note });
    if (!out.ok) throw new Error(out.words);
    return serviceQuoteSheetPoints(out.body);
  };

  it("echoes the cents sent, not the typed text", () => {
    expect(points("5000")[0]).toBe("Price: KES 5,000");
    expect(points("4999.5")[0]).toBe("Price: KES 4,999.50");
    expect(points("1e5")[0]).toBe("Price: KES 100,000");
    expect(points("0x10")[0]).toBe("Price: KES 16");
    expect(points("0")[0]).toBe("Price: KES 0");
  });

  it("a blank amount reads Subject to discussion, never KES 0 or an empty figure", () => {
    const p = points("");
    expect(p[0]).toBe("Price: Subject to discussion. You agree it with the renter on the call.");
    expect(p.join(" ")).not.toMatch(/KES|Price:\s*$/);
    expect(serviceQuoteFigure(null)).toBe("Subject to discussion");
  });

  it("names the distance and the note only when given, and who is emailed what", () => {
    expect(points("5000", "40", "Flatbed")).toEqual([
      "Price: KES 5,000",
      "Distance: 40 km",
      'Your note, as written: "Flatbed"',
      "The renter is emailed the price and your note.",
      "Nothing is dispatched until the renter accepts.",
    ]);
    expect(points("5000")).toEqual(["Price: KES 5,000", "The renter is emailed the price.", "Nothing is dispatched until the renter accepts."]);
  });

  it("a blank amount says the renter is told the price is subject to discussion", () => {
    expect(points("")).toEqual([
      "Price: Subject to discussion. You agree it with the renter on the call.",
      "The renter is emailed that the price is subject to discussion.",
      "Nothing is dispatched until the renter accepts.",
    ]);
    expect(points("", "", "Call me")).toContain("The renter is emailed that the price is subject to discussion, and your note.");
    expect(points("").join(" ")).not.toContain("emailed the price");
  });

  it("the API emails the price and the note, never the distance", () => {
    expect(adminServiceSrc).toContain('subject: "Your towing request has been quoted"');
    expect(adminServiceSrc).toMatch(/input\.note \? emailParagraph\(escapeHtml\(input\.note\)\)/);
    expect(adminServiceSrc).not.toMatch(/emailParagraph\([^)]*distance/);
  });
});

describe("the confirm sheets on the page", () => {
  const f = flat(casePage);

  it("the quote opens a sheet after v1's check; the check's words go to the one alert", () => {
    expect(f).toContain("constout=serviceQuoteBody({distanceKm,amount,note});if(!out.ok){setActionError(out.words);return;}");
    expect(f).toContain('setQuoteBody(out.body);setModal("quote");');
    expect(f).toContain('modal==="quote"&&quoteBody&&acts.quote&&(<ApproveModal');
  });

  it("decline is a note sheet: required, capped at the API's 1000, kept on failure", () => {
    expect(f).toContain('modal==="decline"&&acts.decline&&(<NoteModal');
    expect(f).toContain("maxLength={1000}");
    expect(f).toContain("initialNote={declineDraft}onNoteChange={setDeclineDraft}");
    expect(f).toContain("onConfirm={(reason)=>declineMut.mutate(reason)}");
    expect(adminServiceSchemas).toMatch(/reason: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(1000\)/);
    expect(flat(modalsSrc)).toContain("maxLength={maxLength}");
  });

  it("complete asks first and says the renter isn't emailed", () => {
    expect(f).toContain('modal==="complete"&&acts.complete&&(<ApproveModal');
    expect(f).toContain("onConfirm={()=>completeMut.mutate()}");
    expect(SERVICE_COMPLETE_POINTS[0]).toBe("The renter isn't emailed: only the status changes.");
    const complete = /export async function completeRequest[\s\S]*$/.exec(adminServiceSrc)?.[0] ?? "";
    expect(complete).not.toContain("emailAdapter");
  });

  it("every sheet is busy while any action is on its way, and actions lock offline", () => {
    expect(f.match(/busy={pending}/g)).toHaveLength(3);
    expect(f).toContain("constlocked=actionsLocked({online,pending});");
    expect(f).toContain("constpending=quoteMut.isPending||declineMut.isPending||completeMut.isPending;");
  });

  it("a failure closes the sheet, shows one alert and re-reads the case, list and Inbox", () => {
    expect(f).toContain("setModal(null);setActionError(out.words);if(out.reRead){voidqc.invalidateQueries({queryKey:key});reReadAround();}");
    expect(f).toContain("voidqc.invalidateQueries({queryKey:INBOX_QUERY_KEY});");
    expect(f).toContain("<ActionDockalert={actionError}");
  });

  it("the quote sheet's sub names a figure only when one is sent", () => {
    expect(f).toContain('sub={quoteBody.amount_cents!==null?"Checkthefigure:itiswhattherenterissent.":undefined}');
  });

  it("toasts claim no email (the API swallows a failed one)", () => {
    expect(f).toContain('flash("Quotesent.",GREEN)');
    expect(f).toContain('flash("Requestdeclined.",AMBER)');
    expect(f).not.toMatch(/flash\("[^"]*emailed/);
  });

  it("a decision caches the case under the answer's own id", () => {
    expect(f).toContain('qc.setQueryData(["admin","service-requests",updated.id],updated);');
  });

  it("focus goes to the h1 after a decision", () => {
    expect(f).toContain("<h1ref={headingRef}tabIndex={-1}");
    expect(f).toMatch(/constdone=\(updated:ServiceRequestCase\)=>\{[^}]*focusHeading\(\);/);
  });
});

describe("same calls and keys as v1, no Idempotency-Key", () => {
  it("the case's key and calls are v1's", () => {
    const f = flat(casePage);
    expect(f).toContain('constkey=["admin","service-requests",id];');
    expect(f).toContain("queryFn:()=>fetchServiceRequestCase(id!)");
    expect(f).toContain("mutationFn:(reason:string)=>declineServiceRequest(id!,reason)");
    expect(f).toContain("mutationFn:()=>completeServiceRequest(id!)");
  });

  it("the API helpers' paths and bodies are v1's", () => {
    const f = flat(servicesApiSrc);
    expect(f).toContain("apiGet<ServiceRequestCase>(`/admin/service-requests/${id}`)");
    expect(f).toContain("apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/quote`,input)");
    expect(f).toContain("apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/decline`,{reason})");
    expect(f).toContain("apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/complete`,{})");
  });

  it("sends no Idempotency-Key (the route says why; owner item)", () => {
    for (const src of [casePage, servicesApiSrc]) expect(src).not.toMatch(/["']Idempotency-Key["']|idem\(|["'`]adm-|headers/);
    expect(adminServiceRoutes).toMatch(/No Idempotency-Key on any of these three/);
  });
});

describe("the case's facts", () => {
  it("show v1's request fields, Nairobi filing time, and closing reasons when set", () => {
    expect(labels(serviceRequestRows(kase()))).toEqual(["Requester", "Contact number", "Pickup", "Destination", "Filed"]);
    expect(valueOf(serviceRequestRows(kase()), "Requester")).toBe("Wanjiru Kamau, wanjiru@example.com");
    expect(valueOf(serviceRequestRows(kase()), "Destination")).toBe("Not given");
    expect(valueOf(serviceRequestRows(kase()), "Filed")).toBe("5 Dec 2026, 00:30");
    const closed = kase({ requester_name: null, description: "Engine smoke", decline_reason: "No truck near", cancel_reason: "Got help" });
    expect(labels(serviceRequestRows(closed))).toEqual(["Requester", "Contact number", "Pickup", "Destination", "Notes", "Filed", "Decline reason", "Renter's cancel reason"]);
    expect(valueOf(serviceRequestRows(closed), "Requester")).toBe("Not given, wanjiru@example.com");
  });

  it("the quote panel shows only when a quote was sent (not on a request declined before one)", () => {
    expect(serviceHasQuote(kase({ status: "declined", decline_reason: "Out of area" }))).toBe(false);
    expect(serviceQuoteRows(kase({ status: "declined" }))).toEqual([]);
    expect(flat(casePage)).toContain('{serviceHasQuote(c)&&(<divclassName="ops-case-cols__side"><FactSectionid="quote"');
  });

  it("the quote's figure is the API's own, with cents, or Subject to discussion", () => {
    const rows = serviceQuoteRows(quoted());
    expect(rows).toEqual([
      { label: "Quoted price", value: formatKes(499_950) },
      { label: "Distance", value: "40 km" },
      { label: "Note", value: "Flatbed, two hours" },
      { label: "Quoted", value: "5 Dec 2026, 11:00" },
    ]);
    expect(formatKes(499_950)).toBe("KES 4,999.50");
    expect(serviceQuoteRows(quoted({ quoted_amount: null, distance_km: null, quote_note: null }))).toEqual([
      { label: "Quoted price", value: "Subject to discussion" },
      { label: "Quoted", value: "5 Dec 2026, 11:00" },
    ]);
  });

  it("labels the quote by status; the API keeps it on close, and nothing says paid", () => {
    expect(STATUSES.map((s) => [s, serviceQuoteLabel(s)])).toEqual([
      ["requested", "Quoted price"],
      ["quoted", "Quoted price"],
      ["accepted", "Agreed price"],
      ["declined", "Quote on record"],
      ["completed", "Agreed price"],
      ["cancelled", "Quote on record"],
    ]);
    // No figure is never "agreed": accepted and completed say Quoted price: Subject to discussion.
    for (const status of ["accepted", "completed"] as const) {
      expect(serviceQuoteRows(quoted({ status, quoted_amount: null }))[0]).toEqual({ label: "Quoted price", value: "Subject to discussion" });
      expect(serviceQuoteRows(quoted({ status }))[0]).toEqual({ label: "Agreed price", value: formatKes(499_950) });
    }
    for (const status of STATUSES) {
      for (const amount of [{ amount: 500_000, currency: "KES" }, null]) {
        const words = [...serviceRequestRows(quoted({ status, quoted_amount: amount })), ...serviceQuoteRows(quoted({ status, quoted_amount: amount }))]
          .map((r) => `${r.label} ${r.value}`)
          .join(" | ");
        expect(words).not.toMatch(/\bpaid\b|\bkeeps?\b|\bnets\b|%|deposit|commission/i);
      }
    }
    expect(SERVICE_QUOTE_FOOT).not.toMatch(/\bpaid\b/i);
    // The API never rewrites the quote on decline or complete.
    const decline = /export async function declineRequest[\s\S]*?export async function completeRequest/.exec(adminServiceSrc)?.[0] ?? "";
    expect(decline).not.toContain("quoted_amount");
  });

  it("sums nothing and never reads a rate or a deposit", () => {
    for (const src of [casePage, queuePage]) expect(src).not.toMatch(/\.deposit|deposit_|COMMISSION_RATE|\.reduce\(|\/\s*100\b/);
  });
});

describe("role scoping (unchanged)", () => {
  const links = (role: "admin_finance" | "admin_support" | "admin_reviewer", queues: string[]) =>
    opsMenu({ role, assigned_queues: queues }).groups.flatMap((g) => g.links.map((l) => l.to));

  it("support or reviewer with the services queue sees Services; finance and no queue don't", () => {
    expect(links("admin_support", ["services"])).toContain("/services");
    expect(links("admin_reviewer", ["services"])).toContain("/services");
    expect(links("admin_support", [])).not.toContain("/services");
    expect(links("admin_reviewer", ["bookings"])).not.toContain("/services");
    expect(links("admin_finance", ["services"])).not.toContain("/services");
  });

  it("matches the API's guard", () => {
    expect(adminServiceRoutes).toContain('requireAdmin({ role: ["admin_support", "admin_reviewer"], queue: "services" })');
  });
});

const listProps = (over: Partial<FrameProps> = {}): FrameProps => ({
  online: true,
  loaded: true,
  error: false,
  refreshFailed: false,
  fetching: false,
  hasMore: true,
  loadingMore: false,
  moreFailed: false,
  onRetry: () => {},
  onShowMore: () => {},
  title: "Services",
  lede: "Towing and recovery requests.",
  filters: SERVICE_FILTERS,
  filter: "open",
  onFilter: () => {},
  waitingFilter: "open",
  waitingBody: "No towing requests need a quote, a follow-up or dispatch.",
  noun: SERVICE_NOUN,
  order: "oldest first",
  items: [serviceItem(row()), serviceItem(row({ id: "svc_2", reason: "accident", status: "accepted" }))],
  total: null,
  ...over,
});

/** The opening tag of the button whose text starts with `label`. */
const buttonTag = (markup: string, label: string): string => {
  const at = markup.indexOf(`>${label}<`);
  if (at < 0) return "";
  const start = markup.lastIndexOf("<button", at);
  return start < 0 ? "" : markup.slice(start, markup.indexOf(">", start) + 1);
};

describe("Services list render", () => {
  it("draws one h1, every filter as a labelled chip, one named link per row, Show more", () => {
    const out = html(createElement(QueueList<string>, listProps()));
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Filter services"');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out.match(/aria-pressed="false"/g)).toHaveLength(SERVICE_FILTERS.length - 1);
    expect(out.match(/href="\/services\/svc_1"/g)).toHaveLength(1);
    expect(out.match(/href="\/services\/svc_2"/g)).toHaveLength(1);
    expect(text(out)).toContain("Showing the first 2 towing requests, oldest first. More to load.");
    expect(text(out)).toContain("Accident at Yaya Centre");
    const more = buttonTag(out, "Show more");
    expect(more).toMatch(/^<button /);
    expect(more).not.toMatch(/\sdisabled=""/);
    expect(out).not.toMatch(BANNED);
  });

  it("turns Show more off offline, with one line", () => {
    const out = html(createElement(QueueList<string>, listProps({ online: false })));
    expect(buttonTag(out, "Show more")).toMatch(/^<button [^>]*\sdisabled=""/);
    expect(text(out)).toContain("You're offline. Show more is off until you're back.");
  });

  it("says Nothing waiting on an empty Open, and No towing requests yet on an empty All", () => {
    const open = text(html(createElement(QueueList<string>, listProps({ items: [], hasMore: false }))));
    expect(open).toContain("Nothing waiting");
    expect(open).toContain("No towing requests need a quote, a follow-up or dispatch.");
    const all = text(html(createElement(QueueList<string>, listProps({ filter: "all", items: [], hasMore: false }))));
    expect(all).toContain("No towing requests yet.");
  });

  it("shows the error and offline states before anything loaded", () => {
    expect(html(createElement(QueueList<string>, listProps({ loaded: false, error: true, items: [] })))).toMatch(/Try again/);
    expect(text(html(createElement(QueueList<string>, listProps({ loaded: false, online: false, items: [] }))))).toMatch(/offline/i);
  });
});

describe("Service case render", () => {
  it("a 404 says it isn't on file, with a way back and one h1", () => {
    const out = html(
      createElement(CaseLoadState, {
        heading: "Service request",
        backTo: "/services",
        backLabel: "Back to services",
        missingTitle: "That isn't on file",
        missing: "No towing request has this link. It may have been mistyped.",
        error: new ApiClientError(404, "service_request_not_found", "That service request doesn't exist."),
        isError: true,
        online: true,
        onRetry: () => {},
      }),
    );
    expect(text(out)).toContain("That isn't on file");
    expect(out.match(/href="\/services"/g)?.length).toBeGreaterThanOrEqual(1);
    expect(out.match(/<h1\b/g)).toHaveLength(1);
  });

  it("the quote section is an h2 over a dl with the foot, no paid words", () => {
    const c = quoted({ status: "cancelled", cancel_reason: "Got help" });
    const out = html(createElement(FactSection, { id: "quote", title: "Quote", rows: serviceQuoteRows(c), foot: SERVICE_QUOTE_FOOT }));
    expect(out).toMatch(/<h2 id="quote-h"[^>]*>Quote<\/h2>/);
    expect(out.match(/<dt>/g)).toHaveLength(4);
    expect(text(out)).toContain("Quote on record");
    expect(text(out)).toContain("KES 4,999.50");
    expect(text(out)).toContain("Towing has no payment rail: no money moves through CRAL for it.");
    expect(text(out)).not.toMatch(/\bpaid\b/i);
    expect(out).not.toMatch(BANNED);
  });

  it("the case's title and fields are labelled; the quote form's inputs have labels", () => {
    expect(serviceTitle(kase({ reason: "accident" }))).toBe("Accident at Yaya Centre");
    const f = flat(casePage);
    expect(f).toContain('<Fieldlabel="Distance(km)"');
    expect(f).toContain('<Fieldlabel="Amount(KES)"');
    expect(f).toContain("<labelclassName=\"ops-label\"htmlFor={noteId}>");
    expect(f).toContain('<CaseBackto="/services"label="Backtoservices"/>');
  });
});

describe("copy", () => {
  it("has no banned characters or control bytes in the O3a2 files", () => {
    for (const src of [ordersViewSrc, queuePage, casePage, servicesApiSrc]) {
      expect(src).not.toMatch(BANNED);
    }
  });
});
