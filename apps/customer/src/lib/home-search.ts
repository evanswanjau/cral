import type { IconName } from "@cral/ui/v2";
import { sellYourCarHref } from "./merchant-app.js";

/**
 * The Home search hero's six service tabs (Phase 7 C1), from the approved
 * R5 preview (`packages/ui/preview/screens/Home.tsx`). Each tab lists its
 * fields by key: a key two tabs share (`where`, `from`, `until`) is the
 * same field, so switching between them keeps its value and it doesn't
 * animate - only the fields that change slide in.
 *
 * Where the preview's fields didn't match what the search pages read, the
 * search pages win (docs/superpowers/plans/2026-12-07-c1-home-search.md,
 * "Decisions"): "Where" is a county, trucks take no date, machinery takes
 * a window, and drivers' "For" becomes the end date.
 */

export type HomeService = "cars" | "trucks" | "machinery" | "drivers" | "buy" | "sell";
export type FieldKey = "where" | "from" | "until" | "pickup" | "drop" | "machine" | "days" | "make" | "budget";
export type HomeValues = Partial<Record<FieldKey, string>>;

export interface HomeServiceSpec {
  tab: string;
  icon: IconName;
  lead: string;
  word: string;
  cta: string;
  fields: FieldKey[];
}

export const HOME_SERVICES: Record<HomeService, HomeServiceSpec> = {
  cars: { tab: "Cars", icon: "car", lead: "Hire a", word: "car", cta: "Search cars", fields: ["where", "from", "until"] },
  trucks: { tab: "Trucks", icon: "truck", lead: "Hire a", word: "truck", cta: "Get truck quotes", fields: ["pickup", "drop"] },
  machinery: {
    tab: "Machinery",
    icon: "machinery",
    lead: "Hire a",
    word: "machine",
    cta: "Search machinery",
    fields: ["where", "machine", "from", "until"],
  },
  drivers: { tab: "Drivers", icon: "driver", lead: "Hire a", word: "driver", cta: "Find drivers", fields: ["where", "from", "days"] },
  buy: { tab: "Buy a car", icon: "tag", lead: "Buy a", word: "car", cta: "See cars for sale", fields: ["make", "budget"] },
  sell: { tab: "Sell your car", icon: "key", lead: "Sell your", word: "car", cta: "List your car", fields: [] },
};

export const HOME_ORDER: HomeService[] = ["cars", "trucks", "machinery", "drivers", "buy", "sell"];

/** Drivers' "For", from the preview. */
export const DAYS_OPTIONS = [
  { value: "1", label: "1 day" },
  { value: "3", label: "3 days" },
  { value: "7", label: "A week" },
];

/** `YYYY-MM-DD` plus `n` days, in UTC so no time zone moves the day. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function build(path: string, pairs: Array<[string, string | undefined]>): string {
  const q = new URLSearchParams();
  for (const [k, v] of pairs) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/**
 * Where a tab's Search goes, with the keys that page reads. Empty values
 * are left out, and a date is only sent as a pair (the catalog answers a
 * lone date with a 422).
 */
export function homeSearchHref(svc: HomeService, v: HomeValues): string {
  const window = v.from && v.until ? { from: v.from, to: v.until } : { from: undefined, to: undefined };
  switch (svc) {
    case "cars":
      return build("/hire", [["type", "cars"], ["county", v.where], ["from", window.from], ["to", window.to]]);
    case "trucks":
      return build("/hire", [["type", "trucks"], ["county", v.pickup], ["to_county", v.drop]]);
    case "machinery":
      return build("/hire", [
        ["type", "machinery"],
        ["county", v.where],
        ["from", window.from],
        ["to", window.to],
        ["machine_type", v.machine],
      ]);
    case "drivers": {
      // "For" shows "1 day" until changed, so unset means one day.
      const days = Number(v.days || "1");
      // Inclusive, as `hireDays` counts: 1 day ends the day it starts.
      const to = v.from && days >= 1 ? addDays(v.from, days - 1) : undefined;
      return build("/drivers", [["county", v.where], ["from", to ? v.from : undefined], ["to", to]]);
    }
    case "buy":
      return build("/buy", [["make", v.make], ["price", v.budget]]);
    case "sell":
      return sellYourCarHref();
  }
}
