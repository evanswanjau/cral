import { sellYourCarHref } from "./merchant-app.js";

/**
 * Home's search, read as a sentence (Home v3, approved by the owner
 * 2026-12-10): "I want to [hire] [a car] in [any county]". The words pick
 * a page, and the county goes along under the key all of them read.
 */

export type Verb = "hire" | "buy" | "sell";
/** Which list of live counties the sentence offers; null when it asks for none. */
export type PlaceSource = "cars" | "trucks" | "machinery" | "drivers" | "sale" | null;

export interface SentenceObject {
  value: string;
  label: string;
  cta: string;
  place: PlaceSource;
}

export const VERBS: Array<{ value: Verb; label: string }> = [
  { value: "hire", label: "hire" },
  { value: "buy", label: "buy" },
  { value: "sell", label: "sell" },
];

export const OBJECTS: Record<Verb, [SentenceObject, ...SentenceObject[]]> = {
  hire: [
    { value: "car", label: "a car", cta: "Show cars", place: "cars" },
    { value: "truck", label: "a truck", cta: "Get truck quotes", place: "trucks" },
    { value: "machine", label: "a machine", cta: "Show machinery", place: "machinery" },
    { value: "driver", label: "a driver", cta: "Find drivers", place: "drivers" },
  ],
  buy: [{ value: "car", label: "a car", cta: "See cars for sale", place: "sale" }],
  sell: [{ value: "car", label: "my car", cta: "List my car", place: null }],
};

/** The verb's object with that value, else its first. */
export function objectFor(verb: Verb, value: string): SentenceObject {
  return OBJECTS[verb].find((o) => o.value === value) ?? OBJECTS[verb][0];
}

const PAGE: Record<Exclude<PlaceSource, null>, string> = {
  cars: "/hire?type=cars",
  trucks: "/hire?type=trucks",
  machinery: "/hire?type=machinery",
  drivers: "/drivers",
  sale: "/buy",
};

/** Where the sentence goes. Selling leaves for the merchant app. */
export function sentenceHref(object: SentenceObject, county: string): string {
  if (object.place === null) return sellYourCarHref();
  const page = PAGE[object.place];
  if (!county) return page;
  return `${page}${page.includes("?") ? "&" : "?"}county=${encodeURIComponent(county)}`;
}

/**
 * `n` of the newest from two lists, newest first. Each list gets half the
 * places, so one that was added to in a burst can't crowd out the other;
 * places a short list leaves go to the longer one.
 */
export function mixNewest<T extends { at: string }>(a: T[], b: T[], n: number): T[] {
  const newest = (rows: T[]) => [...rows].sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const half = Math.ceil(n / 2);
  const fromA = Math.max(half, n - b.length);
  const picked = newest(a).slice(0, fromA);
  return newest([...picked, ...newest(b).slice(0, n - picked.length)]).slice(0, n);
}
