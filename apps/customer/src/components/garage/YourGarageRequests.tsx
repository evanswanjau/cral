import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, OfflineState, Skeleton, StatusBadge, useOnline } from "@cral/ui/v2";
import { carName, listGarageRequests, requestTitle, type GarageRequest, type RequestKind } from "../../lib/garage-api.js";
import { requestStatusLine, requestTone } from "../../lib/garage-status.js";
import "../account/account.css";

/**
 * A customer's garage or parts requests as C6 account rows (Phase 7 C7a).
 * Status in a badge with its word, never by colour alone.
 *
 * `quiet` (under the garage form, and on its Coming soon page): nothing
 * until there is at least one, no loading or error of its own. Otherwise
 * (`/my-parts`) the list is the page, with every state.
 */

function requestBadge(r: GarageRequest): string {
  if (r.status === "cancelled") return "Closed";
  if (r.order) return r.kind === "part" ? "Ordered" : "Booked";
  return r.quote_count > 0 ? "Quotes in" : "Asked";
}

export function RequestRow({ r }: { r: GarageRequest }): JSX.Element {
  return (
    <li className="cral-row cral-row--link">
      <div className="cral-row__top">
        <div className="cral-row__main">
          <h3 className="cral-row__title">
            <Link to={`/garage/requests/${r.id}`}>
              {requestTitle(r)} · {r.car ? carName(r.car) : "Your car"}
            </Link>
          </h3>
          <p className="cral-row__meta">{requestStatusLine(r)}</p>
        </div>
        <StatusBadge tone={requestTone(r)} label={requestBadge(r)} />
      </div>
    </li>
  );
}

export function YourRequests({
  kind,
  heading,
  quiet = false,
  framed = false,
  empty,
}: {
  kind: RequestKind;
  heading: string;
  quiet?: boolean;
  /** In its own page-width frame (under the garage form). */
  framed?: boolean;
  empty?: ReactNode;
}): JSX.Element | null {
  const online = useOnline();
  const q = useQuery({ queryKey: ["garage-requests", "list", kind], queryFn: () => listGarageRequests(kind) });
  const rows = q.data?.data ?? [];
  const retry = () => void q.refetch();
  if (quiet && rows.length === 0) return null;

  let body: ReactNode;
  if (rows.length > 0) {
    body = (
      <ul className="cral-acct__list">
        {rows.map((r) => (
          <RequestRow key={r.id} r={r} />
        ))}
      </ul>
    );
  } else if (q.isPending && q.fetchStatus === "paused") {
    body = <OfflineState onRetry={retry} />;
  } else if (q.isError) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (q.isPending) {
    body = (
      <div className="cral-acct__list" aria-busy="true">
        <Skeleton h={76} r={12} />
        <Skeleton h={76} r={12} />
      </div>
    );
  } else {
    body = empty ?? <EmptyState title="No requests yet" />;
  }

  const section = (
    <section className="cral-acct__section" aria-labelledby={`your-${kind}-requests`}>
      <h2 id={`your-${kind}-requests`} className="cral-acct__sub" style={{ color: "var(--cr-ink)" }}>
        {heading}
      </h2>
      {body}
    </section>
  );
  return framed ? <div className="cral-acct">{section}</div> : section;
}

/** Under the garage form and on its Coming soon page. */
export function YourGarageRequests({ framed = true }: { framed?: boolean }): JSX.Element | null {
  return <YourRequests kind="service" heading="Your garage requests" quiet framed={framed} />;
}


