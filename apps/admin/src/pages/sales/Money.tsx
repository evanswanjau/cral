import { useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Chip,
  ChipRow,
  ClearState,
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  Skeleton,
  useOnline,
} from "@cral/ui/v2";
import { getAdminClaims } from "../../lib/auth.js";
import { fetchInvoices, waiveInvoice, type InvoiceFilter } from "../../lib/sale-fees-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, canWaive, failureOutcome } from "../../lib/review-view.js";
import { showMoreView } from "../../lib/queue-view.js";
import { MONEY_TILES, firstPageLine, invoiceListTotal, moneyTileFigures, rowActionsOff } from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { InvoiceItem } from "../../components/console/review/SalesItems.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

/**
 * Sales money (Phase 6 CS3e, docs/decisions/car-sales.md "Success fee").
 * Every invoice CRAL raises on car sales: the sale fee on a car sold, and
 * the listing fees and boosts sellers buy. The owner account waives an
 * unpaid one with a reason the merchant reads.
 *
 * Phase 7 O2d2: on `@cral/ui/v2`, in the sale reports' idiom (O2d). Not
 * from a canvas or preview screen. Same calls, arguments, query key,
 * cursor and Idempotency-Key as v1. Every figure is the API's own (each
 * invoice's amount, the summary's counts and totals) through `formatKes`;
 * nothing is added up here. Each row says its kind from the API, and the
 * Open tile says what the API counts in it (owner item: whether Open
 * should mix the three kinds). Waive shows only to the owner
 * (`canWaive`; the API enforces `admin_super`), is off offline and while
 * a waive is on its way; a failure shows in the page's one alert, keeps
 * the reason open with its words and re-reads.
 */

const FILTERS: Array<{ key: InvoiceFilter; label: string }> = [
  { key: "overdue", label: "Overdue" },
  { key: "open", label: "Open" },
  { key: "paid", label: "Paid" },
  { key: "waived", label: "Waived" },
  { key: "all", label: "All" },
];

const NOUN = { one: "invoice", many: "invoices" };

const EMPTY_WORDS: Record<Exclude<InvoiceFilter, "overdue">, string> = {
  open: "No open invoices.",
  paid: "No paid invoices yet.",
  waived: "No waived invoices.",
  all: "No invoices yet.",
};

const MORE_FAILED = "The next page didn't load. Try again.";

export function SalesMoney(): JSX.Element {
  usePageTitle("Sales money");
  const qc = useQueryClient();
  const online = useOnline();
  const owner = canWaive(getAdminClaims()?.role);
  const [filter, setFilter] = useState<InvoiceFilter>("overdue");
  const q = useInfiniteQuery({
    queryKey: ["admin", "sales", "invoices", filter],
    queryFn: ({ pageParam }) => fetchInvoices(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const summary = q.data?.pages[0]?.summary;
  const refreshFailed = q.isError && !q.isFetchNextPageError;

  const [waiving, setWaiving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // One alert: a failed waive, else a failed next page; either is scrolled into view.
  const alertWords = actionError ?? (q.isFetchNextPageError ? MORE_FAILED : null);
  const { toast, flash, alertRef, headingRef, focusHeading } = useListFeedback(alertWords);

  const mut = useMutation({
    mutationFn: (v: { id: string; reason: string }) => waiveInvoice(v.id, v.reason),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setWaiving(null);
      void qc.invalidateQueries({ queryKey: ["admin", "sales", "invoices"] });
      focusHeading();
      flash("Waived. The merchant has been told.", "var(--cr-verified)");
    },
    onError: (e) => {
      // The reason stays open with its words; the list is re-read, so an
      // invoice paid meanwhile shows as paid.
      const out = failureOutcome(e, "That didn't go through. Try again.");
      setActionError(out.words);
      if (out.reRead) void qc.invalidateQueries({ queryKey: ["admin", "sales", "invoices"] });
    },
  });
  const locked = actionsLocked({ online, pending: mut.isPending });
  const more = showMoreView({ hasMore: !!q.hasNextPage, online, loading: q.isFetching });

  let body: JSX.Element;
  if (!q.data) {
    if (!online) body = <OfflineState onRetry={() => void q.refetch()} />;
    else if (q.isError) body = <ErrorState title="Couldn't load the invoices" onRetry={() => void q.refetch()} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label="Loading invoices">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={96} r={8} />
          ))}
        </div>
      );
  } else if (rows.length === 0) {
    body = (
      <div className="ops-list__card">
        {filter === "overdue" ? (
          <ClearState title="Nothing overdue">No sale fee is past due.</ClearState>
        ) : (
          <EmptyState title="Nothing here">{EMPTY_WORDS[filter]}</EmptyState>
        )}
      </div>
    );
  } else {
    body = (
      <>
        <p className="ops-list__count" aria-live="polite">
          {firstPageLine({
            shown: rows.length,
            total: invoiceListTotal(filter, summary),
            hasMore: !!q.hasNextPage,
            noun: NOUN,
            order: "newest first",
          })}
        </p>
        <ul className="ops-list__rows" aria-label="Invoices">
          {rows.map((inv) => (
            <InvoiceItem
              key={inv.id}
              inv={inv}
              owner={owner}
              waiving={waiving === inv.id}
              off={rowActionsOff({ locked, openOn: waiving, id: inv.id })}
              pending={mut.isPending && mut.variables?.id === inv.id}
              online={online}
              onOpen={() => {
                setActionError(null);
                setWaiving(inv.id);
              }}
              onCancel={() => setWaiving(null)}
              onSend={(reason) => mut.mutate({ id: inv.id, reason: reason.trim() })}
            />
          ))}
        </ul>
        {more.show && (
          <div className="ops-list__more">
            <Button
              variant="secondary"
              size="md"
              onClick={() => void q.fetchNextPage()}
              disabled={more.disabled}
              loading={q.isFetchingNextPage}
            >
              Show more
            </Button>
            {more.note && <p className="cr-muted ops-list__note">{more.note}</p>}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="ops-list">
      <CaseBack to="/sales" label="Back to car sales" />
      <header className="ops-list__head">
        <div className="ops-list__intro">
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-list__h">
            Sales money
          </h1>
          <p className="cr-muted ops-list__lede">
            Every invoice CRAL raises on car sales, each named by its kind: the sale fee on a car
            sold, which the seller owes within 7 days, and the listing fees and boosts sellers buy.
            Only a sale fee goes overdue: an overdue seller can't list another car for sale and
            their cars for sale are hidden. An unpaid listing fee or boost lapses instead. Amounts
            are set under{" "}
            <Link to="/settings?tab=invoicing" className="ops-review__link">
              Invoicing settings
            </Link>
            .
          </p>
        </div>
      </header>
      {summary && (
        <ul className="ops-tiles" aria-label="Totals">
          {MONEY_TILES.map((t) => {
            const f = moneyTileFigures(summary[t.key]);
            return (
              <li key={t.key} className="ops-tile">
                <p className="ops-tile__label">
                  {t.label}, {f.count}
                </p>
                <p className="ops-tile__value">{f.total}</p>
                <p className="ops-tile__what">{t.what}</p>
              </li>
            );
          })}
        </ul>
      )}
      <div className="ops-list__filters">
        <ChipRow label="Filter invoices">
          {FILTERS.map((f) => (
            <Chip
              key={f.key}
              selected={f.key === filter}
              onClick={() => {
                setFilter(f.key);
                setWaiving(null);
                setActionError(null);
              }}
            >
              {f.label}
            </Chip>
          ))}
        </ChipRow>
      </div>
      {q.data && (
        <StaleLine online={online} refreshFailed={refreshFailed} fetching={q.isFetching} onRetry={() => void q.refetch()} />
      )}
      <div ref={alertRef} className="ops-review__alert" role="alert">
        {alertWords && (
          <p>
            <Icon name="alert" size={16} /> {alertWords}
          </p>
        )}
      </div>
      {!online && q.data && owner && <p className="ops-review__offline ops-review__gap">{OFFLINE_ACTION_WORDS}</p>}
      {body}
      <Toast toast={toast} />
    </div>
  );
}
