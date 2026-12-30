import { ErrorState, OfflineState, SlowBar, useOnline } from "@cral/ui/v2";
import { Skeleton } from "@/components/ui/skeleton";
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
import { bookingStatus, dateSpan } from "../lib/booking-view.js";
import { greeting } from "../lib/chart-scale.js";
import { whenWords as noticeWhen } from "../lib/notifications-view.js";
import { clean } from "../lib/payout-view.js";
import { useSlow } from "../lib/use-slow.js";

/** Fewer months than this with a payout and bars would read as a trend that isn't there. */
const CHART_MONTHS = 3;

const utcDay = (day: string, opts: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });

/**
 * `/` - the merchant's Today (Phase 7 M1; the admin dashboard's layout
 * since 2026-12-24): what needs doing, the next pickup or return with its
 * code, net money, payouts by month, this week and the latest news.
 * Reads `GET /merchant/dashboard` and the counts the shell's queries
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
        <div className="grid gap-5" aria-busy="true" aria-label="Loading Today">
          {slow && <SlowBar />}
          <Skeleton className="h-[55px] w-64" />
          <div className="grid grid-cols-2 gap-3 min-[560px]:gap-5 min-[1100px]:grid-cols-4">
            {["max-[1099px]:col-span-2", "", "", "max-[1099px]:hidden"].map((c, i) => (
              <Skeleton key={i} className={`h-[200px] rounded-2xl ${c}`} />
            ))}
          </div>
          <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Skeleton className="h-[400px] rounded-2xl" />
            <Skeleton className="h-[400px] rounded-2xl" />
          </div>
        </div>
      );
    }
    return <div>{online && !dash.isPending ? <ErrorState onRetry={() => void dash.refetch()} /> : <OfflineState onRetry={() => void dash.refetch()} />}</div>;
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
  });
  const handoverToday = h ? handoverIsToday(h, today) : false;
  // "Add your first vehicle" only once the shell's lists have landed, so a
  // slow read never pushes a merchant who has vehicles to add one.
  const canAddVehicle = offering.ready && d.fleet.vehicle_count === 0 && !offering.driverOnly && !offering.garageOnly && !offering.sellsOnly;
  const primary = primaryAction({ handover: h, handoverToday, waiting, fixes, canAddVehicle, fleetOne: offering.fleet.one });
  const sellerOnly = offering.sellsOnly && d.fleet.vehicle_count === 0 && offering.driverCount === 0;
  const status = d.merchant_status;
  // A garage or parts shop with no vehicles and no drivers hands nothing over.
  const hiresOut = !sellerOnly && !(offering.garageOnly && d.fleet.vehicle_count === 0 && offering.driverCount === 0);
  const live = d.tiles.on_hire.live_vehicle_count;

  const view: TodayViewProps = {
    heading: d.greeting.first_name ? `${greeting()}, ${d.greeting.first_name}` : "Today",
    dateLine: utcDay(today, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    money: sellerOnly
      ? null
      : {
          nextPayoutCents: d.tiles.awaiting_payout.amount.amount,
          nextPayoutDay: d.tiles.awaiting_payout.date ? utcDay(d.tiles.awaiting_payout.date, { weekday: "short", day: "numeric", month: "short" }) : null,
          paidThisMonthCents: d.tiles.paid_this_month.amount.amount,
          paidLastMonthCents: d.tiles.paid_this_month.previous_month_amount.amount,
        },
    months: sellerOnly
      ? null
      : {
          enough: d.earnings.months_with_data >= CHART_MONTHS,
          series: d.earnings.series.map((m) => ({
            heading: utcDay(`${m.month}-01`, { month: "long", year: "numeric" }),
            axis: utcDay(`${m.month}-01`, { month: "short" }),
            cents: m.net.amount,
            current: m.current,
          })),
        },
    hires: hiresOut
      ? { onHire: d.greeting.on_hire_count, under: offering.driverOnly ? "Right now" : `${live} live ${live === 1 ? offering.fleet.one : offering.fleet.many}` }
      : null,
    forSale: salesCounts ? salesCounts.live : null,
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
    waiting,
    fixes,
    week: hiresOut
      ? {
          count: d.week_bookings.booking_count,
          rows: d.week_bookings.bookings.map((b) => ({
            id: b.id,
            what: clean(b.vehicle_id ? `${b.vehicle_label}, ${b.vehicle_registration}` : b.vehicle_label),
            who: b.hirer_name,
            when: dateSpan(b.pickup_at, b.dropoff_at),
            status: bookingStatus(b.status),
            netCents: b.merchant_net.amount,
          })),
        }
      : null,
    latest: d.activity.map((a) => ({ id: a.id, title: clean(a.title).trim(), when: noticeWhen(a.occurred_at), to: a.cta_href ?? "/notifications", unread: !a.read })),
    driverOnly: offering.driverOnly,
  };

  return (
    <>
      {!online && <p className="m-0 mb-4 rounded-xl bg-status-pending-tint px-4 py-3 text-[14px] font-medium text-status-pending-text" role="status">You're offline. This is what we last saw.</p>}
      <TodayView {...view} />
    </>
  );
}
