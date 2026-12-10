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
import {
  fetchPartsReports,
  resolvePartsReport,
  type PartsReportFilter,
} from "../../lib/parts-api.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import { firstPageLine, reportArgs, type ReportAction } from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { ReportItem } from "../../components/console/review/PartsItems.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

/**
 * Reported parts products (Phase 5 PT5 - docs/decisions/parts.md).
 * Customers report a live product; Ops dismisses the report or takes the
 * product down for good (pausing the whole seller is on the product case).
 * The seller reads the note, never who reported.
 *
 * Phase 7 O2c2: on `@cral/ui/v2`. Not from a canvas or preview screen.
 * Same call, arguments and query key as v1. Every report's actions are off
 * offline and while one is on its way; a failure shows in the page's one
 * alert (the API's words only for an explained 4xx) and re-reads the list.
 */

const FILTERS: Array<{ key: PartsReportFilter; label: string }> = [
  { key: "open", label: "Open" },
  { key: "handled", label: "Handled" },
  { key: "all", label: "All" },
];

const NOUN = { one: "report", many: "reports" };

export function Reports(): JSX.Element {
  usePageTitle("Reported products");
  const qc = useQueryClient();
  const online = useOnline();
  const [filter, setFilter] = useState<PartsReportFilter>("open");
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "parts", "reports", filter],
    queryFn: () => fetchPartsReports(filter),
  });

  const [acting, setActing] = useState<{ id: string; action: ReportAction } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, alertRef, headingRef, focusHeading } = useListFeedback(actionError);

  const mut = useMutation({
    mutationFn: (v: { id: string; action: ReportAction; note?: string }) =>
      resolvePartsReport(v.id, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (_r, v) => {
      setActing(null);
      void qc.invalidateQueries({ queryKey: ["admin", "parts"] });
      // O2e: this page is an Inbox queue; the badge and the Inbox re-read now, not on the next page change.
      void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      focusHeading();
      flash(
        v.action === "dismiss"
          ? "Report dismissed."
          : "Product taken down. The seller has been told.",
        "var(--cr-verified)",
      );
    },
    onError: (e) => {
      // The note stays open with its words; the list is re-read, so a
      // report someone else handled shows as handled.
      const out = failureOutcome(e, "That didn't go through. Try again.");
      setActionError(out.words);
      if (out.reRead) {
        void qc.invalidateQueries({ queryKey: ["admin", "parts"] });
        void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      }
    },
  });
  const locked = actionsLocked({ online, pending: mut.isPending });

  let body: JSX.Element;
  if (!data) {
    if (!online) body = <OfflineState onRetry={() => void refetch()} />;
    else if (isError)
      body = <ErrorState title="Couldn't load the reports" onRetry={() => void refetch()} />;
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
        <ul className="ops-list__rows" aria-label="Reported products">
          {data.data.map((r) => (
            <ReportItem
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
      <CaseBack to="/parts" label="Back to parts" />
      <header className="ops-list__head">
        <div className="ops-list__intro">
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-list__h">
            Reported products
          </h1>
          <p className="cr-muted ops-list__lede">
            Customers' reports on products on sale. Taking a product down ends it for good and
            closes every open report on it; the seller reads your note and never sees who reported.
            To pause everything a seller lists, open the product.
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
        <StaleLine
          online={online}
          refreshFailed={isError}
          fetching={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      <div ref={alertRef} className="ops-review__alert" role="alert">
        {actionError && (
          <p>
            <Icon name="alert" size={16} /> {actionError}
          </p>
        )}
      </div>
      {!online && data && (
        <p className="ops-review__offline ops-review__gap">{OFFLINE_ACTION_WORDS}</p>
      )}
      {body}
      <Toast toast={toast} />
    </div>
  );
}
