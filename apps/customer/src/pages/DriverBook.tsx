import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useSeo } from "../lib/use-seo.js";
import { useSlow } from "../lib/use-slow.js";
import { earliestPickupDay } from "../lib/hire-dates.js";
import { detailState } from "../lib/listing-detail.js";
import { getDriver } from "../lib/drivers-api.js";
import { parseDriverParams, type DriverChoice } from "../lib/driver-params.js";
import { DriverIntro, driverView, offeredUnits } from "../components/drivers/DriverIntro.js";
import { DriverRequestPanel } from "../components/drivers/DriverRequestPanel.js";
import { SampleNotice } from "../components/site/SampleTag.js";
import "./detail.css";

/**
 * `/drivers/:id` (Phase 7 C4): a driver and the request for them, on v2.
 * The frame is C2's detail page (no canvas has a driver screen): back
 * link, the driver (`DriverIntro`), and the request in the side panel
 * (`DriverRequestPanel`), which is below on a phone.
 *
 * Public: a visitor sees the driver, the rates and the price signed out;
 * only sending asks for an account. The rate and times live in the address
 * (`unit`, `from`, `to`, `start`, `end` - what the `/drivers` search
 * carries), so a reload or sign-in comes back to the same choice.
 *
 * A link to a driver who isn't live any more (hidden, paused, lapsed
 * licence, deleted) is the plain "isn't available" page with a way back,
 * never an error (Review focus 2).
 */
export function DriverBook(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const minDay = earliestPickupDay();

  const q = useQuery({ queryKey: ["catalog", "driver", id], queryFn: () => getDriver(id!), enabled: !!id, retry: false });
  const d = q.data;
  const screen = detailState({ hasData: !!d, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");
  useSeo({
    title: d ? `Hire ${d.display_name}` : "Hire a driver",
    description: d ? `Driver for hire in ${d.county}, by the ${offeredUnits(d).join(", the ")}.` : undefined,
    path: `/drivers/${id ?? ""}`,
  });

  // Back to the search it was opened from, or that county's drivers.
  const state = location.state as { driverSearch?: string } | null;
  const fromSearch = state?.driverSearch !== undefined;
  const backTo = fromSearch ? `/drivers${state?.driverSearch ? `?${state.driverSearch}` : ""}` : d ? `/drivers?county=${encodeURIComponent(d.county)}` : "/drivers";
  const backLabel = fromSearch ? "Back to results" : d ? `All drivers in ${d.county}` : "All drivers";
  const back = (
    <Link to={backTo} className="cral-detail__back">
      <Icon name="chevron-left" size={20} />
      {backLabel}
    </Link>
  );

  if (screen !== "ready" || !d) {
    const retry = () => void q.refetch();
    if (screen === "loading") {
      return (
        <div className="cral-detail" aria-busy="true">
          {slow && <SlowBar />}
          <div className="cral-detail__top">{back}</div>
          <div className="cral-detail__grid">
            <div className="cral-detail__main">
              <Skeleton w={160} h={200} r={12} />
              <Skeleton w="60%" h={30} style={{ margin: "16px 0 8px" }} />
              <Skeleton w={200} h={14} />
            </div>
          </div>
        </div>
      );
    }
    return <DriverUnavailable screen={screen} back={back} onRetry={retry} />;
  }

  const offered = offeredUnits(d);
  const choice = parseDriverParams(params, minDay, offered);
  const set = (patch: Partial<Record<keyof DriverChoice, string>>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // `replace`, and the router state kept, so "Back to results" survives.
    setParams(next, { replace: true, state: location.state });
  };

  return (
    <div className="cral-detail">
      <div className="cral-detail__top">{back}</div>
      <div className="cral-detail__grid">
        <div className="cral-detail__main">
          <DriverIntro driver={d} />
        </div>
        <aside id="book" className="cral-detail__book" aria-label={driverView(d).panel === "sample" ? "Sample listing" : "Book"}>
          {driverView(d).panel === "sample" ? (
            <SampleNotice what="driver" />
          ) : offered.length === 0 ? (
            <p className="cral-book__note">Not taking bookings right now.</p>
          ) : (
            <DriverRequestPanel driver={d} choice={choice} minDay={minDay} onChange={set} />
          )}
        </aside>
      </div>
    </div>
  );
}

/** Offline, error, or not live any more: said plainly, with a way back. Props only, so it is tested as markup. */
export function DriverUnavailable({
  screen,
  back,
  onRetry,
}: {
  screen: "offline" | "error" | "not-found" | "ready";
  back: JSX.Element;
  onRetry: () => void;
}): JSX.Element {
  let body: JSX.Element;
  if (screen === "offline") body = <OfflineState onRetry={onRetry} />;
  else if (screen === "error") body = <ErrorState onRetry={onRetry} />;
  else
    body = (
      <EmptyState
        title="That driver isn't available"
        action={
          <Link to="/drivers" className="cr-btn cr-btn--primary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">See other drivers</span>
            </span>
          </Link>
        }
      >
        They may have stopped taking bookings.
      </EmptyState>
    );
  return (
    <div className="cral-detail">
      <h1 className="cr-visually-hidden">{screen === "not-found" ? "Driver not available" : "Driver"}</h1>
      <div className="cral-detail__top">{back}</div>
      <div className="cral-detail__state">{body}</div>
    </div>
  );
}
