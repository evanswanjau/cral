import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { FILTER_ORDER, filterLabel } from "../components/portal/status.js";
import { VehicleRows } from "../components/vehicles/VehicleRows.js";
import { plateWords } from "../lib/vehicle-view.js";
import { useVehiclePages, type VehicleFilter } from "../lib/vehicles-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useOffering } from "../lib/use-offering.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const FILTERS = new Set<string>(FILTER_ORDER);
// The API's "live" bucket holds paused listings too, so the chip says so.
const chipLabel = (f: VehicleFilter) => (f === "live" ? "Live and paused" : filterLabel(f));

function AddLink({ one, secondary = false }: { one: string; secondary?: boolean }): JSX.Element {
  return (
    <Link to="/vehicles/new" className={`cr-btn cr-btn--${secondary ? "secondary" : "primary"} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">Add a {one}</span>
      </span>
    </Link>
  );
}

/**
 * `/vehicles` on v2 (Phase 7 M3a): what's sent back first, filter chips
 * with the API's whole-set counts, rows as links, every page through the
 * cursor. Named for the fleet (vehicles, trucks or machines). Not from a
 * canvas file: v2 tokens.
 */
export function VehicleList(): JSX.Element {
  const { fleet } = useOffering();
  usePageTitle(`Your ${fleet.many}`);
  const online = useOnline();
  // Today links here with ?filter=needs_action; only a known filter is taken.
  const [params] = useSearchParams();
  const asked = params.get("filter");
  const [filter, setFilter] = useState<VehicleFilter>(asked && FILTERS.has(asked) ? (asked as VehicleFilter) : "all");
  const q = useVehiclePages(filter);
  const loading = q.isPending && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  const sentBack = counts?.needs_action ?? 0;
  // One sent back and on screen: straight to it, as the old banner did. More: the filter.
  const onlyOne = sentBack === 1 ? rows.find((v) => v.status === "action" || v.status === "rejected") : undefined;

  let body: JSX.Element;
  if (!q.data) {
    if (q.isPending && q.fetchStatus !== "paused" && online) {
      body = (
        <div className="m-vh" aria-busy="true">
          {slow && <SlowBar />}
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} h={88} r={12} />
          ))}
        </div>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (rows.length === 0) {
    body =
      filter === "all" ? (
        <EmptyState title={`No ${fleet.many} yet`} action={<AddLink one={fleet.one} />}>
          Add your first {fleet.one} to start taking bookings on CRAL.
        </EmptyState>
      ) : (
        <EmptyState title={`Nothing in ${chipLabel(filter).toLowerCase()}`}>Listings show up here once they match this filter.</EmptyState>
      );
  } else {
    body = (
      <>
        <VehicleRows rows={rows} />
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="m-vh">
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Your {fleet.many}</h1>
          <p className="m-vh__muted">Everything you've listed, and where each one stands with CRAL.</p>
        </div>
        {/* One primary per view: the empty state carries its own when there is nothing yet. */}
        <AddLink one={fleet.one} secondary={counts?.all === 0} />
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {sentBack > 0 && filter !== "needs_action" && (
        <div className="m-vh__alert" role="status">
          <span>
            {sentBack} {sentBack === 1 ? `${fleet.one} needs` : `${fleet.many} need`} something from you
          </span>
          {onlyOne ? (
            <Link to={`/vehicles/${onlyOne.id}`} className="cr-btn cr-btn--secondary cr-btn--sm">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Open {plateWords(onlyOne)}</span>
              </span>
            </Link>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setFilter("needs_action")}>
              {sentBack === 1 ? "Show it" : "Show them"}
            </Button>
          )}
        </div>
      )}
      <ChipRow label={`Filter ${fleet.many}`}>
        {FILTER_ORDER.map((f) => (
          <Chip key={f} selected={filter === f} onClick={() => setFilter(f)}>
            {chipLabel(f)}
            {counts ? ` ${counts[f]}` : ""}
          </Chip>
        ))}
      </ChipRow>
      {body}
    </div>
  );
}
