import { Suspense, useState, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { loadDraftFromServer } from "../lib/onboarding-draft.js";
import { getMe } from "../lib/auth-api.js";
import { AppHeader } from "../components/portal/AppHeader.js";
import { AppNav } from "../components/portal/AppNav.js";
import { useOffering } from "../lib/use-offering.js";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastProvider } from "../components/portal/Toast.js";
import { ErrorBoundary } from "../components/ErrorBoundary.js";
import { useBookingList } from "../lib/bookings-api.js";
import { useDriverList } from "../lib/drivers-api.js";
import { useNotificationUnread } from "../lib/notifications-api.js";
import { useProfile } from "../lib/settings-api.js";
import { useGarageRequests } from "../lib/garage-api.js";
import { useGarageOrders } from "../lib/garage-orders-api.js";
import { useShopOrders } from "../lib/parts-products-api.js";

/** The side menu folded to icons, remembered on this device. */
const COLLAPSE_KEY = "cral.merchant.menu-collapsed";

/**
 * The portal frame, the admin Portal's: side menu, top bar, page (`.mp-*`
 * in index.css). Under 900px the side menu gives way to bottom tabs.
 */
export function AppLayout(): ReactNode {
  // Shares the ["onboarding"] cache key with RequireOnboarding/Onboarding - 
  // by the time AppLayout mounts, onboarding is already submitted, so this
  // is just reading the merchant's name/company for the header chip.
  const { data: draft } = useQuery({ queryKey: ["onboarding"], queryFn: loadDraftFromServer });
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: getMe });
  const { data: bookings } = useBookingList("all");
  const { data: drivers } = useDriverList();
  const { data: notificationUnread } = useNotificationUnread();
  const { pathname } = useLocation();
  const { data: profile } = useProfile();
  const offering = useOffering();
  const { data: garageRequests } = useGarageRequests("to_quote", offering.showPremises);
  const { data: garageJobs } = useGarageOrders("active", offering.showPremises);
  const { data: partsOrders } = useShopOrders("to_send", Boolean(offering.showProducts));

  const [rail, setRail] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  const toggleRail = () =>
    setRail((r) => {
      localStorage.setItem(COLLAPSE_KEY, r ? "0" : "1");
      return !r;
    });

  const name = [draft?.firstName, draft?.surname].filter(Boolean).join(" ");
  const company = draft?.ownerType === "company" ? draft.companyName || null : null;

  return (
    <ToastProvider>
      <div className={rail ? "mp-shell is-collapsed" : "mp-shell"}>
        <AppNav
          ready={offering.ready}
          name={name || me?.email || "Your account"}
          company={company}
          rail={rail}
          onToggleRail={toggleRail}
          input={offering}
          counts={{
            driverActionCount: drivers?.counts.needs_action ?? 0,
            bookingCount: bookings?.counts.all ?? 0,
            bookingRequestCount: bookings?.counts.requests ?? 0,
            notificationUnread: notificationUnread ?? 0,
            premisesActionCount: offering.premisesActionCount,
            saleActionCount: offering.saleActionCount,
            productActionCount: offering.productActionCount,
            partsOrderCount: partsOrders?.counts.to_send ?? 0,
            quoteRequestCount: garageRequests?.counts.to_quote ?? 0,
            garageJobCount: garageJobs?.counts.to_start ?? 0,
          }}
        />
        <div className="mp-frame">
          <AppHeader
            name={name}
            company={company}
            email={me?.email ?? ""}
            approved={Boolean(profile?.approved_at)}
            rating={profile?.merchant_rating ?? null}
            unread={notificationUnread ?? 0}
          />
          <main className="mp-main">
            {/* Scoped to the page, not the shell - a screen that throws
                leaves the nav standing so the merchant can go somewhere
                else. Keyed on the path so navigating away clears it. */}
            <ErrorBoundary resetKey={pathname} compact>
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}

function PageLoading(): JSX.Element {
  return (
    <div className="grid gap-5" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-[320px] rounded-2xl" />
    </div>
  );
}
