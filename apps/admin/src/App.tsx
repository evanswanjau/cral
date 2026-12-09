import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout.js";
import { RequireAdmin } from "./components/RequireAdmin.js";
import { SignIn } from "./pages/SignIn.js";
import { Placeholder } from "./pages/Placeholder.js";
import { Inbox } from "./pages/Inbox.js";
import { LEGACY_REDIRECTS } from "./lib/legacy-routes.js";
import { Queue } from "./pages/vehicles/Queue.js";
import { Case } from "./pages/vehicles/Case.js";
import { Queue as DriversQueue } from "./pages/drivers/Queue.js";
import { Case as DriverCase } from "./pages/drivers/Case.js";
import { Queue as OutletsQueue } from "./pages/outlets/Queue.js";
import { Case as OutletCase } from "./pages/outlets/Case.js";
import { Queue as SalesQueue } from "./pages/sales/Queue.js";
import { Case as SaleCase } from "./pages/sales/Case.js";
import { Reports as SaleReports } from "./pages/sales/Reports.js";
import { Viewings as SaleViewings } from "./pages/sales/Viewings.js";
import { Disputes as SaleDisputes } from "./pages/sales/Disputes.js";
import { SalesMoney as SaleMoney } from "./pages/sales/Money.js";
import { Queue as PartsQueue } from "./pages/parts/Queue.js";
import { Case as PartsCase } from "./pages/parts/Case.js";
import { Reports as PartsReports } from "./pages/parts/Reports.js";
import { ReviewsAdmin as PartsReviews } from "./pages/parts/ReviewsAdmin.js";
import { Queue as StoreOrdersQueue } from "./pages/parts-orders/Queue.js";
import { Case as StoreOrderCase } from "./pages/parts-orders/Case.js";
import { Merchants } from "./pages/Merchants.js";
import { MerchantFile } from "./pages/MerchantFile.js";
import { Renters } from "./pages/Renters.js";
import { RenterFile } from "./pages/RenterFile.js";
import { Bookings } from "./pages/Bookings.js";
import { BookingDetail } from "./pages/BookingDetail.js";
import { Settings } from "./pages/Settings.js";
import { Communications } from "./pages/Communications.js";
import { Queue as ServicesQueue } from "./pages/services/Queue.js";
import { Case as ServiceCase } from "./pages/services/Case.js";
import { Queue as GarageOrdersQueue } from "./pages/garage-orders/Queue.js";
import { Case as GarageOrderCase } from "./pages/garage-orders/Case.js";
import { Queue as PayoutsQueue } from "./pages/payouts/Queue.js";
import { Run as PayoutRun } from "./pages/payouts/Run.js";
import { MyMerchants } from "./pages/agents/MyMerchants.js";
import { AddMerchant } from "./pages/agents/AddMerchant.js";

/**
 * Vehicle review, the Merchants lens, the Renters queue, the Bookings
 * directory, Settings (with its Team tab), and Communications are built;
 * the Inbox replaced the Dashboard (O1); Invoicing and Disputes
 * land as later slices. Those routes still resolve to a
 * placeholder — so a direct URL or a profile-menu link doesn't 404 — but
 * `SideNav` only lists what's built, and `/` lands on the first page the
 * person can open (R6). `/team` redirects into `/settings?tab=team` for the bookmark that
 * briefly existed while Team was its own top-level route.
 */
const router = createBrowserRouter([
  { path: "/sign-in", element: <SignIn /> },
  {
    element: <RequireAdmin />,
    children: [
      {
        path: "/",
        element: <AppLayout />,
        children: [
          // `/` lands on the Inbox (a sales agent on My merchants): AppLayout
          // decides, since it knows the role (R6, O1).
          { index: true, element: null },
          { path: "inbox", element: <Inbox /> },
          // The Inbox replaced the Dashboard (O1) and Team moved into
          // Settings; old bookmarks land on the new page.
          ...LEGACY_REDIRECTS.map(({ path, to }) => ({ path, element: <Navigate to={to} replace /> })),
          { path: "vehicles", element: <Queue /> },
          { path: "vehicles/:vehicleId", element: <Case /> },
          { path: "drivers", element: <DriversQueue /> },
          { path: "drivers/:driverId", element: <DriverCase /> },
          { path: "outlets", element: <OutletsQueue /> },
          { path: "outlets/:outletId", element: <OutletCase /> },
          { path: "sales", element: <SalesQueue /> },
          { path: "sales/reports", element: <SaleReports /> },
          { path: "sales/viewings", element: <SaleViewings /> },
          { path: "sales/disputes", element: <SaleDisputes /> },
          { path: "sales/money", element: <SaleMoney /> },
          { path: "sales/:listingId", element: <SaleCase /> },
          { path: "parts", element: <PartsQueue /> },
          { path: "parts/reports", element: <PartsReports /> },
          { path: "parts/reviews", element: <PartsReviews /> },
          { path: "parts/:productId", element: <PartsCase /> },
          { path: "parts-orders", element: <StoreOrdersQueue /> },
          { path: "parts-orders/:id", element: <StoreOrderCase /> },
          { path: "merchants", element: <Merchants /> },
          { path: "merchants/:merchantId", element: <MerchantFile /> },
          { path: "renters", element: <Renters /> },
          { path: "renters/:userId", element: <RenterFile /> },
          { path: "bookings", element: <Bookings /> },
          { path: "bookings/:id", element: <BookingDetail /> },
          { path: "services", element: <ServicesQueue /> },
          { path: "services/:id", element: <ServiceCase /> },
          { path: "garage-orders", element: <GarageOrdersQueue /> },
          { path: "garage-orders/:id", element: <GarageOrderCase /> },
          { path: "payouts", element: <PayoutsQueue /> },
          { path: "payouts/:id", element: <PayoutRun /> },
          // A sales agent's whole console (`AppLayout` keeps them here).
          { path: "my-merchants", element: <MyMerchants /> },
          { path: "my-merchants/new", element: <AddMerchant /> },
          { path: "invoicing", element: <Placeholder title="Invoicing" /> },
          { path: "disputes", element: <Placeholder title="Disputes" /> },
          { path: "communications", element: <Communications /> },
          { path: "communications/templates", element: <Communications /> },
          { path: "communications/logs", element: <Communications /> },
          { path: "settings", element: <Settings /> },
          { path: "settings/notifications", element: <Placeholder title="Notification preferences" /> },
          { path: "profile", element: <Placeholder title="Your profile" /> },
        ],
      },
    ],
  },
]);

export function App(): JSX.Element {
  return <RouterProvider router={router} />;
}
