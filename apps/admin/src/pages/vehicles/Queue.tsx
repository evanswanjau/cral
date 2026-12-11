import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Icon } from "@cral/ui/v2";
import { fetchQueue, type ReviewBucket } from "../../lib/vehicles-api.js";
import { NOUNS, VEHICLE_BUCKET_LABEL, bucketFrom, overdueView, reviewNext, vehicleItem, type FilterOption } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { BUCKET_ORDER } from "../../components/console/status.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * Vehicle review on v2 (Phase 7 O2b): the shared Review list frame with
 * the buckets (counts from the API), "Only mine", "Review next" and the
 * overdue line. Same call as v1 plus the cursor for "Show more". Not from
 * a canvas or preview screen.
 *
 * The API sorts newest first (`submitted_at desc`), so the words say so.
 * "Review next" opens the longest-waiting open case shown (`reviewNext`),
 * not the first row.
 * The merchant name is text, not a second link inside the row link; the
 * case's "Review the business" opens the merchant. v1's "Merchants get an
 * SMS when we run late" is dropped: nothing sends one.
 */
export function Queue(): JSX.Element {
  usePageTitle("Vehicle review");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const bucket = bucketFrom(params.get("bucket"));
  const mine = params.get("mine") === "1";
  const [busyNext, setBusyNext] = useState(false);

  const list = useQueuePages(["admin", "vehicles", "queue", bucket, mine], (cursor) =>
    fetchQueue(cursor ? { bucket, mine, cursor } : { bucket, mine }),
  );
  const first = list.first;
  const slaDays = first?.sla_days ?? 2;

  const setBucket = (b: ReviewBucket | "all") => {
    const next = new URLSearchParams(params);
    next.set("bucket", b);
    setParams(next, { replace: true });
  };
  const toggleMine = () => {
    const next = new URLSearchParams(params);
    if (mine) next.delete("mine");
    else next.set("mine", "1");
    setParams(next, { replace: true });
  };

  // Bucket counts are the whole set (not only yours), so they show only
  // without "Only mine"; with it, no total is claimed.
  const filters: FilterOption<ReviewBucket | "all">[] = BUCKET_ORDER.map((b) =>
    first && !mine ? { key: b, label: VEHICLE_BUCKET_LABEL[b], count: first.counts[b] } : { key: b, label: VEHICLE_BUCKET_LABEL[b] },
  );
  const overdue = overdueView(list.rows, { hasMore: list.state.hasMore, slaDays });
  const nextCase = reviewNext(list.rows, bucket);

  return (
    <QueueList
      {...list.state}
      title="Vehicles"
      lede={
        mine
          ? "Cases assigned to you, newest first. Open one to check its documents and decide."
          : "Every submission from every merchant, newest first. Open one to check its documents and decide."
      }
      actions={
        <>
          <Button variant="secondary" size="md" icon={mine ? "check" : undefined} aria-pressed={mine} onClick={toggleMine}>
            Only mine
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={busyNext || !nextCase}
            onClick={() => {
              if (!nextCase) return;
              setBusyNext(true);
              navigate(`/vehicles/${nextCase.id}`);
            }}
          >
            Review next
          </Button>
        </>
      }
      banner={
        overdue && (
          <div className="ops-list__banner">
            <Icon name="alert" size={18} />
            <p>{overdue.words}</p>
            <Link to={`/vehicles/${overdue.open.id}`} className="ops-review__link">
              {overdue.open.label}
            </Link>
          </div>
        )
      }
      filters={filters}
      filter={bucket}
      onFilter={setBucket}
      waitingFilter="needs_review"
      noun={NOUNS.vehicle}
      order="newest first"
      items={list.rows.map((r) => vehicleItem(r, slaDays))}
      total={first && !mine ? (first.counts[bucket] ?? null) : null}
      mine={mine}
    />
  );
}
