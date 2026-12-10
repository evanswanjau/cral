import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { formatKes } from "@cral/ui/v2";
import saleFeesService from "../../../../api/src/modules/sale-fees/service.ts?raw";
import saleRecordsService from "../../../../api/src/modules/sale-records/service.ts?raw";
import disputesPage from "../../pages/sales/Disputes.tsx?raw";
import moneyPage from "../../pages/sales/Money.tsx?raw";
import salesQueuePage from "../../pages/sales/Queue.tsx?raw";
import salesItemsSrc from "../../components/console/review/SalesItems.tsx?raw";
import salesApiSrc from "../sales-api.ts?raw";
import saleFeesApiSrc from "../sale-fees-api.ts?raw";
import reviewCasesSrc from "../review-cases.ts?raw";
import type { AdminSaleRecord } from "../sales-api.js";
import type { AdminInvoice, InvoiceStatus, MoneyCount } from "../sale-fees-api.js";
import { InvoiceItem, SaleRecordItem } from "../../components/console/review/SalesItems.js";
import {
  INVOICE_STATUS_VIEW,
  MONEY_TILES,
  invoiceCanWaive,
  invoiceKindWords,
  invoiceListTotal,
  invoicePayable,
  invoiceTitle,
  invoiceWhenWords,
  moneyTileFigures,
  SALE_RECORD_MONEY_WORDS,
  nairobiDate,
  nairobiDateTime,
  nairobiDay,
  rowActionsOff,
  saleRecordAnswers,
  saleRecordArgs,
  saleRecordCanDecide,
  saleRecordCountsLine,
  saleRecordDecidedWords,
  saleRecordLine,
  saleRecordNoteOk,
  saleRecordListTotal,
  saleRecordPeople,
  saleRecordReaders,
  waiveReasonOk,
} from "../review-cases.js";

/**
 * Phase 7 O2d2: car sales Disputes and Money on v2. Each rule is v1's,
 * moved into `review-cases.ts`; these pin it, the calls the pages send
 * (the sale-record decision exactly as v1), money only from the API's own
 * figures, Waive for the owner only, and the props-only sale and invoice
 * items.
 */

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u2192\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const tagsWith = (markup: string, attrs: Record<string, string>) =>
  (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((tag) =>
    Object.entries(attrs).every(([k, v]) => tag.includes(`${k}="${v}"`)),
  );
const button = (markup: string, words: string) =>
  (markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).filter((b) => text(b) === words);
const isDisabled = (tag: string) => /^<button [^>]*\sdisabled=""/.test(tag);
/** The source with no whitespace and no trailing commas, so wrapping doesn't matter. */
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const calls = (src: string, name: string) => flat(src).includes(`${name}(`);
/** The API's `decideSaleRecord`, from its signature to the next export. */
const decideSource = () => {
  const from = saleRecordsService.indexOf("export async function decideSaleRecord(");
  const to = saleRecordsService.indexOf("export ", from + 1);
  return saleRecordsService.slice(from, to === -1 ? undefined : to);
};

const record = (over: Partial<AdminSaleRecord> = {}): AdminSaleRecord => ({
  id: "sar_1",
  status: "disputed",
  source: "buyer_answered",
  disputed_by: "seller",
  listing: { id: "sal_1", ref: "S-1001", title: "2019 Toyota Fielder", status: "held", county: "Nairobi" },
  asking_price: { amount: 85_000_000, currency: "KES" },
  seller: { name: "Wanjiru Motors", phone: "+254700000001" },
  buyer: { name: "Otieno", phone: "+254700000002" },
  viewing: { id: "svw_1", scheduled_at: null, buyer_answer: "bought", seller_answer: "available" },
  created_at: "2026-12-05T08:00:00Z",
  disputed_at: "2026-12-05T09:00:00Z",
  decided_at: null,
  decision_note: null,
  ...over,
});

const invoice = (over: Partial<AdminInvoice> = {}): AdminInvoice => ({
  id: "inv_1",
  kind: "sale_fee",
  boost_days: null,
  status: "open",
  amount: { amount: 2_500_000, currency: "KES" },
  description: "Sale fee, KES 500,001 to KES 1,000,000",
  ref: "S-1001",
  sale_listing_id: "sal_1",
  due_at: "2026-12-12T08:00:00Z",
  paid_at: null,
  waived_at: null,
  waive_reason: null,
  created_at: "2026-12-05T08:00:00Z",
  merchant: { id: "mer_1", name: "Wanjiru Motors" },
  ...over,
});

describe("sales and disputes rules", () => {
  it("decides only a disputed sale (v1, the API's 409)", () => {
    expect(saleRecordCanDecide("disputed")).toBe(true);
    expect(saleRecordCanDecide("recorded")).toBe(false);
    expect(saleRecordCanDecide("dismissed")).toBe(false);
  });

  it("needs a note of 2 characters, the API's own minimum, and sends it trimmed", () => {
    expect(/note: z\.string\(\)\.trim\(\)\.min\(2\b/.test(saleRecordsService)).toBe(true);
    expect(saleRecordNoteOk(" a ")).toBe(false);
    expect(saleRecordNoteOk("ok")).toBe(true);
    expect(saleRecordArgs("record", "  Both confirmed  ")).toEqual({ action: "record", note: "Both confirmed" });
  });

  it("words a sale as v1 did, the price from the API's amount", () => {
    expect(saleRecordLine(record())).toBe(`S-1001, ${formatKes(85_000_000)} asking, buyer said they bought it 5 Dec`);
    expect(saleRecordPeople(record())).toBe("Seller Wanjiru Motors (+254700000001), Buyer Otieno (+254700000002)");
    expect(saleRecordPeople(record({ seller: { name: "Wanjiru Motors", phone: null }, buyer: null }))).toBe(
      "Seller Wanjiru Motors, Buyer: someone else",
    );
    expect(saleRecordAnswers(record().viewing)).toBe("Buyer: bought it. Seller: still available.");
    expect(saleRecordAnswers({ id: "svw_1", scheduled_at: null, buyer_answer: null, seller_answer: null })).toBeNull();
    expect(saleRecordAnswers(null)).toBeNull();
    expect(saleRecordCountsLine({ disputed: 2, recorded: 14 })).toBe("2 disputed, 14 recorded");
  });

  it("names who reads the note as the API tells them: the buyer only through the record's viewing", () => {
    expect(saleRecordReaders(record().viewing)).toBe("The seller and the buyer from the viewing read your note");
    expect(saleRecordReaders(null)).toBe("The seller reads your note");
    const decide = decideSource();
    expect(flat(decide)).toContain("if(rec.sale_viewing_id){");
    expect(flat(decide)).toContain("awaittellBuyer(");
    expect(disputesPage).not.toMatch(/both sides/i);
    expect(salesItemsSrc).not.toMatch(/both sides/i);
  });

  it("says what each decision does to money, as the API does it", () => {
    expect(SALE_RECORD_MONEY_WORDS.record).toBe("Recording raises the seller's sale fee when the fee bands are agreed.");
    expect(SALE_RECORD_MONEY_WORDS.dismiss).toBe("Dismissing voids an unpaid sale fee.");
    const decide = decideSource();
    expect(flat(decide)).toContain("awaitraiseSaleFee(trx,rec,l);");
    expect(flat(decide)).toContain("awaitvoidSaleFeeInvoice(trx,rec.id,");
    expect(flat(saleFeesService)).toContain("if(!bands.agreed||bands.bands.length===0)returnnull;");
    expect(flat(saleFeesService)).toContain('.where({sale_record_id:recordId,status:"open"}).update({status:"void"');
  });

  it("gives the list the API's own count for Disputed and Recorded only", () => {
    const counts = { disputed: 2, recorded: 14 };
    expect(saleRecordListTotal("disputed", counts)).toBe(2);
    expect(saleRecordListTotal("recorded", counts)).toBe(14);
    expect(saleRecordListTotal("dismissed", counts)).toBeNull();
    expect(saleRecordListTotal("all", counts)).toBeNull();
  });

  it("turns other rows' open buttons off while a form is open, so a typed note survives", () => {
    expect(rowActionsOff({ locked: false, openOn: null, id: "a" })).toBe(false);
    expect(rowActionsOff({ locked: false, openOn: "a", id: "a" })).toBe(false);
    expect(rowActionsOff({ locked: false, openOn: "a", id: "b" })).toBe(true);
    expect(rowActionsOff({ locked: true, openOn: null, id: "a" })).toBe(true);
    for (const src of [disputesPage, moneyPage]) expect(calls(src, "rowActionsOff")).toBe(true);
  });

  it("says how a decided sale ended, with its note", () => {
    expect(saleRecordDecidedWords(record())).toBeNull();
    expect(
      saleRecordDecidedWords(record({ status: "recorded", decided_at: "2026-12-06T08:00:00Z", decision_note: "Both confirmed" })),
    ).toBe("Recorded 6 Dec: Both confirmed");
    expect(saleRecordDecidedWords(record({ status: "dismissed", decision_note: "No sale" }))).toBe("Dismissed: No sale");
  });

  it("shows days in Nairobi", () => {
    expect(nairobiDay("2026-12-05T22:00:00Z")).toBe("6 Dec");
    expect(nairobiDate("2026-12-31T21:30:00Z")).toBe("1 Jan 2027");
    expect(nairobiDateTime("2026-12-11T11:30:00Z")).toBe("11 Dec 2026, 14:30");
  });
});

describe("sales money rules", () => {
  it("names each invoice by the API's kind", () => {
    expect(invoiceKindWords(invoice())).toBe("Sale fee");
    expect(invoiceKindWords(invoice({ kind: "listing_fee" }))).toBe("Listing fee");
    expect(invoiceKindWords(invoice({ kind: "boost", boost_days: 7 }))).toBe("Boost, 7 days");
    expect(invoiceTitle(invoice())).toBe(`Sale fee, ${formatKes(2_500_000)}`);
  });

  it("says where an invoice stands; only a sale fee is due, the others lapse", () => {
    expect(invoiceWhenWords(invoice())).toBe("Due 12 Dec 2026, raised 5 Dec 2026");
    expect(invoiceWhenWords(invoice({ status: "overdue" }))).toBe("Due 12 Dec 2026, raised 5 Dec 2026");
    expect(invoiceWhenWords(invoice({ kind: "boost", boost_days: 7 }))).toBe(
      "Lapses if unpaid by 12 Dec 2026, 11:00, raised 5 Dec 2026",
    );
    expect(invoiceWhenWords(invoice({ status: "paid", paid_at: "2026-12-07T08:00:00Z" }))).toBe(
      "Paid 7 Dec 2026, raised 5 Dec 2026",
    );
    expect(
      invoiceWhenWords(invoice({ status: "waived", waived_at: "2026-12-08T08:00:00Z", waive_reason: "Sale fell through" })),
    ).toBe("Waived 8 Dec 2026: Sale fell through, raised 5 Dec 2026");
    // The API's own rule: only a sale fee turns overdue; a boost or listing fee lapses.
    expect(saleFeesService).toContain("Only the sale fee goes overdue; an unpaid boost or listing fee lapses.");
  });

  it("waives only an unpaid invoice, only for the owner, with a 3-character reason (the API's minimum)", () => {
    expect(invoicePayable("open")).toBe(true);
    expect(invoicePayable("overdue")).toBe(true);
    expect(invoicePayable("paid")).toBe(false);
    expect(invoicePayable("waived")).toBe(false);
    expect(invoiceCanWaive("admin_super", "overdue")).toBe(true);
    expect(invoiceCanWaive("admin_super", "paid")).toBe(false);
    for (const role of ["admin_finance", "admin_reviewer", "admin_sales", "admin_support", null, undefined] as const)
      expect(invoiceCanWaive(role, "open")).toBe(false);
    expect(/reason: z\.string\(\)\.trim\(\)\.min\(3\b/.test(saleFeesService)).toBe(true);
    expect(waiveReasonOk(" ab ")).toBe(false);
    expect(waiveReasonOk("abc")).toBe(true);
  });

  it("never uses the paid boosted tone for a status", () => {
    for (const v of Object.values(INVOICE_STATUS_VIEW)) expect(v.tone).not.toBe("boosted");
  });
});

describe("money only from the API's own figures", () => {
  const summary: Record<InvoiceStatus, MoneyCount> = {
    open: { count: 3, total: { amount: 1_234_550, currency: "KES" } },
    overdue: { count: 1, total: { amount: 2_500_000, currency: "KES" } },
    paid: { count: 0, total: { amount: 0, currency: "KES" } },
    waived: { count: 1, total: { amount: 500_000, currency: "KES" } },
  };

  it("each tile is the summary's own count and total, formatted", () => {
    expect(moneyTileFigures(summary.open)).toEqual({ total: formatKes(1_234_550), count: "3 invoices" });
    expect(moneyTileFigures(summary.overdue)).toEqual({ total: formatKes(2_500_000), count: "1 invoice" });
    expect(MONEY_TILES.map((t) => t.key)).toEqual(["overdue", "open", "paid", "waived"]);
  });

  it("the Open tile says what the API counts in it: not-yet-due sale fees and every unpaid listing fee and boost", () => {
    const open = MONEY_TILES.find((t) => t.key === "open")!;
    expect(open.what).toBe("Sale fees not yet due, and unpaid listing fees and boosts");
    // The API's Open filter and total: open, and either not yet due or not a sale fee.
    expect(saleFeesService).toContain("(due_at >= ? or kind <> 'sale_fee')) as open_n");
    expect(MONEY_TILES.find((t) => t.key === "overdue")!.what).toBe("Sale fees past due");
  });

  it("the list's total is the API's count for one status, none for All", () => {
    expect(invoiceListTotal("overdue", summary)).toBe(1);
    expect(invoiceListTotal("all", summary)).toBeNull();
    expect(invoiceListTotal("open", undefined)).toBeNull();
  });

  it("no O2d2 page or item computes money or names a commission or percentage", () => {
    for (const src of [disputesPage, moneyPage, salesItemsSrc]) {
      expect(src).not.toMatch(/commission|percent|COMMISSION_RATE/i);
      expect(src).not.toMatch(/amount\s*\/\s*100/);
      expect(src).not.toMatch(/\.reduce\(/);
    }
  });

  it("the lede's 7 days is the API's due period", () => {
    expect(Number(/export const INVOICE_DUE_DAYS = (\d+);/.exec(saleFeesService)?.[1])).toBe(7);
    expect(flat(moneyPage)).toContain("oweswithin7days");
  });
});

describe("same calls as v1", () => {
  const key = (src: string, parts: string[]) => flat(src).includes(`[${parts.join(",")}]`);

  it("Disputes keeps v1's call, arguments and query keys", () => {
    expect(flat(disputesPage)).toContain("queryFn:()=>fetchSaleRecords(filter)");
    expect(key(disputesPage, ['"admin"', '"sales"', '"records"', "filter"])).toBe(true);
    expect(flat(disputesPage)).toContain("decideSaleRecord(v.id,v.action,v.note)");
    expect(flat(disputesPage)).toContain("invalidateQueries({queryKey:[\"admin\",\"sales\"]})");
  });

  it("the sale-record decision is v1's path and body, now with an Idempotency-Key", () => {
    expect(flat(salesApiSrc)).toContain("apiPost<AdminSaleRecord>(`/admin/sale-records/${id}/decide`,{action,note},idem())");
    const decide = /export const decideSaleRecord = [\s\S]*?;\r?\n/.exec(salesApiSrc)?.[0] ?? "";
    expect(decide).toContain("idem()");
    expect(salesApiSrc).toContain('const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });');
    expect(flat(salesApiSrc)).toContain("`/admin/sale-records?status=${status}&limit=100`");
  });

  it("Money keeps v1's calls, query key, cursor and Idempotency-Key", () => {
    expect(flat(moneyPage)).toContain("queryFn:({pageParam})=>fetchInvoices(filter,pageParam)");
    expect(key(moneyPage, ['"admin"', '"sales"', '"invoices"', "filter"])).toBe(true);
    expect(flat(moneyPage)).toContain("getNextPageParam:(last)=>(last.has_more?(last.next_cursor??undefined):undefined)");
    expect(flat(moneyPage)).toContain("waiveInvoice(v.id,v.reason)");
    expect(flat(moneyPage)).toContain("reason:reason.trim()");
    expect(key(moneyPage, ['"admin"', '"sales"', '"invoices"'])).toBe(true);
    expect(calls(moneyPage, "fetchNextPage")).toBe(true);
    const waive = /export const waiveInvoice = [\s\S]*?;\r?\n/.exec(saleFeesApiSrc)?.[0] ?? "";
    expect(waive).toContain('"Idempotency-Key": `adm-');
  });

  it("Waive is the owner's only, through canWaive", () => {
    expect(flat(moneyPage)).toContain("canWaive(getAdminClaims()?.role)");
  });
});

describe("one alert per page", () => {
  it("Disputes and Money each have one alert region; the items none", () => {
    expect(disputesPage.match(/role="alert"/g) ?? []).toHaveLength(1);
    expect(moneyPage.match(/role="alert"/g) ?? []).toHaveLength(1);
    expect(salesItemsSrc).not.toContain('role="alert"');
  });

  it("Money hands its one alert (a failed waive or next page) to useListFeedback, so it scrolls into view", () => {
    expect(flat(moneyPage)).toContain("useListFeedback(alertWords)");
  });

  it("both move focus to the heading after a decision", () => {
    for (const src of [disputesPage, moneyPage]) {
      expect(flat(src)).toContain("<h1ref={headingRef}tabIndex={-1}");
      expect(calls(src, "focusHeading")).toBe(true);
    }
  });
});

describe("SaleRecordItem", () => {
  type Props = Parameters<typeof SaleRecordItem>[0];
  const item = (over: Partial<Props> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(SaleRecordItem, {
          r: record(),
          acting: null,
          off: false,
          pending: false,
          online: true,
          onOpen: () => {},
          onCancel: () => {},
          onSend: () => {},
          ...over,
        }),
      ),
    );

  it("links the listing, names both sides and labels each action in full", () => {
    const out = item();
    expect(tagsWith(out, { href: "/sales/sal_1" })).toHaveLength(1);
    expect(text(out)).toContain("Sale disputed");
    expect(text(out)).toContain("Seller Wanjiru Motors (+254700000001), Buyer Otieno (+254700000002)");
    expect(tagsWith(out, { "aria-label": "Record the sale of 2019 Toyota Fielder" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "No sale for 2019 Toyota Fielder" })).toHaveLength(1);
  });

  it("turns every action off while locked", () => {
    const all = [...button(item({ off: true }), "Record the sale"), ...button(item({ off: true }), "No sale")];
    expect(all).toHaveLength(2);
    for (const b of all) expect(isDisabled(b)).toBe(true);
    for (const b of [...button(item(), "Record the sale"), ...button(item(), "No sale")]) expect(isDisabled(b)).toBe(false);
  });

  it("needs the note both sides read before sending", () => {
    const out = item({ acting: "record" });
    expect(text(out)).toContain("What you found (required). The seller and the buyer from the viewing read your note.");
    expect(text(out)).toContain("Recording raises the seller's sale fee when the fee bands are agreed.");
    expect(text(item({ acting: "dismiss", r: record({ viewing: null }) }))).toContain(
      "What you found (required). The seller reads your note.",
    );
    expect(tagsWith(out, { for: tagsWith(out, { class: "ops-textarea ops-textarea--short" })[0]!.match(/id="([^"]+)"/)![1]! })).toHaveLength(1);
    expect(isDisabled(button(out, "Record the sale")[0]!)).toBe(true);
    expect(isDisabled(button(item({ acting: "dismiss" }), "Confirm no sale")[0]!)).toBe(true);
  });

  it("a decided sale shows its note and names only, with no actions", () => {
    const out = item({
      r: record({
        status: "recorded",
        listing: { ...record().listing, status: "sold" },
        seller: { name: "Wanjiru Motors", phone: null },
        buyer: { name: "Otieno", phone: null },
        decided_at: "2026-12-06T08:00:00Z",
        decision_note: "Both confirmed",
      }),
    });
    expect(text(out)).toContain("Recorded 6 Dec: Both confirmed");
    expect(out).not.toContain("+2547");
    expect(out.match(/<button\b/g) ?? []).toHaveLength(0);
  });
});

describe("InvoiceItem", () => {
  type Props = Parameters<typeof InvoiceItem>[0];
  const item = (over: Partial<Props> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(InvoiceItem, {
          inv: invoice(),
          owner: true,
          waiving: false,
          off: false,
          pending: false,
          online: true,
          onOpen: () => {},
          onCancel: () => {},
          onSend: () => {},
          ...over,
        }),
      ),
    );

  it("names the kind, the API's amount, the merchant and the listing", () => {
    const out = item();
    expect(text(out)).toContain(`Sale fee, ${formatKes(2_500_000)}`);
    expect(text(out)).toContain("Wanjiru Motors");
    expect(tagsWith(out, { href: "/sales/sal_1" })).toHaveLength(1);
    expect(text(out)).toContain("Open");
    expect(text(item({ inv: invoice({ kind: "listing_fee", sale_listing_id: null }) }))).toContain("Listing fee");
  });

  it("offers Waive only to the owner, only on an unpaid invoice", () => {
    expect(button(item(), "Waive")).toHaveLength(1);
    expect(button(item({ owner: false }), "Waive")).toHaveLength(0);
    expect(button(item({ inv: invoice({ status: "paid", paid_at: "2026-12-07T08:00:00Z" }) }), "Waive")).toHaveLength(0);
    expect(button(item({ inv: invoice({ status: "waived" }) }), "Waive")).toHaveLength(0);
    expect(tagsWith(item(), { "aria-label": `Waive the sale fee S-1001, ${formatKes(2_500_000)}` })).toHaveLength(1);
    const boost = item({ inv: invoice({ kind: "boost", boost_days: 7 }) });
    expect(tagsWith(boost, { "aria-label": `Waive the boost S-1001, ${formatKes(2_500_000)}` })).toHaveLength(1);
  });

  it("turns Waive off while locked", () => {
    expect(isDisabled(button(item({ off: true }), "Waive")[0]!)).toBe(true);
    expect(isDisabled(button(item(), "Waive")[0]!)).toBe(false);
  });

  it("needs the reason the merchant reads, and names the API's amount on the button", () => {
    const out = item({ waiving: true });
    expect(text(out)).toContain("Why it's waived. The merchant reads this (required)");
    const send = button(out, `Waive ${formatKes(2_500_000)}`);
    expect(send).toHaveLength(1);
    expect(isDisabled(send[0]!)).toBe(true);
  });
});

describe("copy and exports", () => {
  it("uses no long dash, ellipsis, middle dot, arrow, minus sign or control byte in the O2d2 files", () => {
    for (const src of [disputesPage, moneyPage, salesItemsSrc, reviewCasesSrc, salesQueuePage]) {
      expect(src).not.toMatch(BANNED);
    }
  });
});
