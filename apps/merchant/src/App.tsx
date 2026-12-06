import { lazy } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout.js";
import { RequireAuth } from "./components/RequireAuth.js";
import { RequireOnboarding } from "./components/RequireOnboarding.js";
import { Onboarding } from "./pages/Onboarding.js";
import { SignIn } from "./pages/SignIn.js";
import { CreateAccount } from "./pages/CreateAccount.js";
import { ForgotPassword } from "./pages/ForgotPassword.js";
import { ResetPassword } from "./pages/ResetPassword.js";
import { JoinPage } from "./pages/join/JoinPage.js";
import { GarageJoinPage } from "./pages/join/GarageJoinPage.js";
import { PartsJoinPage } from "./pages/join/PartsJoinPage.js";
import { LaunchedOnly } from "./components/routing/LaunchedOnly.js";
import { Assist } from "./pages/Assist.js";
import { rememberAgentCode } from "./lib/agent-link.js";

// The portal's screens load on first visit (review #20: the app was one
// ~1MB chunk). Sign-in, sign-up, onboarding and the public pages stay in
// the first load. AppLayout wraps its outlet in Suspense.
const Dashboard = lazy(() => import("./pages/Dashboard.js").then((m) => ({ default: m.Dashboard })));
const VehicleList = lazy(() => import("./pages/VehicleList.js").then((m) => ({ default: m.VehicleList })));
const VehicleDetail = lazy(() => import("./pages/VehicleDetail.js").then((m) => ({ default: m.VehicleDetail })));
const AddVehicle = lazy(() => import("./pages/AddVehicle.js").then((m) => ({ default: m.AddVehicle })));
const DriverList = lazy(() => import("./pages/DriverList.js").then((m) => ({ default: m.DriverList })));
const DriverDetail = lazy(() => import("./pages/DriverDetail.js").then((m) => ({ default: m.DriverDetail })));
const AddDriver = lazy(() => import("./pages/AddDriver.js").then((m) => ({ default: m.AddDriver })));
const PremisesList = lazy(() => import("./pages/PremisesList.js").then((m) => ({ default: m.PremisesList })));
const PremisesDetail = lazy(() => import("./pages/PremisesDetail.js").then((m) => ({ default: m.PremisesDetail })));
const AddPremises = lazy(() => import("./pages/AddPremises.js").then((m) => ({ default: m.AddPremises })));
const SaleList = lazy(() => import("./pages/SaleList.js").then((m) => ({ default: m.SaleList })));
const SaleDetail = lazy(() => import("./pages/SaleDetail.js").then((m) => ({ default: m.SaleDetail })));
const SaleFees = lazy(() => import("./pages/SaleFees.js").then((m) => ({ default: m.SaleFees })));
const ProductList = lazy(() => import("./pages/ProductList.js").then((m) => ({ default: m.ProductList })));
const AddProduct = lazy(() => import("./pages/AddProduct.js").then((m) => ({ default: m.AddProduct })));
const ProductDetail = lazy(() => import("./pages/ProductDetail.js").then((m) => ({ default: m.ProductDetail })));
const PartsOrderDetail = lazy(() => import("./pages/PartsOrders.js").then((m) => ({ default: m.PartsOrderDetail })));
const PartsOrderList = lazy(() => import("./pages/PartsOrders.js").then((m) => ({ default: m.PartsOrderList })));
const ImportProducts = lazy(() => import("./pages/ImportProducts.js").then((m) => ({ default: m.ImportProducts })));
const AddSaleListing = lazy(() => import("./pages/AddSaleListing.js").then((m) => ({ default: m.AddSaleListing })));
const GarageRequestList = lazy(() => import("./pages/GarageRequestList.js").then((m) => ({ default: m.GarageRequestList })));
const GarageRequestDetail = lazy(() => import("./pages/GarageRequestDetail.js").then((m) => ({ default: m.GarageRequestDetail })));
const GarageOrderList = lazy(() => import("./pages/GarageOrderList.js").then((m) => ({ default: m.GarageOrderList })));
const GarageOrderDetail = lazy(() => import("./pages/GarageOrderDetail.js").then((m) => ({ default: m.GarageOrderDetail })));
const BookingList = lazy(() => import("./pages/BookingList.js").then((m) => ({ default: m.BookingList })));
const BookingDetail = lazy(() => import("./pages/BookingDetail.js").then((m) => ({ default: m.BookingDetail })));
const PayoutList = lazy(() => import("./pages/PayoutList.js").then((m) => ({ default: m.PayoutList })));
const PayoutDetail = lazy(() => import("./pages/PayoutDetail.js").then((m) => ({ default: m.PayoutDetail })));
const Notifications = lazy(() => import("./pages/Notifications.js").then((m) => ({ default: m.Notifications })));
const Settings = lazy(() => import("./pages/Settings.js").then((m) => ({ default: m.Settings })));

// A sales agent's sign-up link (`/join?a=<code>`, PR AG2) can land on any
// page, so the code is kept before routing, whatever the path.
rememberAgentCode(new URLSearchParams(window.location.search).get("a"));

const router = createBrowserRouter([
  { path: "/sign-in", element: <SignIn /> },
  { path: "/create-account", element: <CreateAccount /> },
  { path: "/forgot-password", element: <ForgotPassword /> },
  { path: "/reset-password", element: <ResetPassword /> },
  // Supplier pages, public like the landing at `/` (UI4).
  // Garages (GS4) have their own page: no vehicle, no per-day estimator.
  // Both behind the launch switch (R2): the landing page while off.
  { path: "/join/garages", element: <LaunchedOnly service="garage"><GarageJoinPage /></LaunchedOnly> },
  { path: "/join/parts", element: <LaunchedOnly service="parts"><PartsJoinPage /></LaunchedOnly> },
  { path: "/join/:type", element: <JoinPage /> },
  // A sales agent's assist session lands here from CRAL Ops (PR AG3).
  { path: "/assist", element: <Assist /> },
  // An agent's personal link. The code is already kept above; the landing
  // shows every way to earn.
  { path: "/join", element: <Navigate to="/" replace /> },
  {
    element: <RequireAuth />,
    children: [
      // Standalone, not nested in AppLayout's nav shell - onboarding is a
      // focused first step, not part of the main dashboard.
      { path: "/onboarding", element: <Onboarding /> },
      {
        // The portal is gated on a finished onboarding - no vehicle, no
        // portal; you get returned to the step you stopped at.
        element: <RequireOnboarding />,
        children: [
          {
            path: "/",
            element: <AppLayout />,
            children: [
              { index: true, element: <Dashboard /> },
              { path: "vehicles", element: <VehicleList /> },
              { path: "vehicles/new", element: <AddVehicle /> },
              { path: "vehicles/:vehicleId", element: <VehicleDetail /> },
              { path: "drivers", element: <DriverList /> },
              { path: "drivers/new", element: <AddDriver /> },
              { path: "drivers/:driverId", element: <DriverDetail /> },
              { path: "premises", element: <PremisesList /> },
              { path: "premises/new", element: <AddPremises /> },
              { path: "premises/:outletId", element: <PremisesDetail /> },
              { path: "sales", element: <SaleList /> },
              { path: "sales/new", element: <AddSaleListing /> },
              { path: "sales/fees", element: <SaleFees /> },
              { path: "sales/:listingId", element: <SaleDetail /> },
              { path: "products", element: <ProductList /> },
              { path: "products/new", element: <AddProduct /> },
              { path: "products/import", element: <ImportProducts /> },
              { path: "products/:productId", element: <ProductDetail /> },
              { path: "parts-orders", element: <PartsOrderList /> },
              { path: "parts-orders/:orderId", element: <PartsOrderDetail /> },
              { path: "garage/requests", element: <GarageRequestList /> },
              { path: "garage/requests/:requestId", element: <GarageRequestDetail /> },
              { path: "garage/orders", element: <GarageOrderList /> },
              { path: "garage/orders/:orderId", element: <GarageOrderDetail /> },
              { path: "bookings", element: <BookingList /> },
              { path: "bookings/:bookingId", element: <BookingDetail /> },
              { path: "payouts", element: <PayoutList /> },
              { path: "payouts/:payoutRunId", element: <PayoutDetail /> },
              { path: "notifications", element: <Notifications /> },
              { path: "settings", element: <Settings /> },
              // The two slices that shipped before the shell keep working.
              { path: "settings/security", element: <Navigate to="/settings?tab=security" replace /> },
              {
                path: "settings/notifications",
                element: <Navigate to="/settings?tab=notifications" replace />,
              },
            ],
          },
        ],
      },
    ],
  },
]);

export function App(): JSX.Element {
  return <RouterProvider router={router} />;
}
