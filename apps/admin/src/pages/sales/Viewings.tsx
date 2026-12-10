import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Chip,
  ChipRow,
  ClearState,
  EmptyState,
  ErrorState,
  OfflineState,
  Skeleton,
  useOnline,
} from "@cral/ui/v2";
import { fetchSaleViewings, type ViewingFilter } from "../../lib/sales-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { firstPageLine, viewingCountsLine } from "../../lib/review-cases.js";
import { CaseBack, StaleLine } from "../../components/console/review/CaseParts.js";
import { ViewingItem } from "../../components/console/review/SalesItems.js";

/**
 * Viewing requests on cars for sale (Phase 6 CS3c,
 * docs/decisions/car-sales.md "Viewings"). Read-only: buyers ask, sellers
 * answer, and Ops watches for sellers who leave buyers waiting. Names
 * only; the API never sends Ops either phone number.
 *
 * Phase 7 O2d: on `@cral/ui/v2`, in the parts lists' idiom (O2c2). Not
 * from a canvas or preview screen. Same call, filter keys and query key
 * as v1. The counts are the API's own; the list is one page of up to 100,
 * newest first (the API's order), and says so past it.
 */

const FILTERS: Array<{ key: ViewingFilter; label: string }> = [
  { key: "waiting_24h", label: "Waiting over a day" },
  { key: "requested", label: "Waiting" },
  { key: "confirmed", label: "Confirmed" },
  { key: "all", label: "All" },
];

const NOUN = { one: "request", many: "requests" };

export function Viewings(): JSX.Element {
  usePageTitle("Viewing requests");
  const online = useOnline();
  const [filter, setFilter] = useState<ViewingFilter>("waiting_24h");
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["admin", "sales", "viewings", filter],
    queryFn: () => fetchSaleViewings(filter),
  });
  const now = Date.now();

  let body: JSX.Element;
  if (!data) {
    if (!online) body = <OfflineState onRetry={() => void refetch()} />;
    else if (isError) body = <ErrorState title="Couldn't load the requests" onRetry={() => void refetch()} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label="Loading requests">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} h={72} r={8} />
          ))}
        </div>
      );
  } else if (data.data.length === 0) {
    body = (
      <div className="ops-list__card">
        {filter === "waiting_24h" || filter === "requested" ? (
          <ClearState title="Nothing waiting">
            {filter === "waiting_24h" ? "No buyer has waited over a day." : "No request is waiting on a seller."}
          </ClearState>
        ) : (
          <EmptyState title="Nothing here">
            {filter === "all" ? "No viewing requests yet." : "No confirmed viewings."}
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
            total: null,
            hasMore: data.has_more,
            noun: NOUN,
            order: "newest first",
          })}
        </p>
        <ul className="ops-list__rows" aria-label="Viewing requests">
          {data.data.map((v) => (
            <ViewingItem key={v.id} v={v} now={now} />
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
          <h1 className="cr-title ops-list__h">Viewing requests</h1>
          <p className="cr-muted ops-list__lede">
            Buyers asking to see a car, and how sellers answer. Read-only: a request nobody answers
            closes after 7 days. Phone numbers are shared only between the buyer and seller once a
            viewing is confirmed, never here.
          </p>
          {data && <p className="ops-list__count">{viewingCountsLine(data.counts)}</p>}
        </div>
      </header>
      <div className="ops-list__filters">
        <ChipRow label="Filter viewing requests">
          {FILTERS.map((f) => (
            <Chip key={f.key} selected={f.key === filter} onClick={() => setFilter(f.key)}>
              {f.label}
            </Chip>
          ))}
        </ChipRow>
      </div>
      {data && (
        <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />
      )}
      {body}
    </div>
  );
}
