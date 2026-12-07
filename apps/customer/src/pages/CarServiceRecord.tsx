import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, Icon, OfflineState, PriceSlip, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { detailState } from "../lib/listing-detail.js";
import { LINE_LABELS, SERVICE_LABELS, carName, getServiceRecord, type ServiceRecordEntry } from "../lib/garage-api.js";
import { useLaunch } from "../lib/launch.js";
import "../components/account/account.css";
import "../components/garage/garage.css";
import "../components/trip/trip.css";

/**
 * `/my-cars/:id`: one car's service record (Phase 4 GS4), on v2 in Phase
 * 7 C7a. Every garage job on this car that was completed, latest first,
 * with the work paid for line by line. It is read from the jobs
 * themselves, so it shows nothing that didn't happen through CRAL. Never
 * behind the launch switch (R2). Not from a canvas file.
 */

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
}

function confirmed(e: ServiceRecordEntry): string {
  if (e.confirmed_by === "customer") return "Confirmed by you";
  if (e.confirmed_by === "ops") return "Settled by CRAL support";
  return e.part_name && !e.service_type ? "Confirmed automatically 72 hours after it was handed over" : "Confirmed automatically 72 hours after the car was ready";
}

function Entry({ e }: { e: ServiceRecordEntry }): JSX.Element {
  const lines = e.work.flatMap((w, wi) =>
    w.lines.map((l, li) => ({
      id: `${wi}-${li}`,
      label: l.description,
      detail: `${LINE_LABELS[l.kind] ?? l.kind}${w.kind === "extra" ? " · Extra work" : ""}`,
      cents: l.amount.amount,
    })),
  );
  const title = e.service_type ? SERVICE_LABELS[e.service_type] : e.part_name ? `Part: ${e.part_name}` : "Garage job";
  return (
    <li className="cral-quote">
      <div className="cral-quote__top">
        <div style={{ minWidth: 0 }}>
          <p className="cral-quote__kicker">
            {fmtDate(e.completed_at)} · {e.ref}
          </p>
          <h2 className="cral-quote__h">{title}</h2>
          {e.outlet && (
            <p className="cral-quote__meta">
              {e.outlet.name}, {e.outlet.address}, {e.outlet.county}
            </p>
          )}
        </div>
      </div>
      {e.description && <p className="cral-quote__note">You asked for: {e.description}</p>}
      <PriceSlip title="What was paid" lines={lines} totalCents={e.total.amount} totalLabel="Paid" />
      <div className="cral-row__actions" style={{ justifyContent: "space-between" }}>
        <span className="cral-quote__valid">{confirmed(e)}</span>
        <Link to={`/garage/orders/${e.order_id}`} className="cral-row__link">
          {e.part_name && !e.service_type ? "View the order" : "View the job"} <Icon name="arrow-right" size={16} />
        </Link>
      </div>
    </li>
  );
}

export function CarServiceRecord(): JSX.Element {
  const garageOpen = useLaunch().services.garage;
  const online = useOnline();
  const { id } = useParams<{ id: string }>();
  const q = useInfiniteQuery({
    queryKey: ["service-record", id],
    queryFn: ({ pageParam }) => getServiceRecord(id!, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.has_more ? last.next_cursor : null),
    enabled: !!id,
  });
  const car = q.data?.pages[0]?.car;
  const entries = q.data?.pages.flatMap((p) => p.data) ?? [];
  usePageTitle(car ? `Service record · ${car.plate}` : "Service record");
  const screen = detailState({ hasData: !!car, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");
  const retry = () => void q.refetch();

  const back = (
    <Link to="/my-cars" className="cral-trip__back">
      <Icon name="chevron-left" size={18} /> My cars
    </Link>
  );

  let body: ReactNode;
  if (screen === "loading") {
    body = (
      <div className="cral-acct__list" aria-busy="true">
        {slow && <SlowBar />}
        <Skeleton h={36} w={240} />
        <Skeleton h={220} r={16} />
      </div>
    );
  } else if (screen === "offline") {
    body = <OfflineState onRetry={retry} />;
  } else if (screen === "error") {
    body = <ErrorState onRetry={retry} />;
  } else if (screen === "not-found" || !car) {
    body = <EmptyState title="That car isn't in My cars" />;
  } else {
    body = (
      <>
        <div>
          <p className="cral-quote__kicker">Service record</p>
          <h1 className="cr-title cral-acct__h">{carName(car)}</h1>
          <p className="cral-car__plate">{car.plate}</p>
          <p className="cral-acct__lede">Every job and part order on this car finished through CRAL, line by line. A garage or dealer sees only its own.</p>
        </div>
        {entries.length === 0 ? (
          <EmptyState
            title="Nothing finished yet"
            action={
              garageOpen ? (
                <Link to="/garage" className="cr-btn cr-btn--secondary cr-btn--md">
                  <span className="cr-btn__face">
                    <span className="cr-btn__label">Ask garages for a price</span>
                  </span>
                </Link>
              ) : undefined
            }
          >
            When a job or part order on this car is confirmed, it stays here.
          </EmptyState>
        ) : (
          <ul className="cral-acct__list">
            {entries.map((e) => (
              <Entry key={e.order_id} e={e} />
            ))}
          </ul>
        )}
        {q.isFetchNextPageError && !q.isFetchingNextPage && (
          <div className="cral-acct__more">{online ? <ErrorState onRetry={() => void q.fetchNextPage()} /> : <OfflineState onRetry={() => void q.fetchNextPage()} />}</div>
        )}
        {q.hasNextPage && !q.isFetchNextPageError && (
          <div className="cral-acct__more">
            <Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              Show older jobs
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="cral-acct">
      {back}
      {body}
    </div>
  );
}
