import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { apiGet } from "./api.js";

/** Integer cents (CLAUDE.md); format with `kesFigure`, never divide here. */
export interface Money {
  amount: number;
  currency: string;
}

/** `openapi/admin-dashboard.yaml` (2026-12-17). Every section is optional: it comes back only when the viewer can open its pages. */

export type PeriodKey = "today" | "yesterday" | "week" | "last_week" | "last_week_so_far";

/** How far back the charts go. */
export const CHART_DAY_CHOICES = [7, 14, 30] as const;
export type ChartDays = (typeof CHART_DAY_CHOICES)[number];
export type Periods<T> = Record<PeriodKey, T>;

export interface BookingCounts {
  requested: number;
  confirmed: number;
  picked_up: number;
  returned: number;
  cancelled: number;
}

export interface ServiceCounts {
  requested: number;
  done: number;
}

export interface MoneyCounts {
  taken: Money;
  fee: Money;
  payouts_cut: { count: number; net: Money };
  payouts_sent: { count: number; net: Money };
}

export interface DueHandover {
  booking_id: string;
  ref: string;
  kind: "pickup" | "return";
  at: string;
  overdue: boolean;
  renter_name: string;
  subject: string;
  place: string;
}

export interface FlaggedBooking {
  booking_id: string;
  ref: string;
  status: string;
  reason: string;
  flagged_at: string;
  flagged_by: string;
}

export interface WaitingRun {
  id: string;
  ref: string;
  status: "scheduled" | "failed";
  run_date: string;
  net: Money;
  merchant_name: string;
  created_at: string;
}

export interface AdminDashboard {
  generated_at: string;
  today: string;
  week_from: string;
  chart_days: ChartDays;
  bookings?: {
    numbers: Periods<BookingCounts>;
    per_day: Array<{ day: string; requested: number; confirmed: number }>;
    due: { items: DueHandover[]; total: number; overdue: number; upcoming: number };
    flagged: { items: FlaggedBooking[]; total: number };
  };
  services?: { numbers: Periods<ServiceCounts> };
  money?: { numbers: Periods<MoneyCounts>; per_day: Array<{ day: string; taken: Money; fee: Money }>; runs_waiting: { total: number; net: Money; items: WaitingRun[] } };
  signups?: {
    merchants?: { total: number; items: Array<{ id: string; name: string; submitted: boolean; created_at: string }> };
    renters?: { total: number; items: Array<{ user_id: string; name: string; created_at: string }> };
  };
}

export function fetchDashboard(days: ChartDays): Promise<AdminDashboard> {
  return apiGet<AdminDashboard>(`/admin/dashboard?days=${days}`);
}

/**
 * Fetched when the page opens and on window focus; no polling (every admin
 * call bumps the session's idle clock, so a poll would keep an idle
 * console signed in). The page's Refresh button refetches by hand.
 */
export function useDashboard(days: ChartDays) {
  return useQuery({
    queryKey: ["admin", "dashboard", days],
    queryFn: () => fetchDashboard(days),
    // Switching the period keeps the page on screen while the new answer loads.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    refetchOnMount: "always",
    // One retry, then the page says what didn't load instead of a skeleton.
    retry: 1,
  });
}
