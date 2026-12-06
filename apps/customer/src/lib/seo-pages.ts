/**
 * Title and description of each marketing page, in one place (Phase 7
 * R4). The page sets them at runtime through `useSeo`, and the build
 * writes them into that page's own static HTML (`vite.config.ts`,
 * `lib/head-tags.ts`), so a link preview or a crawler sees them without
 * running the app. Loaded by the Vite config too: no imports here.
 *
 * Copy is English only and short. No terms detail, and nothing about
 * services behind the launch switch: the build can't see the switch.
 */

export interface MarketingPage {
  /** Short label; null on Home, which uses the bare site title. */
  title: string | null;
  description: string;
}

/** The customer site's origin, for canonical links (also `useSeo`, `vite.config.ts`). */
export const SITE_URL = "https://cral.co.ke";

export const SITE_TITLE = "Cral - Cruz Ride Auto Limited";

export const MARKETING_PAGES = {
  "/": {
    title: null,
    description: "Hire a car, a truck, machinery or a driver in Kenya, or buy a car. Pay by M-Pesa.",
  },
  "/how-it-works": {
    title: "How it works",
    description: "Find what you need, agree the price, then pay by M-Pesa.",
  },
  "/how-we-protect-you": {
    title: "How we protect you",
    description: "How CRAL checks owners, vehicles and drivers before they go live.",
  },
  "/corporate": {
    title: "Corporate hire",
    description: "Cars and drivers for your team. Talk to us.",
  },
  "/about": {
    title: "About CRAL",
    description: "One place for everything a vehicle needs in Kenya.",
  },
  "/help": {
    title: "Questions and answers",
    description: "Answers to common questions about hiring and buying on CRAL.",
  },
  "/contact": {
    title: "Contact us",
    description: "Reach Cruz Ride Auto by email or phone.",
  },
  "/legal": {
    title: "Terms and privacy",
    description: "Our terms, and how we handle your data.",
  },
} as const satisfies Record<string, MarketingPage>;

export type MarketingPath = keyof typeof MARKETING_PAGES;

/** The document title a page's label makes - same rule as `useSeo`. */
export function fullTitle(label: string | null): string {
  return label ? `${label} - ${SITE_TITLE}` : SITE_TITLE;
}
