import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { QuoteForm } from "../../components/garage/QuoteForm.js";
import { QuoteSlip } from "../../components/garage/QuoteSlip.js";
import { RequestMast, RequestOutcome, SentQuote } from "../../components/garage/RequestParts.js";
import { RequestRows } from "../../components/garage/RequestRows.js";
import { ApiClientError } from "../api.js";
import type { GarageRequest, GarageRequestPage, MyQuote } from "../garage-api.js";
import {
  apiField,
  badLines,
  blankLine,
  declineWords,
  draftFrom,
  keepWords,
  kindWords,
  nairobiDay,
  nairobiTime,
  pageCounts,
  previewLines,
  quoteBody,
  quoteFacts,
  quoteValidity,
  refusalWords,
  requestActions,
  requestStatus,
  rowMoney,
  showsKeep,
  showsTakeHome,
  type QuoteDraft,
} from "../garage-view.js";

/**
 * Phase 7 M6b, the merchant's quote requests on v2: the API's statuses in
 * order, take-home only on a quote that is out or accepted, the slip's
 * total from the API, the form's checks in the API's words with the same
 * payload, a parts request never read as a garage's job, and no "%",
 * deposit or commission in the copy.
 */

const kes = (amount: number) => ({ amount, currency: "KES" as const });

const quote = (over: Partial<MyQuote> = {}): MyQuote => ({
  id: "quo_01",
  status: "sent",
  order_id: null,
  lines: [
    { kind: "part", description: "Brake pads", amount: kes(450000) },
    { kind: "labour", description: "Fitting", amount: kes(150000) },
  ],
  total: kes(600000),
  take_home: kes(540000),
  days_needed: 2,
  part_condition: null,
  fulfilment: null,
  note: null,
  sent_at: "2026-12-09T08:00:00Z",
  valid_until: "2026-12-11T08:00:00Z",
  expired: false,
  ...over,
});

const request = (over: Partial<GarageRequest> = {}): GarageRequest => ({
  id: "qr_01",
  kind: "service",
  outlet: { id: "out_01", name: "Mwangi Motors" },
  car: { make: "Toyota", model: "Axio", year: 2015, plate: "KDA 123A", chassis_number: null },
  service_type: "mechanical",
  part_name: null,
  delivery_address: null,
  description: "Squeal when braking.",
  county: "Nairobi",
  customer_first_name: "Amina",
  status: "open",
  declined: false,
  my_quote: null,
  created_at: "2026-12-09T06:30:00Z",
  ...over,
});

const partRequest = (over: Partial<GarageRequest> = {}): GarageRequest =>
  request({ kind: "part", service_type: null, part_name: "Front brake pads", delivery_address: "Ngong Road, Kilimani", description: "For the front axle.", ...over });

const partQuote = (over: Partial<MyQuote> = {}): MyQuote =>
  quote({
    lines: [
      { kind: "part", description: "Brake pads", amount: kes(400000) },
      { kind: "delivery", description: "Delivery", amount: kes(30000) },
    ],
    total: kes(430000),
    take_home: kes(390000),
    days_needed: 1,
    part_condition: "genuine",
    fulfilment: "delivered",
    ...over,
  });

/** Words only: tags stripped, then the entities renderToStaticMarkup writes decoded (&amp; last). */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** Merchant copy: no "%", no deposit, no commission, no en/em dash or ellipsis. Words only (tags carry class names). */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission/i);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
};
/** A parts request reads as a dealer's order, never a garage's job. */
const expectPartsWords = (html: string) => expect(text(html)).not.toMatch(/garage|\bjobs?\b/i);

const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));
const noop = () => {};

describe("Nairobi times", () => {
  it("formats in Nairobi, whatever the machine's zone", () => {
    expect(nairobiTime("2026-12-09T11:05:00Z")).toBe("9 Dec, 14:05");
    // 22:30 UTC is already the next day in Nairobi.
    expect(nairobiDay("2026-12-09T22:30:00Z")).toBe("10 Dec");
  });
});

describe("requestStatus", () => {
  it("puts said-no first, then closed by the customer", () => {
    expect(requestStatus(request({ declined: true, status: "cancelled", my_quote: quote() }))).toEqual({ tone: "rejected", label: "You said no" });
    expect(requestStatus(request({ status: "cancelled", my_quote: quote() }))).toEqual({ tone: "rejected", label: "Closed by customer" });
  });

  it("reads an accepted request by this merchant's quote", () => {
    expect(requestStatus(request({ status: "accepted", my_quote: quote({ status: "accepted", order_id: "ord_01" }) }))).toEqual({ tone: "verified", label: "Accepted" });
    expect(requestStatus(request({ status: "accepted", my_quote: quote({ status: "superseded" }) })).label).toBe("Customer chose another");
    expect(requestStatus(request({ status: "accepted", my_quote: quote({ status: "withdrawn" }) })).label).toBe("Closed");
    expect(requestStatus(request({ status: "accepted", my_quote: null })).label).toBe("Closed");
  });

  it("reads a sent quote as sent or expired, and anything else on an open request as to price", () => {
    expect(requestStatus(request({ my_quote: quote() }))).toEqual({ tone: "review", label: "Quote sent" });
    expect(requestStatus(request({ my_quote: quote({ expired: true }) }))).toEqual({ tone: "rejected", label: "Quote expired" });
    expect(requestStatus(request())).toEqual({ tone: "pending", label: "Needs your price" });
    expect(requestStatus(request({ my_quote: quote({ status: "withdrawn", expired: true }) })).label).toBe("Needs your price");
  });
});

describe("quoteValidity", () => {
  it("speaks only of a sent quote on an open request, in Nairobi time", () => {
    expect(quoteValidity(request({ my_quote: quote() }))).toBe("Valid until 11 Dec, 11:00");
    expect(quoteValidity(request({ my_quote: quote({ expired: true }) }))).toBe("Expired 11 Dec, 11:00");
    expect(quoteValidity(request({ my_quote: quote({ status: "withdrawn", expired: true }) }))).toBeNull();
    expect(quoteValidity(request({ status: "accepted", my_quote: quote({ status: "accepted", expired: true }) }))).toBeNull();
    expect(quoteValidity(request())).toBeNull();
  });

  it("says nothing of validity once the customer cancelled (the quote stays sent)", () => {
    expect(quoteValidity(request({ status: "cancelled", my_quote: quote() }))).toBeNull();
  });
});

describe("money", () => {
  it("shows take-home only on a quote that is out or accepted, whatever the figures", () => {
    expect(showsTakeHome(quote())).toBe(true);
    expect(showsTakeHome(quote({ status: "accepted" }))).toBe(true);
    expect(showsTakeHome(quote({ status: "withdrawn" }))).toBe(false);
    expect(showsTakeHome(quote({ status: "superseded" }))).toBe(false);
    expect(showsTakeHome(null)).toBe(false);
  });

  it("puts the quoted total on a row only while out or accepted", () => {
    expect(rowMoney(request({ my_quote: quote() }))).toBe("Quoted KES 6,000");
    expect(rowMoney(request({ my_quote: quote({ status: "withdrawn" }) }))).toBeNull();
    expect(rowMoney(request({ my_quote: quote({ status: "superseded" }) }))).toBeNull();
    expect(rowMoney(request({ status: "cancelled", my_quote: quote() }))).toBeNull();
  });

  it("hides the keep line once the customer cancelled, sent or accepted", () => {
    expect(showsKeep(request({ my_quote: quote() }))).toBe(true);
    expect(showsKeep(request({ status: "cancelled", my_quote: quote() }))).toBe(false);
    const html = render(createElement(SentQuote, { r: request({ status: "cancelled", my_quote: quote({ status: "accepted", order_id: "ord_01" }) }), online: true, onChange: noop, onWithdraw: noop }));
    expect(text(html)).toContain("KES 6,000");
    expect(text(html)).not.toMatch(/You keep|Valid until|Expired/);
  });

  it("says what is kept in shillings after the service fee, never a rate", () => {
    expect(keepWords(540000)).toBe("You keep KES 5,400 after CRAL's service fee.");
  });

  it("hides the keep line on a withdrawn or superseded quote with non-zero figures", () => {
    for (const status of ["withdrawn", "superseded"] as const) {
      const html = render(createElement(SentQuote, { r: request({ status: status === "superseded" ? "accepted" : "open", my_quote: quote({ status }) }), online: true, onChange: noop, onWithdraw: noop }));
      expect(html).toBe("");
    }
    const sent = render(createElement(SentQuote, { r: request({ my_quote: quote() }), online: true, onChange: noop, onWithdraw: noop }));
    expect(text(sent)).toContain("You keep KES 5,400 after CRAL's service fee.");
    const accepted = render(createElement(SentQuote, { r: request({ status: "accepted", my_quote: quote({ status: "accepted", order_id: "ord_01" }) }), online: true, onChange: noop, onWithdraw: noop }));
    expect(text(accepted)).toContain("You keep KES 5,400");
    expect(accepted).not.toContain("Withdraw quote");
    expectClean(sent + accepted);
  });

  it("puts the API's total on the slip, not the sum of its lines", () => {
    const html = render(
      createElement(QuoteSlip, {
        title: "Your quote",
        lines: [
          { id: "0", label: "Brake pads", cents: 10000 },
          { id: "1", label: "Fitting", cents: 5000 },
        ],
        totalCents: 16000,
        keepCents: 14000,
      }),
    );
    expect(html).toContain("KES 160");
    expect(html).not.toContain("KES 150");
    expect(text(html)).toContain("You keep KES 140");
    expectClean(html);
  });

  it("describes a quote's days and, for a part, its condition and delivery", () => {
    expect(quoteFacts(quote(), "service")).toBe("2 days of work");
    expect(quoteFacts(partQuote(), "part")).toBe("1 day - Genuine - We deliver it");
  });
});

describe("requestActions", () => {
  it("offers change and withdraw on a sent quote, Send again once expired", () => {
    expect(requestActions(request({ my_quote: quote() }))).toEqual({ open: true, formFirst: false, change: "Change quote", withdraw: true, decline: true });
    expect(requestActions(request({ my_quote: quote({ expired: true }) })).change).toBe("Send again");
  });

  it("opens the form straight away with no quote out", () => {
    expect(requestActions(request())).toEqual({ open: true, formFirst: true, change: null, withdraw: false, decline: true });
    expect(requestActions(request({ my_quote: quote({ status: "withdrawn" }) })).formFirst).toBe(true);
  });

  it("offers nothing once said no to or closed", () => {
    const none = { open: false, formFirst: false, change: null, withdraw: false, decline: false };
    expect(requestActions(request({ declined: true, my_quote: quote() }))).toEqual(none);
    expect(requestActions(request({ status: "cancelled" }))).toEqual(none);
    expect(requestActions(request({ status: "accepted", my_quote: quote({ status: "accepted" }) }))).toEqual(none);
  });

  it("says that saying no also withdraws a quote that is out", () => {
    expect(declineWords(request({ my_quote: quote() }))).toBe("Your quote is withdrawn too, and you can't quote on this request again.");
    expect(declineWords(request())).toBe("You can't quote on this request again.");
  });
});

describe("quoteBody", () => {
  const draft = (over: Partial<QuoteDraft> = {}): QuoteDraft => ({
    lines: [
      { kind: "part", description: "Brake pads", shillings: "4500" },
      { kind: "labour", description: "Fitting", shillings: "1500" },
    ],
    days: "2",
    note: "",
    condition: "",
    fulfilment: "",
    ...over,
  });

  it("sends the same payload as before: integer cents, trimmed text, a null note, no part fields", () => {
    const out = quoteBody(draft({ lines: [...draft().lines, blankLine()], note: "  " }), "service");
    expect(out).toEqual({
      body: {
        lines: [
          { kind: "part", description: "Brake pads", amount: 450000 },
          { kind: "labour", description: "Fitting", amount: 150000 },
        ],
        days_needed: 2,
        note: null,
      },
    });
  });

  it("refuses what the API refuses, on its field", () => {
    expect(quoteBody(draft({ lines: [blankLine()] }), "service")).toEqual({ error: "Add at least one line with a description and an amount.", field: "lines" });
    expect(quoteBody(draft({ lines: [{ kind: "labour", description: "Fitting", shillings: "" }] }), "service")).toMatchObject({ field: "lines" });
    expect(quoteBody(draft({ lines: [{ kind: "labour", description: "F", shillings: "100" }] }), "service")).toMatchObject({ field: "lines" });
    expect(quoteBody(draft({ lines: [{ kind: "labour", description: "x".repeat(201), shillings: "100" }] }), "service")).toEqual({ error: "Keep each line to 200 characters.", field: "lines" });
    const many = Array.from({ length: 31 }, () => ({ kind: "labour" as const, description: "Fitting", shillings: "100" }));
    expect(quoteBody(draft({ lines: many }), "service")).toEqual({ error: "Up to 30 lines.", field: "lines" });
    for (const days of ["", "0", "61"]) expect(quoteBody(draft({ days }), "service")).toMatchObject({ field: "days" });
    expect(quoteBody(draft({ note: "x".repeat(1001) }), "service")).toEqual({ error: "Keep the note to 1,000 characters.", field: "note" });
  });

  it("asks a part's condition and how it reaches the customer, with the delivery line rule", () => {
    const part = draft({ lines: [{ kind: "part", description: "Brake pads", shillings: "4000" }] });
    expect(quoteBody(part, "part")).toEqual({ error: "Say whether the part is genuine, OEM or used.", field: "condition" });
    expect(quoteBody({ ...part, condition: "oem" }, "part")).toEqual({ error: "Say whether you fit the part or deliver it.", field: "fulfilment" });
    expect(quoteBody({ ...part, condition: "oem", fulfilment: "delivered" }, "part")).toMatchObject({ field: "lines" });
    const withDelivery = draft({ lines: [...part.lines, { kind: "delivery", description: "Delivery", shillings: "300" }], condition: "used" });
    expect(quoteBody({ ...withDelivery, fulfilment: "fitted" }, "part")).toEqual({ error: "A part you fit at your premises has no delivery line.", field: "lines" });
    expect(quoteBody({ ...withDelivery, fulfilment: "delivered" }, "part")).toMatchObject({ body: { part_condition: "used", fulfilment: "delivered" } });
    expect(quoteBody({ ...part, condition: "oem", fulfilment: "fitted" }, "part")).toMatchObject({ body: { part_condition: "oem", fulfilment: "fitted" } });
  });

  it("takes no part fields on extra work", () => {
    const out = quoteBody(draft(), "part", "extra");
    expect(out).toEqual({ body: { lines: expect.any(Array), days_needed: 2, note: null } });
  });

  it("prices only complete lines in the preview", () => {
    expect(previewLines([blankLine(), { kind: "other", description: "Wash", shillings: "250" }, { kind: "other", description: "X", shillings: "9" }])).toEqual([
      { kind: "other", description: "Wash", amount: 25000 },
    ]);
  });

  it("marks only the lines that stop a send", () => {
    expect(badLines([blankLine(), { kind: "labour", description: "Fitting", shillings: "" }, { kind: "labour", description: "Fitting", shillings: "100" }])).toEqual([false, true, false]);
  });

  it("words a said-no refusal by kind, and passes other API words through", () => {
    const declined = new ApiClientError(409, "request_declined", "You said this garage can't do the job.");
    expect(refusalWords(declined, "part", "x")).toBe("You said you can't supply this part.");
    expect(refusalWords(declined, "service", "x")).toBe("You said you can't do this job.");
    expect(refusalWords(new ApiClientError(422, "outlet_not_live", "These premises aren't taking requests right now. Resume them to quote."), "part", "x")).toContain("Resume them to quote.");
    expect(refusalWords(new Error("boom"), "part", "Try again.")).toBe("Try again.");
  });

  it("maps the API's fields onto the form's", () => {
    expect(apiField("lines.0.amount")).toBe("lines");
    expect(apiField("days_needed")).toBe("days");
    expect(apiField("part_condition")).toBe("condition");
    expect(apiField("fulfilment")).toBe("fulfilment");
    expect(apiField(undefined)).toBeNull();
    expect(apiField("other")).toBeNull();
  });

  it("starts from the last quote, or blank lines by kind", () => {
    expect(draftFrom(request()).lines.map((l) => l.kind)).toEqual(["part", "labour"]);
    expect(draftFrom(partRequest()).lines.map((l) => l.kind)).toEqual(["part", "delivery"]);
    expect(draftFrom(partRequest({ my_quote: partQuote() }))).toMatchObject({ days: "1", condition: "genuine", fulfilment: "delivered", lines: [{ shillings: "4000" }, { shillings: "300" }] });
  });
});

describe("the list's cache", () => {
  it("is reached by the moves' ['garage-requests'] prefix invalidation, not the page's own key", async () => {
    const qc = new QueryClient();
    const page: GarageRequestPage = { data: [request()], next_cursor: null, has_more: false, counts: { to_quote: 3 } };
    qc.setQueryData(["garage-requests", "to_quote", "pages"], { pages: [page], pageParams: [undefined] });
    qc.setQueryData(["garage-requests", "to_quote"], page);
    qc.setQueryData(["garage-request", "qr_01"], request());
    await qc.invalidateQueries({ queryKey: ["garage-requests"] });
    expect(qc.getQueryState(["garage-requests", "to_quote", "pages"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["garage-requests", "to_quote"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["garage-request", "qr_01"])?.isInvalidated).toBe(false);
  });

  it("reads the count from the first page (the whole set)", () => {
    const first: GarageRequestPage = { data: [], next_cursor: "c", has_more: true, counts: { to_quote: 7 } };
    const second: GarageRequestPage = { ...first, next_cursor: null, has_more: false, counts: { to_quote: 0 } };
    expect(pageCounts([first, second])).toEqual({ to_quote: 7 });
    expect(pageCounts(undefined)).toBeUndefined();
  });
});

describe("markup", () => {
  it("links each row with its status and the quoted total", () => {
    const html = render(createElement(RequestRows, { rows: [request({ my_quote: quote() }), partRequest({ id: "qr_02" })] }));
    expect(html).toContain('href="/garage/requests/qr_01"');
    expect(text(html)).toContain("Quoted KES 6,000");
    expect(text(html)).toContain("Needs your price");
    expectClean(html);
  });

  it("never reads a parts request as a garage's job", () => {
    for (const r of [
      partRequest(),
      partRequest({ my_quote: partQuote() }),
      partRequest({ declined: true }),
      partRequest({ status: "accepted", my_quote: partQuote({ status: "superseded" }) }),
      partRequest({ status: "accepted", my_quote: partQuote({ status: "accepted", order_id: "ord_01" }) }),
    ]) {
      const html =
        render(createElement(RequestMast, { r })) +
        render(createElement(RequestOutcome, { r })) +
        render(createElement(SentQuote, { r, online: true, onChange: noop, onWithdraw: noop })) +
        render(createElement(QuoteForm, { r, online: true, onSent: noop, onFailed: noop }));
      expectPartsWords(html);
      expectClean(html);
    }
    const words = kindWords("part");
    expectPartsWords(Object.values(words).join(" "));
    const accepted = render(createElement(RequestOutcome, { r: partRequest({ status: "accepted", my_quote: partQuote({ status: "accepted", order_id: "ord_01" }) }) }));
    expect(text(accepted)).toContain("Open the order");
  });

  it("reads a garage request in a garage's words", () => {
    const r = request({ status: "accepted", my_quote: quote({ status: "accepted", order_id: "ord_01" }) });
    const html = render(createElement(RequestOutcome, { r }));
    expect(html).toContain('href="/garage/orders/ord_01"');
    expect(text(html)).toContain("Open the job");
    expect(text(render(createElement(RequestMast, { r: request() })))).toContain("Garage request");
  });

  it("asks a part's condition and delivery in the form, and can't send offline", () => {
    const html = render(createElement(QuoteForm, { r: partRequest(), online: false, onSent: noop, onFailed: noop }));
    expect(text(html)).toContain("How the customer gets it");
    expect(text(html)).toContain("Days to hand over");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Send quote/);
    expectClean(html);
  });

  it("says an expired quote can't be accepted, and offers to send it again", () => {
    const html = render(createElement(SentQuote, { r: request({ my_quote: quote({ expired: true }) }), online: true, onChange: noop, onWithdraw: noop }));
    expect(text(html)).toContain("Expired 11 Dec, 11:00");
    expect(text(html)).toContain("Send again");
    expect(text(html)).toContain("The customer can't accept an expired quote.");
    expectClean(html);
  });
});
