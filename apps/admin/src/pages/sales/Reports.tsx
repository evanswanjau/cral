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
import { fetchSaleReports, resolveSaleReport, type ReportFilter } from "../../lib/sales-api.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import { firstPageLine, reportArgs, type SaleReportAction } from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { SaleReportItem } from "../../components/console/review/SalesItems.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

/**
 * Reported sale listings (Phase 6 CS2 - docs/decisions/car-sales.md).
 * Buyers report a live listing; Ops dismisses the report, pauses the
 * listing (back to the merchant to fix and resubmit) or takes it down for
 * good. The merchant reads the note, never who reported.
 *
 * Phase 7 O2d: on `@cral/ui/v2`, in the parts reports' idiom (O2c2). Not
 * from a canvas or preview screen. Same call, arguments and query key as
 * v1. Every report's actions are off offline and while one is on its way;
 * a failure shows in the page's one alert (the API's words only for an
 * explained 4xx), keeps the note open and re-reads.
 */

const FILTERS: Array<{ key: ReportFilter; label: string }> = [
  { key: "open", label: "Open" },
  { key: "handled", label: "Handled" },
  { key: "all", label: "All" },
];

const NOUN = { one: "report", many: "reports" };

const DONE_WORDS: Record<SaleReportAction, string> = {
  dismiss: "Report dismissed.",
  pause: "Listing paused. The merchant has been told.",
  take_down: "Listing taken down. The merchant has been told.",
};

export function Reports(): JSX.Element {
  usePageTitle("Reported listings");
  const qc = useQueryClient();
  const online = useOnline();
  const [filter, setFilter] = useState<ReportFilter>("open");
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "sales", "reports", filter],
    queryFn: () => fetchSaleReports(filter),
  });

  const [acting, setActing] = useState<{ id: string; action: SaleReportAction } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, alertRef, headingRef, focusHeading } = useListFeedback(actionError);

  const mut = useMutation({
    mutationFn: (v: { id: string; action: SaleReportAction; note?: string }) =>
      resolveSaleReport(v.id, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (_r, v) => {
      setActing(null);
      void qc.invalidateQueries({ queryKey: ["admin", "sales"] });
      // O2e: this page is an Inbox queue; the badge and the Inbox re-read now, not on the next page change.
      void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      focusHeading();
      flash(DONE_WORDS[v.action], v.action === "dismiss" ? "var(--cr-verified)" : "var(--cr-pending)");
    },
    onError: (e) => {
      // The note stays open with its words; the list is re-read, so a
      // report someone else handled shows as handled.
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
    else if (isError) body = <ErrorState title="Couldn't load the reports" onRetry={() => void refetch()} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label="Loading reports">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={96} r={8} />
          ))}
        </div>
      );
  } else if (data.data.length === 0) {
    body = (
      <div className="ops-list__card">
        {filter === "open" ? (
          <ClearState title="Nothing waiting">No open reports.</ClearState>
        ) : (
          <EmptyState title="Nothing here">
            {filter === "all" ? "No reports yet." : "No handled reports yet."}
          </EmptyState>
        )}
      </div>
    );
  } else {
    body = (
      <>
        <p className="ops-list__count">
          {firstPageLine({
            shown: data.data.length,
            total: data.total,
            hasMore: data.has_more,
            noun: NOUN,
            order: "oldest first",
          })}
        </p>
        <ul className="ops-list__rows" aria-label="Reported listings">
          {data.data.map((r) => (
            <SaleReportItem
              key={r.id}
              r={r}
              acting={acting?.id === r.id ? acting.action : null}
              off={locked}
              pending={mut.isPending && mut.variables?.id === r.id}
              online={online}
              onOpen={(action) => {
                setActionError(null);
                setActing({ id: r.id, action });
              }}
              onCancel={() => setActing(null)}
              onSend={(action, note) => mut.mutate({ id: r.id, ...reportArgs(action, note) })}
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
            Reported listings
          </h1>
          <p className="cr-muted ops-list__lede">
            Buyers' reports on live listings. Pausing sends the listing back to the merchant to fix
            and resubmit for review; taking it down ends it. Either closes every open report on that
            listing, and the merchant reads your note. They never see who reported.
          </p>
        </div>
      </header>
      <div className="ops-list__filters">
        <ChipRow label="Filter reports">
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
