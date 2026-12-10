import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Chip,
  ChipRow,
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  Skeleton,
  useOnline,
} from "@cral/ui/v2";
import { apiGet, apiPost } from "../../lib/api.js";
import type { AdminPartsReview } from "../../lib/parts-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import { firstPageLine } from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { ReviewItem } from "../../components/console/review/PartsItems.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

/**
 * Parts reviews (Phase 5 PT10, docs/decisions/parts.md, "Reviews"):
 * newest first. Every review is from a completed purchase; Ops removes
 * abuse with a note (audited). Nothing else hides a review.
 *
 * Phase 7 O2c2: on `@cral/ui/v2`. Not from a canvas or preview screen.
 * Same calls, body and query key as v1. A failed removal now shows in the
 * page's one alert (v1 said nothing) and re-reads the list; Remove is off
 * offline and while one is on its way.
 */

const STATUSES: Array<{ key: "visible" | "removed"; label: string }> = [
  { key: "visible", label: "Showing" },
  { key: "removed", label: "Removed" },
];

const NOUN = { one: "review", many: "reviews" };

export function ReviewsAdmin(): JSX.Element {
  usePageTitle("Parts reviews");
  const qc = useQueryClient();
  const online = useOnline();
  const [status, setStatus] = useState<"visible" | "removed">("visible");
  const [removing, setRemoving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, alertRef, headingRef, focusHeading } = useListFeedback(actionError);
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "parts", "reviews", status],
    queryFn: () =>
      apiGet<{ data: AdminPartsReview[]; has_more?: boolean }>(
        `/admin/parts/reviews?status=${status}&limit=100`,
      ),
  });
  const remove = useMutation({
    mutationFn: (v: { id: string; note: string }) =>
      apiPost(`/admin/parts/reviews/${v.id}/remove`, { note: v.note }),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      setRemoving(null);
      void qc.invalidateQueries({ queryKey: ["admin", "parts", "reviews"] });
      focusHeading();
      flash("Review removed.", "var(--cr-verified)");
    },
    onError: (e) => {
      // v1 had no onError: a failed removal said nothing. The reason stays
      // open with its words, and the list is re-read.
      const out = failureOutcome(e, "That didn't go through. Try again.");
      setActionError(out.words);
      if (out.reRead) void qc.invalidateQueries({ queryKey: ["admin", "parts", "reviews"] });
    },
  });
  const locked = actionsLocked({ online, pending: remove.isPending });

  let body: JSX.Element;
  if (!data) {
    if (!online) body = <OfflineState onRetry={() => void refetch()} />;
    else if (isError)
      body = <ErrorState title="Couldn't load the reviews" onRetry={() => void refetch()} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label="Loading reviews">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={88} r={8} />
          ))}
        </div>
      );
  } else if (data.data.length === 0) {
    body = (
      <div className="ops-list__card">
        <EmptyState title="Nothing here">
          {status === "visible" ? "No reviews showing yet." : "No reviews removed."}
        </EmptyState>
      </div>
    );
  } else {
    body = (
      <>
        <p className="ops-list__count">
          {firstPageLine({
            shown: data.data.length,
            total: null,
            hasMore: data.has_more ?? false,
            noun: NOUN,
            order: "newest first",
          })}
        </p>
        <ul className="ops-list__rows" aria-label="Parts reviews">
          {data.data.map((r) => (
            <ReviewItem
              key={r.id}
              r={r}
              removing={removing === r.id}
              off={locked}
              pending={remove.isPending && remove.variables?.id === r.id}
              online={online}
              onOpen={() => {
                setActionError(null);
                setRemoving(r.id);
              }}
              onCancel={() => setRemoving(null)}
              onSend={(note) => remove.mutate({ id: r.id, note })}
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
            Parts reviews
          </h1>
          <p className="cr-muted ops-list__lede">
            Reviews from customers who bought and kept the part. Remove only abuse, with a note.
          </p>
        </div>
      </header>
      <div className="ops-list__filters">
        <ChipRow label="Filter reviews">
          {STATUSES.map((s) => (
            <Chip
              key={s.key}
              selected={s.key === status}
              onClick={() => {
                setStatus(s.key);
                setRemoving(null);
                setActionError(null);
              }}
            >
              {s.label}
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
