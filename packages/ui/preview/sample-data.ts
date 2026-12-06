/**
 * SAMPLE DATA for the R5 design preview. Every name, plate, phone number
 * and amount here is invented. Phones use the 0700 000 0xx pattern so none
 * can be a real person's. Money is integer cents, as everywhere in CRAL.
 *
 * Photos are the repo's licensed seed photos (Wikimedia Commons; authors
 * and licences in apps/api/src/scripts/seed-assets/vehicles/CREDITS.md).
 * Each is a real file request, so the "one photo per card" rule can be
 * checked in the Network tab.
 */
import type { Photo } from "../src/v2/PhotoStrip.js";
import logoUrl from "../../../apps/customer/src/assets/cral-logo.png";

export { logoUrl };

const files = import.meta.glob("../../../apps/api/src/scripts/seed-assets/vehicles/{axio,cx5,fielder,hilux,isuzu-frr,cat-320,forester}/*.jpg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function photos(model: string, alt: string): Photo[] {
  return Object.keys(files)
    .filter((k) => k.includes(`/vehicles/${model}/`))
    .sort()
    .map((k, i) => ({ src: files[k]!, alt: i === 0 ? alt : `${alt}, photo ${i + 1}` }));
}

export type HireType = "cars" | "suvs" | "pickups" | "trucks" | "machinery";

export interface SampleListing {
  id: string;
  ref: string;
  title: string;
  type: HireType;
  county: string;
  town: string;
  facts: string[];
  priceCents: number;
  unit: string;
  boosted?: boolean;
  photos: Photo[];
  ownerName: string;
  ownerSince: string;
}

export const listings: SampleListing[] = [
  {
    id: "axio",
    ref: "H-261201-003",
    title: "Toyota Axio 2016",
    type: "cars",
    county: "Nairobi",
    town: "Westlands",
    facts: ["Automatic", "5 seats", "Petrol"],
    priceCents: 450_000,
    unit: "day",
    photos: photos("axio", "Silver Toyota Axio, front three-quarter view"),
    ownerName: "Sample Motors",
    ownerSince: "2025",
  },
  {
    id: "cx5",
    ref: "H-261128-011",
    title: "Mazda CX-5 2018",
    type: "suvs",
    county: "Nairobi",
    town: "Kilimani",
    facts: ["Automatic", "5 seats", "Diesel"],
    priceCents: 850_000,
    unit: "day",
    boosted: true,
    photos: photos("cx5", "Red Mazda CX-5"),
    ownerName: "Example Car Hire",
    ownerSince: "2026",
  },
  {
    id: "fielder",
    ref: "H-261130-007",
    title: "Toyota Fielder 2017",
    type: "cars",
    county: "Kiambu",
    town: "Thika",
    facts: ["Automatic", "5 seats", "Petrol"],
    priceCents: 400_000,
    unit: "day",
    photos: photos("fielder", "White Toyota Fielder estate"),
    ownerName: "Demo Drives",
    ownerSince: "2025",
  },
  {
    id: "hilux",
    ref: "H-261126-002",
    title: "Toyota Hilux double cab",
    type: "pickups",
    county: "Nakuru",
    town: "Nakuru town",
    facts: ["Manual", "5 seats", "Diesel"],
    priceCents: 900_000,
    unit: "day",
    photos: photos("hilux", "Toyota Hilux double cab pickup"),
    ownerName: "Placeholder Fleet",
    ownerSince: "2026",
  },
  {
    id: "frr",
    ref: "H-261202-005",
    title: "Isuzu FRR, 7 tonnes",
    type: "trucks",
    county: "Nairobi",
    town: "Industrial Area",
    facts: ["Box body", "7 t", "Diesel"],
    priceCents: 1_800_000,
    unit: "day",
    photos: photos("isuzu-frr", "Isuzu FRR box-body truck"),
    ownerName: "Sample Haulage",
    ownerSince: "2025",
  },
  {
    id: "cat320",
    ref: "H-261203-001",
    title: "CAT 320 excavator",
    type: "machinery",
    county: "Mombasa",
    town: "Changamwe",
    facts: ["20 t class", "With operator"],
    priceCents: 3_500_000,
    unit: "day",
    photos: photos("cat-320", "Yellow CAT 320 excavator"),
    ownerName: "Example Plant Hire",
    ownerSince: "2026",
  },
];

export const counties = ["Nairobi", "Mombasa", "Kiambu", "Nakuru", "Kisumu", "Uasin Gishu"];
export const allCounties = [
  ...counties,
  "Machakos", "Kajiado", "Nyeri", "Murang'a", "Kakamega", "Kilifi", "Kwale", "Meru", "Embu", "Laikipia", "Bungoma", "Kericho",
].sort();
export const towns: Record<string, string[]> = {
  Nairobi: ["Westlands", "Kilimani", "CBD", "Karen", "Industrial Area"],
  Kiambu: ["Thika", "Ruiru", "Kiambu town"],
  Nakuru: ["Nakuru town", "Naivasha"],
  Mombasa: ["Changamwe", "Nyali", "Mombasa CBD"],
};
export const hireTypes: { id: HireType; label: string }[] = [
  { id: "cars", label: "Cars" },
  { id: "suvs", label: "SUVs" },
  { id: "pickups", label: "Pickups" },
  { id: "trucks", label: "Trucks" },
  { id: "machinery", label: "Machinery" },
];

export const saleCar = {
  ref: "S-261204-002",
  title: "Subaru Forester 2015",
  priceCents: 215_000_000,
  place: "Kiambu, Ruiru",
  facts: ["Automatic", "2.0 petrol", "98,000 km", "Foreign used"],
  photos: photos("forester", "Silver Subaru Forester"),
  seller: "Sample Autos",
};

export const booking = {
  ref: "CB-261206-014",
  listing: listings[0]!,
  phoneMasked: "0700 *** 014",
  dailyCents: 450_000,
  days: 3,
};

/** Merchant "Today" - net shilling amounts only; no %, no deposit. */
export const merchantDay = {
  name: "Sample Motors",
  todayCents: 1_350_000,
  weekCents: 4_870_000,
  nextPickup: {
    ref: "CB-261206-014",
    car: "Toyota Axio 2016",
    hirer: "Wanjiru (sample)",
    time: "10:30",
    place: "Westlands, opposite the mall",
  },
  needsFixing: [
    { id: "doc", title: "Insurance for KDA 000X runs out in 9 days", tone: "pending" as const, status: "Expiring", action: "Upload" },
    { id: "photo", title: "One photo of the Fielder was not approved", tone: "rejected" as const, status: "Rejected", action: "Replace" },
  ],
  later: [
    { ref: "CB-261206-015", what: "Return - Mazda CX-5", time: "16:00" },
    { ref: "CB-261207-002", what: "Pickup - Toyota Fielder", time: "Tomorrow 09:00" },
  ],
};

export type OpsRole = "owner" | "reviewer" | "finance" | "sales";

export interface Queue {
  id: string;
  group: "Review" | "Orders" | "Money" | "People";
  label: string;
  count: number;
  oldest: string;
  roles: OpsRole[];
}

export const queues: Queue[] = [
  { id: "veh", group: "Review", label: "Vehicles to review", count: 7, oldest: "2 days", roles: ["owner", "reviewer"] },
  { id: "drv", group: "Review", label: "Drivers to review", count: 3, oldest: "5 hours", roles: ["owner", "reviewer"] },
  { id: "sal", group: "Review", label: "Cars for sale to review", count: 2, oldest: "1 day", roles: ["owner", "reviewer"] },
  { id: "dsp", group: "Orders", label: "Open disputes", count: 1, oldest: "3 hours", roles: ["owner"] },
  { id: "bkg", group: "Orders", label: "Bookings stuck at pay", count: 2, oldest: "40 minutes", roles: ["owner", "finance"] },
  { id: "pay", group: "Money", label: "Payouts to approve", count: 4, oldest: "1 hour", roles: ["owner", "finance"] },
  { id: "inv", group: "Money", label: "Invoices unpaid", count: 6, oldest: "12 days", roles: ["owner", "finance"] },
  { id: "onb", group: "People", label: "My merchants still onboarding", count: 5, oldest: "4 days", roles: ["owner", "sales"] },
];

export const opsRows = [
  { ref: "CB-261206-014", who: "Wanjiru (sample)", phone: "0700 000 014", what: "Toyota Axio 2016 - 3 days", amountCents: 1_350_000, stop: 2 },
  { ref: "CB-261205-031", who: "Otieno (sample)", phone: "0700 000 031", what: "Mazda CX-5 2018 - 2 days", amountCents: 1_700_000, stop: 3 },
  { ref: "CB-261204-008", who: "Achieng (sample)", phone: "0700 000 008", what: "Isuzu FRR - 1 day", amountCents: 1_800_000, stop: 4 },
  { ref: "H-261203-001", who: "Example Plant Hire", phone: "0700 000 003", what: "Listing - CAT 320 excavator", amountCents: 3_500_000, stop: -1 },
  { ref: "S-261204-002", who: "Sample Autos", phone: "0700 000 002", what: "Sale - Subaru Forester 2015", amountCents: 215_000_000, stop: -1 },
];

export const photoCredits =
  "Photos: Wikimedia Commons - Tokumeigakarinoaoshima, Oq10pass, Mytho88 (Axio); TTTNIS, Thesupermat (CX-5); Oq10pass, TTTNIS (Fielder); Chanokchon (Hilux); Dinkun Chen, TTTNIS (Isuzu FRR); Wikideas1, Huangdan2060, Graeme Yuill (CAT 320); Dinkun Chen (Forester). CC0 / CC BY / CC BY-SA, see apps/api/src/scripts/seed-assets/vehicles/CREDITS.md.";
