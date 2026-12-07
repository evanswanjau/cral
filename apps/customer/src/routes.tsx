import { lazy } from "react";
import { Navigate, type RouteObject } from "react-router-dom";
import { SiteShell } from "./components/site/SiteShell.js";
import { Home } from "./pages/Home.js";
import { HireRedirect } from "./components/routing/HireRedirect.js";
import { LegacyBrowseRedirect } from "./components/routing/LegacyBrowseRedirect.js";
import { LegacyBookRedirect } from "./components/routing/LegacyBookRedirect.js";
import { RequireAuth } from "./components/RequireAuth.js";
import { LaunchGate } from "./components/routing/LaunchGate.js";
import { gatedService } from "./lib/service-routes.js";

// Every page but Home loads on demand (R1, docs/plans/redesign.md), the
// merchant app's pattern. SiteShell wraps its outlet in Suspense; the four
// full-page auth screens sit outside it (App.tsx's Suspense). The redirects
// and RequireAuth stay eager: a few lines each, not worth a round trip.
const HireSearch = lazy(() => import("./pages/hire/HireSearch.js").then((m) => ({ default: m.HireSearch })));
const TowingHome = lazy(() => import("./pages/towing/TowingHome.js").then((m) => ({ default: m.TowingHome })));
const Drivers = lazy(() => import("./pages/Drivers.js").then((m) => ({ default: m.Drivers })));
const DriverBook = lazy(() => import("./pages/DriverBook.js").then((m) => ({ default: m.DriverBook })));
const CarDetail = lazy(() => import("./pages/CarDetail.js").then((m) => ({ default: m.CarDetail })));
const Booking = lazy(() => import("./pages/Booking.js").then((m) => ({ default: m.Booking })));
const Documents = lazy(() => import("./pages/Documents.js").then((m) => ({ default: m.Documents })));
const Trips = lazy(() => import("./pages/Trips.js").then((m) => ({ default: m.Trips })));
const TripDetail = lazy(() => import("./pages/TripDetail.js").then((m) => ({ default: m.TripDetail })));
const Notifications = lazy(() => import("./pages/Notifications.js").then((m) => ({ default: m.Notifications })));
const HowItWorks = lazy(() => import("./pages/HowItWorks.js").then((m) => ({ default: m.HowItWorks })));
const HowWeProtectYou = lazy(() => import("./pages/HowWeProtectYou.js").then((m) => ({ default: m.HowWeProtectYou })));
const Corporate = lazy(() => import("./pages/Corporate.js").then((m) => ({ default: m.Corporate })));
const About = lazy(() => import("./pages/About.js").then((m) => ({ default: m.About })));
const Help = lazy(() => import("./pages/Help.js").then((m) => ({ default: m.Help })));
const Contact = lazy(() => import("./pages/Contact.js").then((m) => ({ default: m.Contact })));
const Legal = lazy(() => import("./pages/Legal.js").then((m) => ({ default: m.Legal })));
const SignIn = lazy(() => import("./pages/SignIn.js").then((m) => ({ default: m.SignIn })));
const CreateAccount = lazy(() => import("./pages/CreateAccount.js").then((m) => ({ default: m.CreateAccount })));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword.js").then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import("./pages/ResetPassword.js").then((m) => ({ default: m.ResetPassword })));
const Sessions = lazy(() => import("./pages/Sessions.js").then((m) => ({ default: m.Sessions })));
const GarageHome = lazy(() => import("./pages/garage/GarageHome.js").then((m) => ({ default: m.GarageHome })));
const GarageRequestPage = lazy(() => import("./pages/garage/GarageRequestPage.js").then((m) => ({ default: m.GarageRequestPage })));
const GarageOrderPage = lazy(() => import("./pages/garage/GarageOrderPage.js").then((m) => ({ default: m.GarageOrderPage })));
const MyParts = lazy(() => import("./pages/parts/MyParts.js").then((m) => ({ default: m.MyParts })));
const MyViewings = lazy(() => import("./pages/buy/MyViewings.js").then((m) => ({ default: m.MyViewings })));
const PartsShop = lazy(() => import("./pages/parts/PartsShop.js").then((m) => ({ default: m.PartsShop })));
const ProductPage = lazy(() => import("./pages/parts/ProductPage.js").then((m) => ({ default: m.ProductPage })));
const Cart = lazy(() => import("./pages/parts/Cart.js").then((m) => ({ default: m.Cart })));
const Checkout = lazy(() => import("./pages/parts/Checkout.js").then((m) => ({ default: m.Checkout })));
const StoreOrderPage = lazy(() => import("./pages/parts/StoreOrderPage.js").then((m) => ({ default: m.StoreOrderPage })));
const StoreOrders = lazy(() => import("./pages/parts/StoreOrderPage.js").then((m) => ({ default: m.StoreOrders })));
const CarServiceRecord = lazy(() => import("./pages/CarServiceRecord.js").then((m) => ({ default: m.CarServiceRecord })));
const MyCars = lazy(() => import("./pages/MyCars.js").then((m) => ({ default: m.MyCars })));
const BuySearch = lazy(() => import("./pages/buy/BuySearch.js").then((m) => ({ default: m.BuySearch })));
const StopMessages = lazy(() => import("./pages/StopMessages.js").then((m) => ({ default: m.StopMessages })));
const BuyCar = lazy(() => import("./pages/buy/BuyCar.js").then((m) => ({ default: m.BuyCar })));

/**
 * The customer route table, moved out of App.tsx unchanged (UI1a) so
 * `tools/check-links.mjs` and later sub-site PRs read one file.
 */
/**
 * Route map. Everything but the four auth screens sits under `SiteShell`
 * (masthead + footer), including the auth-gated pages.
 * `RequireAuth` preserves the path it interrupted.
 *
 * The seven marketing pages are real now (C9) - see each page's own
 * comment on where its copy came from (not a canvas file; none was
 * reachable this session). "List your car" is not one of these pages -
 * every such link hands off straight to the merchant app's own landing
 * page (`lib/merchant-app.ts#merchantLandingUrl`), where listing a car
 * has always actually lived, rather than to an explainer page of its own.
 *
 * C8 (bookings, handover status, notifications, account) is also real now,
 * same not-pulled-from-canvas footing - `/bookings/:id` shows the handover's
 * *state* (a code is on its way / pickup or return is done), never the
 * code itself (only its hash exists server-side; the real code only ever
 * goes out by email). `/notifications` is a renter's own feed off
 * Migration B (`notifications.user_id`) - see docs/plans/customer-portal.md.
 * `Cruz Customer Portal.dc.html` (trips/account's own canvas file) still
 * hasn't been pulled this session; swap this for its copy once it is.
 */
/**
 * A garage, parts or towing page, behind the launch switch exactly when
 * `lib/service-routes.ts` says so (R2); tested in `service-routes.test.ts`.
 * The path stays a literal in each route: `tools/check-links.mjs` reads it.
 */
function gate(path: string, element: JSX.Element): JSX.Element {
  const service = gatedService(path);
  return service ? <LaunchGate service={service}>{element}</LaunchGate> : element;
}

export const routes: RouteObject[] = [
  {
    element: <SiteShell />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/browse", element: <LegacyBrowseRedirect /> },
      // Cars for sale (Phase 6 CS3b): public, live listings only.
      { path: "/buy", element: <BuySearch /> },
      { path: "/buy/:id", element: <BuyCar /> },
      // One hire search (PR H4): `/hire` and `?type=cars|trucks|machinery`.
      // The old landing and search addresses redirect, query kept;
      // detail and booking paths below did not move.
      { path: "/hire", element: <HireSearch /> },
      { path: "/cars", element: <HireRedirect type="cars" /> },
      { path: "/cars/search", element: <HireRedirect type="cars" /> },
      { path: "/trucks", element: <HireRedirect type="trucks" /> },
      { path: "/trucks/search", element: <HireRedirect type="trucks" /> },
      { path: "/machinery", element: <HireRedirect type="machinery" /> },
      { path: "/machinery/search", element: <HireRedirect type="machinery" /> },
      // `/trucks/:id` is CarDetail with the route-first TruckRequestPanel,
      // and `/trucks/:id/request` is the same Booking flow; each forwards
      // to the other path when the listing isn't (or is) a truck.
      { path: "/trucks/:id", element: <CarDetail /> },
      { path: "/trucks/:id/request", element: <Booking /> },
      // Machinery detail and booking are CarDetail and Booking, which
      // forward a listing to its own path.
      { path: "/machinery/:id", element: <CarDetail /> },
      { path: "/machinery/:id/book", element: <Booking /> },
      // Garage, parts and towing browse pages sit behind the launch switch
      // (R2, LaunchGate): Coming soon while off. The customer's own
      // requests and orders, and `/checkout` (a payment in progress lives
      // in its state), are never gated; the API closes new ones itself.
      // `/services` meant garage services; it goes to `/garage` now that
      // garage is live (GS4). `/parts` is the parts store since PT6 (the
      // PT2 landing follows its results), with category and product pages
      // and the cart, all public; checkout signs in.
      { path: "/parts", element: gate("/parts", <PartsShop />) },
      { path: "/parts/c/:slug", element: gate("/parts/c/:slug", <PartsShop />) },
      { path: "/parts/p/:id", element: gate("/parts/p/:id", <ProductPage />) },
      { path: "/cart", element: gate("/cart", <Cart />) },
      { path: "/services", element: <Navigate to="/garage" replace /> },
      { path: "/cars/:id", element: <CarDetail /> },
      // Not behind RequireAuth: see the note on the booking route below.
      { path: "/cars/:id/book", element: <Booking /> },
      // Drivers and towing (UI3): public, like the other sub-sites. Only
      // sending a request asks for an account; `GET /catalog/drivers/:id`
      // never needed one. `/services/towing` redirects forever: the quote
      // email's "View request" button pointed there.
      { path: "/drivers", element: <Drivers /> },
      { path: "/drivers/:id", element: <DriverBook /> },
      { path: "/towing", element: gate("/towing", <TowingHome />) },
      // Garage services (Phase 4): public like towing. A live sub-site
      // since GS4 (tab, door, footer, sitemap).
      { path: "/garage", element: gate("/garage", <GarageHome />) },
      { path: "/services/towing", element: <Navigate to="/towing" replace /> },
      { path: "/how-it-works", element: <HowItWorks /> },
      { path: "/how-we-protect-you", element: <HowWeProtectYou /> },
      { path: "/corporate", element: <Corporate /> },
      { path: "/about", element: <About /> },
      { path: "/help", element: <Help /> },
      { path: "/contact", element: <Contact /> },
      { path: "/legal", element: <Legal /> },
      // The opt-out link in every "Notify me" message (R3).
      { path: "/stop/:token", element: <StopMessages /> },
      // Not behind RequireAuth: a signed-out visitor lands here straight
      // from "Request these dates" and signs up inline as part of sending
      // the request - see Booking.tsx.
      { path: "/book/:id", element: <LegacyBookRedirect /> },

      {
        element: <RequireAuth />,
        children: [
          { path: "/documents", element: <Documents /> },
          { path: "/bookings", element: <Trips /> },
          { path: "/bookings/:id", element: <TripDetail /> },
          { path: "/notifications", element: <Notifications /> },
          { path: "/account", element: <Sessions /> },
          { path: "/my-cars", element: <MyCars /> },
          { path: "/my-cars/:id", element: <CarServiceRecord /> },
          { path: "/garage/requests/:id", element: <GarageRequestPage /> },
          { path: "/garage/orders/:id", element: <GarageOrderPage /> },
          // Spare parts (PT1): the request form and list, behind sign-in.
          // The public `/parts` landing (PT2) leads here.
          { path: "/my-parts", element: <MyParts /> },
          // The parts store (PT7): checkout and the orders it creates.
          { path: "/checkout", element: <Checkout /> },
          { path: "/parts-orders", element: <StoreOrders /> },
          { path: "/parts-orders/:id", element: <StoreOrderPage /> },
          // Cars for sale (CS3c): the buyer's viewing requests.
          { path: "/viewings", element: <MyViewings /> },
        ],
      },
    ],
  },
  // The auth screens are full-page, outside SiteShell: brand panel on the
  // left, form on the right - the merchant portal's layout (owner's call,
  // 2026-09-24). `?next=` carries the interrupted path through them.
  { path: "/sign-in", element: <SignIn /> },
  { path: "/create-account", element: <CreateAccount /> },
  { path: "/forgot-password", element: <ForgotPassword /> },
  { path: "/reset-password", element: <ResetPassword /> },
];
