import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Button, formatKes } from "@cral/ui/v2";
import { REPORT_REASON_LABELS, type AdminSaleRecord, type AdminSaleViewing, type SaleReport } from "../../../lib/sales-api.js";
import type { AdminInvoice } from "../../../lib/sale-fees-api.js";
import { canConfirm } from "../../../lib/review-view.js";
import {
  INVOICE_KIND,
  INVOICE_STATUS_VIEW,
  SALE_RECORD_MONEY_WORDS,
  VIEWING_STATUS_VIEW,
  invoicePayable,
  invoiceTitle,
  invoiceWhenWords,
  reportHandledWords,
  saleRecordAnswers,
  saleRecordCanDecide,
  saleRecordDecidedWords,
  saleRecordLine,
  saleRecordNoteOk,
  saleRecordPeople,
  saleRecordReaders,
  saleReportCanAct,
  saleReportNoteRequired,
  saleStatusView,
  viewingAskedWords,
  viewingOutcome,
  waiveReasonOk,
  type SaleRecordAction,
  type SaleReportAction,
} from "../../../lib/review-cases.js";
import { StatusChip } from "./CaseParts.js";

/**
 * One reported sale listing and one viewing request, for the car sales
 * Reports and Viewings pages (Phase 7 O2d); one recorded sale and one
 * invoice, for Disputes and Money (O2d2). Props only, no data hooks, so
 * each renders in a test. Not from a canvas or preview screen: `@cral/ui/v2`
 * and its tokens, the `ops-item*` classes of the parts lists (O2c2). The
 * page holds the one alert region; a failure leaves the open note as it was.
 */

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Nairobi",
});

const ACTION_WORDS: Record<SaleReportAction, { open: string; send: string; label: string }> = {
  dismiss: { open: "Dismiss", send: "Dismiss report", label: "Internal note (optional)" },
  pause: { open: "Pause listing", send: "Pause listing", label: "What the merchant reads (required)" },
  take_down: { open: "Take down", send: "Take down listing", label: "What the merchant reads (required)" },
};

export function SaleReportItem({
  r,
  acting,
  off,
  pending,
  online,
  onOpen,
  onCancel,
  onSend,
}: {
  r: SaleReport;
  /** The note open on this report, if any. */
  acting: SaleReportAction | null;
  /** Every action off: offline, or any action on the page on its way. */
  off: boolean;
  /** This report's own action is on its way. */
  pending: boolean;
  online: boolean;
  onOpen: (action: SaleReportAction) => void;
  onCancel: () => void;
  onSend: (action: SaleReportAction, note: string) => void;
}): JSX.Element {
  const [note, setNote] = useState("");
  const noteId = useId();
  const ids = { dismiss: useId(), pause: useId(), take_down: useId() };
  // A closed note starts empty next time (sent, or cancelled).
  useEffect(() => {
    if (!acting) setNote("");
  }, [acting]);
  const canSend = acting
    ? canConfirm({ pending: off, online, note, noteRequired: saleReportNoteRequired(acting) })
    : false;
  const reported = `${r.listing.ref}, ${r.listing.merchant_name}, reported ${SHORT_DATE.format(new Date(r.created_at))}${r.reporter_name ? ` by ${r.reporter_name}` : ""}`;
  const title = r.listing.title;

  return (
    <li className="ops-item">
      <div className="ops-item__head">
        <div>
          <h2 className="ops-item__title">
            <Link to={`/sales/${r.listing.id}`} className="ops-review__link">
              {title}
            </Link>
          </h2>
          <p className="ops-item__sub">{reported}</p>
        </div>
        <StatusChip view={saleStatusView(r.listing.status)} />
      </div>
      <p className="ops-item__reason">{REPORT_REASON_LABELS[r.reason] ?? r.reason}</p>
      {r.details && <p className="ops-item__body">{r.details}</p>}

      {r.status !== "open" ? (
        <p className="ops-item__sub">{reportHandledWords(r)}</p>
      ) : acting ? (
        <div className="ops-item__form">
          <label className="ops-label" htmlFor={noteId}>
            {ACTION_WORDS[acting].label}
          </label>
          <textarea
            id={noteId}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="ops-textarea ops-textarea--short"
          />
          <div className="ops-docline__formacts">
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                const back = ids[acting];
                onCancel();
                // Back to the button that opened the note.
                window.setTimeout(() => document.getElementById(back)?.focus(), 0);
              }}
            >
              Cancel
            </Button>
            <Button
              variant={acting === "dismiss" ? "secondary" : "danger"}
              size="sm"
              disabled={!canSend}
              loading={pending}
              onClick={() => onSend(acting, note)}
            >
              {ACTION_WORDS[acting].send}
            </Button>
          </div>
        </div>
      ) : (
        <div className="ops-item__acts">
          <Button
            id={ids.dismiss}
            variant="secondary"
            size="sm"
            disabled={off}
            aria-label={`Dismiss the report on ${title}`}
            onClick={() => onOpen("dismiss")}
          >
            {ACTION_WORDS.dismiss.open}
          </Button>
          {saleReportCanAct(r.listing.status) && (
            <>
              <Button
                id={ids.pause}
                variant="secondary"
                size="sm"
                disabled={off}
                aria-label={`Pause ${title}`}
                onClick={() => onOpen("pause")}
              >
                {ACTION_WORDS.pause.open}
              </Button>
              <Button
                id={ids.take_down}
                variant="danger"
                size="sm"
                disabled={off}
                aria-label={`Take down ${title}`}
                onClick={() => onOpen("take_down")}
              >
                {ACTION_WORDS.take_down.open}
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** One viewing request: read only. Names, never a phone (the API sends none). */
export function ViewingItem({ v, now }: { v: AdminSaleViewing; now?: number }): JSX.Element {
  const outcome = viewingOutcome(v, now);
  return (
    <li className="ops-item">
      <div className="ops-item__head">
        <div>
          <h2 className="ops-item__title">
            <Link to={`/sales/${v.listing.id}`} className="ops-review__link">
              {v.listing.title}
            </Link>
          </h2>
          <p className="ops-item__sub">{viewingAskedWords(v)}</p>
        </div>
        <StatusChip view={VIEWING_STATUS_VIEW[v.status]} />
      </div>
      {outcome && <p className="ops-item__body">{outcome}</p>}
    </li>
  );
}

const RECORD_WORDS: Record<SaleRecordAction, { open: string; send: string; aria: string }> = {
  record: { open: "Record the sale", send: "Record the sale", aria: "Record the sale of" },
  dismiss: { open: "No sale", send: "Confirm no sale", aria: "No sale for" },
};

/**
 * One recorded sale (O2d2). A disputed one offers Record and No sale,
 * each opening an inline note the seller reads (and the buyer, when the
 * sale came from a viewing); the note keeps its words
 * if the call fails (the page leaves it open). Phones only as the API
 * sends them (on a disputed sale).
 */
export function SaleRecordItem({
  r,
  acting,
  off,
  pending,
  online,
  onOpen,
  onCancel,
  onSend,
}: {
  r: AdminSaleRecord;
  /** The note open on this sale, if any. */
  acting: SaleRecordAction | null;
  /** Every action off: offline, or any action on the page on its way. */
  off: boolean;
  /** This sale's own decision is on its way. */
  pending: boolean;
  online: boolean;
  onOpen: (action: SaleRecordAction) => void;
  onCancel: () => void;
  onSend: (action: SaleRecordAction, note: string) => void;
}): JSX.Element {
  const [note, setNote] = useState("");
  const noteId = useId();
  const ids = { record: useId(), dismiss: useId() };
  useEffect(() => {
    if (!acting) setNote("");
  }, [acting]);
  const canSend = acting
    ? canConfirm({ pending: off, online, note, noteRequired: true }) && saleRecordNoteOk(note)
    : false;
  const title = r.listing.title;
  const answers = saleRecordAnswers(r.viewing);
  const decided = saleRecordDecidedWords(r);

  return (
    <li className="ops-item">
      <div className="ops-item__head">
        <div>
          <h2 className="ops-item__title">
            <Link to={`/sales/${r.listing.id}`} className="ops-review__link">
              {title}
            </Link>
          </h2>
          <p className="ops-item__sub">{saleRecordLine(r)}</p>
        </div>
        <StatusChip view={saleStatusView(r.listing.status)} />
      </div>
      <p className="ops-item__body">{saleRecordPeople(r)}</p>
      {answers && <p className="ops-item__sub">{answers}</p>}

      {!saleRecordCanDecide(r.status) ? (
        decided && <p className="ops-item__sub">{decided}</p>
      ) : acting ? (
        <div className="ops-item__form">
          <label className="ops-label" htmlFor={noteId}>
            What you found (required). {saleRecordReaders(r.viewing)}.
          </label>
          <p className="ops-item__sub">{SALE_RECORD_MONEY_WORDS[acting]}</p>
          <textarea
            id={noteId}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="ops-textarea ops-textarea--short"
          />
          <div className="ops-docline__formacts">
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                const back = ids[acting];
                onCancel();
                window.setTimeout(() => document.getElementById(back)?.focus(), 0);
              }}
            >
              Cancel
            </Button>
            <Button
              variant={acting === "record" ? "primary" : "secondary"}
              size="sm"
              disabled={!canSend}
              loading={pending}
              onClick={() => onSend(acting, note)}
            >
              {RECORD_WORDS[acting].send}
            </Button>
          </div>
        </div>
      ) : (
        <div className="ops-item__acts">
          {(["record", "dismiss"] as const).map((a) => (
            <Button
              key={a}
              id={ids[a]}
              variant="secondary"
              size="sm"
              disabled={off}
              aria-label={`${RECORD_WORDS[a].aria} ${title}`}
              onClick={() => onOpen(a)}
            >
              {RECORD_WORDS[a].open}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

/**
 * One invoice on Sales money (O2d2): what it is (the API's `kind`), the
 * API's amount, the merchant, and where it stands. Waive shows only when
 * `owner` and the invoice is unpaid; the reason the merchant reads stays
 * in the open form if the call fails.
 */
export function InvoiceItem({
  inv,
  owner,
  waiving,
  off,
  pending,
  online,
  onOpen,
  onCancel,
  onSend,
}: {
  inv: AdminInvoice;
  /** The reader is the owner account (`canWaive`); the API checks again. */
  owner: boolean;
  /** The waive form is open on this invoice. */
  waiving: boolean;
  off: boolean;
  pending: boolean;
  online: boolean;
  onOpen: () => void;
  onCancel: () => void;
  onSend: (reason: string) => void;
}): JSX.Element {
  const [reason, setReason] = useState("");
  const reasonId = useId();
  const openId = useId();
  useEffect(() => {
    if (!waiving) setReason("");
  }, [waiving]);
  const canSend = waiving
    ? canConfirm({ pending: off, online, note: reason, noteRequired: true }) && waiveReasonOk(reason)
    : false;
  const amount = formatKes(inv.amount.amount);
  const showWaive = owner && invoicePayable(inv.status);

  return (
    <li className="ops-item">
      <div className="ops-item__head">
        <div>
          <h2 className="ops-item__title">{invoiceTitle(inv)}</h2>
          <p className="ops-item__sub">
            {inv.merchant.name},{" "}
            {inv.sale_listing_id ? (
              <Link to={`/sales/${inv.sale_listing_id}`} className="ops-review__link">
                {inv.ref}
              </Link>
            ) : (
              inv.ref
            )}
            , {inv.description}
          </p>
          <p className="ops-item__sub">{invoiceWhenWords(inv)}</p>
        </div>
        <StatusChip view={INVOICE_STATUS_VIEW[inv.status]} />
      </div>

      {showWaive &&
        (waiving ? (
          <div className="ops-item__form">
            <label className="ops-label" htmlFor={reasonId}>
              Why it's waived. The merchant reads this (required)
            </label>
            <textarea
              id={reasonId}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="ops-textarea ops-textarea--short"
            />
            <div className="ops-docline__formacts">
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  onCancel();
                  window.setTimeout(() => document.getElementById(openId)?.focus(), 0);
                }}
              >
                Cancel
              </Button>
              <Button variant="danger" size="sm" disabled={!canSend} loading={pending} onClick={() => onSend(reason)}>
                Waive {amount}
              </Button>
            </div>
          </div>
        ) : (
          <div className="ops-item__acts">
            <Button
              id={openId}
              variant="secondary"
              size="sm"
              disabled={off}
              aria-label={`Waive the ${INVOICE_KIND[inv.kind].toLowerCase()} ${inv.ref}, ${amount}`}
              onClick={onOpen}
            >
              Waive
            </Button>
          </div>
        ))}
    </li>
  );
}
