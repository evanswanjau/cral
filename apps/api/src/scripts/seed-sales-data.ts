/**
 * The data behind `npm run seed:sales -w apps/api` (PR CS3a of
 * `docs/plans/buy-and-sell-cars.md`): 10 sellers, 100 live sale listings
 * and 10 in other states. Kept apart from the script so the mix can be
 * read (and changed) without reading the safety rules.
 *
 * Every listing is built from its place in the list by a fixed-seed random
 * generator, so a re-run produces the same cars with the same plates.
 * Change the tables here and a re-run rewrites the seeded listings to
 * match; never reorder SLOTS or EXTRAS if the old rows should be kept.
 */

export const SEED_SALES_PLATE_SQL_PATTERN = "^KZX [0-9]{3}S$";

/** `KZX 001S` - `KZX 110S`. No real Kenyan series is near KZ*, so nobody mistakes one for a real car. */
export function salePlate(index: number): string {
  return `KZX ${String(index + 1).padStart(3, "0")}S`;
}

export type BodyType = "sedan" | "suv" | "van" | "pickup" | "hatchback" | "wagon";

/** One model a seller can list: the photo pool, and the years and prices that fit it. */
export interface SaleModel {
  make: string;
  model: string;
  body: BodyType;
  /** Folder under `seed-assets/vehicles/` (`1.jpg`...) plus an optional flat `<flat>.jpg` beside it. */
  photos: string;
  flat?: string;
  engineCc: number;
  transmission: "automatic" | "manual";
  fuel: "petrol" | "diesel" | "hybrid";
  /** Share of listings of this model that are the hybrid version (fuel becomes hybrid). */
  hybridShare?: number;
  years: [number, number];
  /** Asking price in whole KES for the oldest and the newest year. */
  price: [number, number];
  /** Kilometres a year a locally used one does. */
  kmPerYear: number;
  /** Never imported used: assembled and sold new in Kenya (D-Max). */
  localOnly?: boolean;
}

export const SALE_MODELS = {
  fielder: { make: "Toyota", model: "Fielder", body: "wagon", photos: "fielder", flat: "fielder", engineCc: 1500, transmission: "automatic", fuel: "petrol", hybridShare: 0.4, years: [2014, 2020], price: [1_150_000, 2_450_000], kmPerYear: 17_000 },
  axio: { make: "Toyota", model: "Axio", body: "sedan", photos: "axio", flat: "axio", engineCc: 1500, transmission: "automatic", fuel: "petrol", hybridShare: 0.3, years: [2014, 2020], price: [1_100_000, 2_300_000], kmPerYear: 16_000 },
  vitz: { make: "Toyota", model: "Vitz", body: "hatchback", photos: "vitz", flat: "vitz", engineCc: 1000, transmission: "automatic", fuel: "petrol", years: [2009, 2019], price: [300_000, 1_200_000], kmPerYear: 13_000 },
  note: { make: "Nissan", model: "Note", body: "hatchback", photos: "note", flat: "note", engineCc: 1200, transmission: "automatic", fuel: "petrol", years: [2009, 2020], price: [300_000, 1_100_000], kmPerYear: 14_000 },
  demio: { make: "Mazda", model: "Demio", body: "hatchback", photos: "demio", flat: "demio", engineCc: 1300, transmission: "automatic", fuel: "petrol", years: [2012, 2019], price: [430_000, 1_200_000], kmPerYear: 13_000 },
  fit: { make: "Honda", model: "Fit", body: "hatchback", photos: "fit", flat: "fit", engineCc: 1500, transmission: "automatic", fuel: "hybrid", years: [2013, 2020], price: [720_000, 1_450_000], kmPerYear: 14_000 },
  xtrail: { make: "Nissan", model: "X-Trail", body: "suv", photos: "xtrail", flat: "xtrail", engineCc: 2000, transmission: "automatic", fuel: "petrol", years: [2014, 2020], price: [1_750_000, 3_400_000], kmPerYear: 18_000 },
  forester: { make: "Subaru", model: "Forester", body: "suv", photos: "forester", flat: "forester", engineCc: 2000, transmission: "automatic", fuel: "petrol", years: [2013, 2020], price: [1_550_000, 3_650_000], kmPerYear: 18_000 },
  rav4: { make: "Toyota", model: "RAV4", body: "suv", photos: "rav4", flat: "rav4", engineCc: 2000, transmission: "automatic", fuel: "petrol", years: [2014, 2020], price: [2_050_000, 4_300_000], kmPerYear: 17_000 },
  prado: { make: "Toyota", model: "Land Cruiser Prado TX", body: "suv", photos: "prado", flat: "prado", engineCc: 2800, transmission: "automatic", fuel: "diesel", years: [2013, 2020], price: [4_400_000, 8_200_000], kmPerYear: 22_000 },
  lc200: { make: "Toyota", model: "Land Cruiser V8 (200)", body: "suv", photos: "land-cruiser-200", flat: "land-cruiser-200", engineCc: 4500, transmission: "automatic", fuel: "diesel", years: [2012, 2019], price: [6_200_000, 9_000_000], kmPerYear: 24_000 },
  lc70: { make: "Toyota", model: "Land Cruiser 70 hardtop", body: "suv", photos: "land-cruiser-70", flat: "land-cruiser-70", engineCc: 4200, transmission: "manual", fuel: "diesel", years: [2015, 2022], price: [4_300_000, 6_900_000], kmPerYear: 26_000, localOnly: true },
  pajeroSport: { make: "Mitsubishi", model: "Pajero Sport", body: "suv", photos: "pajero-sport", flat: "pajero-sport", engineCc: 2500, transmission: "automatic", fuel: "diesel", years: [2014, 2020], price: [2_300_000, 4_200_000], kmPerYear: 21_000 },
  dmax: { make: "Isuzu", model: "D-Max double cab", body: "pickup", photos: "dmax", flat: "dmax", engineCc: 2500, transmission: "manual", fuel: "diesel", years: [2015, 2022], price: [2_150_000, 4_100_000], kmPerYear: 28_000, localOnly: true },
  noah: { make: "Toyota", model: "Noah", body: "van", photos: "noah", flat: "noah", engineCc: 2000, transmission: "automatic", fuel: "petrol", hybridShare: 0.25, years: [2014, 2020], price: [1_550_000, 2_850_000], kmPerYear: 19_000 },
  hiace: { make: "Toyota", model: "HiAce", body: "van", photos: "hiace", flat: "hiace", engineCc: 3000, transmission: "manual", fuel: "diesel", years: [2012, 2019], price: [2_300_000, 4_500_000], kmPerYear: 35_000 },
} as const satisfies Record<string, SaleModel>;
export type SaleModelKey = keyof typeof SALE_MODELS;

/** How many live listings each model gets: 100 in all. */
export const MODEL_MIX: Record<SaleModelKey, number> = {
  fielder: 10, axio: 10, vitz: 9, note: 7, demio: 7, fit: 8, xtrail: 7, forester: 6,
  rav4: 6, prado: 7, lc200: 4, lc70: 3, pajeroSport: 4, dmax: 5, noah: 5, hiace: 2,
};

export interface SaleSeller {
  /** Email is `sales.<key>@cral-seed.test`. */
  key: string;
  ownerType: "individual" | "company";
  firstName: string;
  surname: string;
  companyName?: string;
}

/** 5 dealers, 5 private sellers. Names are made up for the seed. */
export const SELLERS: SaleSeller[] = [
  { key: "mawingu.motors", ownerType: "company", firstName: "Samuel", surname: "Gitau", companyName: "Mawingu Motors Ltd" },
  { key: "bahari.autos", ownerType: "company", firstName: "Fatma", surname: "Said", companyName: "Bahari Autos Ltd" },
  { key: "njia.kuu.cars", ownerType: "company", firstName: "Kipchumba", surname: "Rotich", companyName: "Njia Kuu Cars Ltd" },
  { key: "mlima.auto.yard", ownerType: "company", firstName: "Ruth", surname: "Wambui", companyName: "Mlima Auto Yard Ltd" },
  { key: "kirinyaga.wheels", ownerType: "company", firstName: "Nelson", surname: "Mwangi", companyName: "Kirinyaga Wheels Ltd" },
  { key: "lucy.akinyi", ownerType: "individual", firstName: "Lucy", surname: "Akinyi" },
  { key: "james.kariuki", ownerType: "individual", firstName: "James", surname: "Kariuki" },
  { key: "naserian.sankale", ownerType: "individual", firstName: "Naserian", surname: "Sankale" },
  { key: "kevin.kiprop", ownerType: "individual", firstName: "Kevin", surname: "Kiprop" },
  { key: "agnes.mutua", ownerType: "individual", firstName: "Agnes", surname: "Mutua" },
];

/** Where the live listings sit: [seller, county, how many]. 100 in all, 10 counties. */
export const SLOTS: [string, string, number][] = [
  ["mawingu.motors", "Nairobi", 38],
  ["bahari.autos", "Mombasa", 10],
  ["njia.kuu.cars", "Nakuru", 9],
  ["njia.kuu.cars", "Uasin Gishu", 4],
  ["njia.kuu.cars", "Kisumu", 7],
  ["mlima.auto.yard", "Kiambu", 12],
  ["mlima.auto.yard", "Machakos", 3],
  ["kirinyaga.wheels", "Nyeri", 3],
  ["kirinyaga.wheels", "Meru", 3],
  ["lucy.akinyi", "Nairobi", 2],
  ["james.kariuki", "Kajiado", 2],
  ["naserian.sankale", "Kajiado", 3],
  ["kevin.kiprop", "Uasin Gishu", 2],
  ["agnes.mutua", "Machakos", 2],
];

/** Neighbourhoods a buyer would be told to come to, by county. */
export const VIEWING_AREAS: Record<string, string[]> = {
  Nairobi: ["Kilimani", "Westlands", "Ngong Road", "Karen", "South B", "Kasarani", "Embakasi", "Parklands", "Lavington"],
  Mombasa: ["Nyali", "Bamburi", "Tudor", "Mombasa Road yard, Changamwe"],
  Nakuru: ["Milimani", "Section 58", "Kenyatta Avenue yard"],
  "Uasin Gishu": ["Elgon View", "Eldoret town, Uganda Road"],
  Kisumu: ["Milimani", "Mamboleo", "Kisumu town, Oginga Odinga Street"],
  Kiambu: ["Ruiru", "Thika town", "Kikuyu", "Juja"],
  Machakos: ["Syokimau", "Machakos town", "Athi River"],
  Nyeri: ["Nyeri town", "Kamakwa"],
  Meru: ["Makutano", "Meru town"],
  Kajiado: ["Kitengela", "Ongata Rongai", "Ngong town"],
};

export const COLOURS = ["White", "Pearl white", "Silver", "Black", "Grey", "Dark blue", "Wine red", "Beige"];

export const FAULTS = [
  "AC needs regassing.",
  "Small dent on the rear bumper.",
  "Front shocks are due for replacement.",
  "Windscreen has a small chip on the passenger side.",
  "Rear tyres need replacing soon.",
  "Check-engine light comes on now and then; sensor already ordered.",
  "Driver's power window is slow.",
];

/** Listings outside `live`, appended after the 100 (plates KZX 101S onwards). */
export interface ExtraListing {
  model: SaleModelKey;
  seller: string;
  county: string;
  status: "draft" | "pending" | "action" | "sold";
  /** Ops' note on `action`: what the merchant must fix. */
  note?: string;
  /** A draft half filled in: fewer photos and no logbook yet. */
  partial?: boolean;
}

export const EXTRAS: ExtraListing[] = [
  { model: "axio", seller: "lucy.akinyi", county: "Nairobi", status: "draft", partial: true },
  { model: "xtrail", seller: "mawingu.motors", county: "Nairobi", status: "draft" },
  { model: "noah", seller: "bahari.autos", county: "Mombasa", status: "draft" },
  { model: "fielder", seller: "njia.kuu.cars", county: "Nakuru", status: "pending" },
  { model: "prado", seller: "mawingu.motors", county: "Nairobi", status: "pending" },
  { model: "demio", seller: "agnes.mutua", county: "Machakos", status: "pending" },
  {
    model: "rav4",
    seller: "mlima.auto.yard",
    county: "Kiambu",
    status: "action",
    note: "The make, model or registration on your listing does not match the logbook. Correct the listing to match.",
  },
  {
    model: "forester",
    seller: "kevin.kiprop",
    county: "Uasin Gishu",
    status: "action",
    note: "Your logbook shows a lender. Mark the listing as financed so buyers know before they view.",
  },
  { model: "vitz", seller: "mawingu.motors", county: "Nairobi", status: "sold" },
  { model: "pajeroSport", seller: "kirinyaga.wheels", county: "Nyeri", status: "sold" },
];
