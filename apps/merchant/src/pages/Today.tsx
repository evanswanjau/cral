import { ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useDashboard } from "../lib/dashboard-api.js";
import { useOffering } from "../lib/use-offering.js";
import { useBookingList } from "../lib/bookings-api.js";
import { useDriverList } from "../lib/drivers-api.js";
import { useGarageRequests } from "../lib/garage-api.js";
import { useGarageOrders } from "../lib/garage-orders-api.js";
import { useProductCounts, useShopOrders } from "../lib/parts-products-api.js";
import { useSaleFees, useSaleListingList } from "../lib/sales-api.js";
import { useOutletList } from "../lib/outlets-api.js";
import { fixList, handoverAction, handoverIsToday, primaryAction, waitingList, whenWords } from "../lib/today.js";
import { TodayView, type TodayViewProps } from "../components/today/TodayView.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/today/today.css";

/**
 * `/` - the merchant's Today (Phase 7 M1, spec 5.2): money in net
 * shillings, the next pickup or return with its code, one primary action,
 * what's waiting and what needs fixing. Reads `GET /merchant/dashboard`
 * (its `next_handover` is new in M1) and the counts the shell's queries
 * already hold. Never a commission percentage, never a hirer's deposit.
 */
export function Today(): JSX.Element {
  usePageTitle("Today");
  const online = useOnline();
  const offering = useOffering();
  const dash = useDashboard();
  const bookings = useBookingList("all");
  const drivers = useDriverList();
  const outlets = useOutletList();
  const sales = useSaleListingList(offering.showSales);
  const fees = useSaleFees(offering.showSales);
  const products = useProductCounts(Boolean(offering.showProducts));
  const garageRequests = useGarageRequests("to_quote", offering.showPremises);
  const garageJobs = useGarageOrders("active", offering.showPremises);
  const partsOrders = useShopOrders("to_send", Boolean(offering.showProducts));
  const loading = dash.isPending && dash.fetchStatus === "fetching";
  const slow = useSlow(loading);

  const d = dash.data;
  if (!d) {
    if (dash.isPending && dash.fetchStatus !== "paused" && online) {
      return (
        <div className="m-today" aria-busy="true">
          {slow && <SlowBar />}
          <Skeleton h={36} w={180} />
          <Skeleton h={140} r={18} />
          <Skeleton h={200} r={16} />
          <Skeleton h={120} r={16} />
        </div>
      );
    }
    return <div className="m-today">{online && !dash.isPending ? <ErrorState onRetry={() => void dash.refetch()} /> : <OfflineState onRetry={() => void dash.refetch()} />}</div>;
  }

  const today = d.greeting.today;
  const h = d.next_handover;
  const salesCounts = offering.showSales ? sales.data?.counts : undefined;
  const productCounts = offering.showProducts ? products.data?.counts : undefined;
  // Fees count only for someone who sells; an unpaid or overdue invoice is a fix, never an amount rule.
  const feesDue = offering.showSales ? (fees.data?.data ?? []).filter((f) => f.status === "open" || f.status === "overdue").length : 0;

  const fixes = fixList({
    needsAction: d.needs_action,
    ownerDocsOutstanding: d.merchant_status.outstanding_document_count,
    vehicleDocsOutstanding: d.fleet.outstanding_document_count,
    expiring: d.expiring,
    today,
    premisesSentBack: offering.showPremises ? (outlets.data?.counts.needs_action ?? 0) : 0,
    productsSentBack: productCounts?.needs_action ?? 0,
    productsOutOfStock: productCounts?.out_of_stock ?? 0,
    salesSentBack: salesCounts?.needs_action ?? 0,
    feesDue,
    driversNeedAction: drivers.data?.counts.needs_action ?? 0,
  });
  const waiting = waitingList({
    bookingRequests: bookings.data?.counts.requests ?? 0,
    quoteRequests: offering.showPremises ? (garageRequests.data?.counts.to_quote ?? 0) : 0,
    garageJobsToStart: offering.showPremises ? (garageJobs.data?.counts.to_start ?? 0) : 0,
    partsOrdersToSend: offering.showProducts ? (partsOrders.data?.counts.to_send ?? 0) : 0,
    viewingsWaiting: salesCounts?.viewings_waiting ?? 0,
  });
  const handoverToday = h ? handoverIsToday(h, today) : false;
  // "Add your first vehicle" only once the shell's lists have landed, so a
  // slow read never pushes a merchant who has vehicles to add one.
  const canAddVehicle = offering.ready && d.fleet.vehicle_count === 0 && !offering.driverOnly && !offering.garageOnly && !offering.sellsOnly;
  const primary = primaryAction({ handover: h, handoverToday, waiting, fixes, canAddVehicle, fleetOne: offering.fleet.one });
  const sellerOnly = offering.sellsOnly && d.fleet.vehicle_count === 0 && offering.driverCount === 0;
  const status = d.merchant_status;

  const view: TodayViewProps = {
    dateLine: new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }),
    money: sellerOnly
      ? null
      : {
          nextPayoutCents: d.tiles.awaiting_payout.amount.amount,
          nextPayoutDay: d.tiles.awaiting_payout.date
            ? new Date(`${d.tiles.awaiting_payout.date}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
            : null,
          paidThisMonthCents: d.tiles.paid_this_month.amount.amount,
        },
    onHireCount: d.greeting.on_hire_count,
    reviewLine: !status.approved && status.documents_complete ? "Your account documents are in review." : null,
    handover: h
      ? {
          kind: h.kind,
          late: h.late,
          ref: h.ref,
          ...whenWords(h.at, today),
          what: h.subject,
          who: h.hirer_name,
          action: handoverAction(h),
        }
      : null,
    handoverIsPrimary: primary.kind === "handover",
    primary: primary.kind === "link" ? { label: primary.label, to: primary.to } : null,
    waiting: waiting.filter((w) => primary.kind !== "link" || w.to !== primary.to),
    fixes,
    driverOnly: offering.driverOnly,
  };

  return (
    <>
      {!online && <p className="m-today__offline" role="status">You're offline. This is what we last saw.</p>}
      <TodayView {...view} />
    </>
  );
}
