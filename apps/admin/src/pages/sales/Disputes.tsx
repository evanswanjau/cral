import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
import { decideSaleRecord, fetchSaleRecords, type SaleRecordFilter } from "../../lib/sales-api.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import {
  firstPageLine,
  rowActionsOff,
  saleRecordArgs,
  saleRecordCountsLine,
  saleRecordListTotal,
  type SaleRecordAction,
} from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { SaleRecordItem } from "../../components/console/review/SalesItems.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

/**
 * Sales and disputes (Phase 6 CS3d, docs/decisions/car-sales.md "Sales").
 * A sale is recorded by either side's yes or the seller's "Mark sold".
 * When buyer and seller disagree the listing is held and the sale waits
 * here: Ops calls both (the phones show only on a disputed sale), then
 * records it or dismisses it with a note the seller reads (and the buyer,
 * when the sale came from a viewing).
 *
 * Phase 7 O2d2: on `@cral/ui/v2`, in the sale reports' idiom (O2d). Not
 * from a canvas or preview screen. Same call, arguments and query key as
 * v1; the decision call sends an Idempotency-Key (one per click, from
 * `sales-api.ts`) and the page lock stops a double click. Every sale's
 * actions are off offline and while one is on its way; a failure shows
 * in the page's one alert (the API's words only for an explained 4xx),
 * keeps the note open with its words and re-reads.
 */

const FILTERS: Array<{ key: SaleRecordFilter; label: string }> = [
  { key: "disputed", label: "Disputed" },
  { key: "recorded", label: "Recorded" },
  { key: "dismissed", label: "Dismissed" },
  { key: "all", label: "All" },
];

const NOUN = { one: "sale", many: "sales" };

const DONE_WORDS: Record<SaleRecordAction, string> = {
  record: "Sale recorded.",
  dismiss: "Dismissed: no sale.",
};

const EMPTY_WORDS: Record<Exclude<SaleRecordFilter, "disputed">, string> = {
  recorded: "No recorded sales yet.",
  dismissed: "No dismissed sales.",
  all: "No sales yet.",
};

export function Disputes(): JSX.Element {
  usePageTitle("Sales and disputes");
  const qc = useQueryClient();
  const online = useOnline();
  const [filter, setFilter] = useState<SaleRecordFilter>("disputed");
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "sales", "records", filter],
    queryFn: () => fetchSaleRecords(filter),
  });

  const [acting, setActing] = useState<{ id: string; action: SaleRecordAction } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, alertRef, headingRef, focusHeading } = useListFeedback(actionError);

  const mut = useMutation({
    mutationFn: (v: { id: string; action: SaleRecordAction; note: string }) => decideSaleRecord(v.id, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (_r, v) => {
      setActing(null);
      void qc.invalidateQueries({ queryKey: ["admin", "sales"] });
      // O2e: this page is an Inbox queue; the badge and the Inbox re-read now, not on the next page change.
      void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      focusHeading();
      flash(DONE_WORDS[v.action], v.action === "record" ? "var(--cr-verified)" : "var(--cr-pending)");
    },
    onError: (e) => {
      // The note stays open with its words; the list is re-read, so a
      // sale someone else decided shows as decided.
      const out = failureOutcome(e, "That didn't go through. Try again.");
      setActionError(out.words);
      if (out.reRead) {
        void qc.invalidateQueries({ queryKey: ["admin", "sales"] });
        void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      }
    },
  });
  const locked = actionsLocked({ online, pending: mut.isPending });

  let body: JSX.Element;
  if (!data) {
    if (!online) body = <OfflineState onRetry={() => void refetch()} />;
    else if (isError) body = <ErrorState title="Couldn't load the sales" onRetry={() => void refetch()} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label="Loading sales">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={110} r={8} />
          ))}
        </div>
      );
  } else if (data.data.length === 0) {
    body = (
      <div className="ops-list__card">
        {filter === "disputed" ? (
          <ClearState title="Nothing waiting">No disputed sales.</ClearState>
        ) : (
          <EmptyState title="Nothing here">{EMPTY_WORDS[filter]}</EmptyState>
        )}
      </div>
    );
  } else {
    body = (
      <>
        <p className="ops-list__count">
          {firstPageLine({
            shown: data.data.length,
            total: saleRecordListTotal(filter, data.counts),
            hasMore: data.has_more,
            noun: NOUN,
            order: "newest first",
          })}
        </p>
        <ul className="ops-list__rows" aria-label="Sales">
          {data.data.map((r) => (
            <SaleRecordItem
              key={r.id}
              r={r}
              acting={acting?.id === r.id ? acting.action : null}
              off={rowActionsOff({ locked, openOn: acting?.id ?? null, id: r.id })}
              pending={mut.isPending && mut.variables?.id === r.id}
              online={online}
              onOpen={(action) => {
                setActionError(null);
                setActing({ id: r.id, action });
              }}
              onCancel={() => setActing(null)}
              onSend={(action, note) => mut.mutate({ id: r.id, ...saleRecordArgs(action, note) })}
            />
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="ops-list">
      <CaseBack to="/sales" label="Back to car sales" />
      <header className="ops-list__head">
        <div className="ops-list__intro">
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-list__h">
            Sales and disputes
          </h1>
          <p className="cr-muted ops-list__lede">
            Cars sold through CRAL. When the buyer and seller answer differently the listing is held
            and the sale waits here. Call both, then record the sale or dismiss it. The seller reads
            your note, and so does the buyer when the sale came from a viewing.
          </p>
          {data && <p className="ops-list__count">{saleRecordCountsLine(data.counts)}</p>}
        </div>
      </header>
      <div className="ops-list__filters">
        <ChipRow label="Filter sales">
          {FILTERS.map((f) => (
            <Chip
              key={f.key}
              selected={f.key === filter}
              onClick={() => {
                setFilter(f.key);
                setActing(null);
                setActionError(null);
              }}
            >
              {f.label}
            </Chip>
          ))}
        </ChipRow>
      </div>
      {data && (
        <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />
      )}
      <div ref={alertRef} className="ops-review__alert" role="alert">
        {actionError && (
          <p>
            <Icon name="alert" size={16} /> {actionError}
          </p>
        )}
      </div>
      {!online && data && <p className="ops-review__offline ops-review__gap">{OFFLINE_ACTION_WORDS}</p>}
      {body}
      <Toast toast={toast} />
    </div>
  );
}
