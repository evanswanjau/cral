/**
 * The demo parts shops and products `seed:parts` writes. Kept apart from
 * the script so the list reads as a list.
 *
 * Every shop belongs to a `seed:hire` merchant (`@cral-seed.test`). Every
 * product's SKU starts `SEED-`, which is how the script finds its own
 * rows again and how `--clear` knows exactly what it made.
 */

export const SEED_SKU_PREFIX = "SEED-";

export type SeedCondition = "new_genuine" | "new_aftermarket" | "used" | "refurbished";

export interface SeedShop {
  /** A `seed:hire` merchant key. */
  merchant: string;
  name: string;
  address: string;
  county: string;
  openingHours: string;
  /** Whole KES; null means the shop doesn't deliver there. */
  deliveryInCounty: number | null;
  deliveryElsewhere: number | null;
}

export interface SeedFit {
  make: string;
  model: string;
  from: number;
  to: number;
  engine?: string;
}

export interface SeedProduct {
  merchant: string;
  /** Sub-category slug, as `part_categories.slug`. */
  category: string;
  title: string;
  brand?: string;
  description: string;
  condition: SeedCondition;
  /** Whole KES. */
  price: number;
  stock: number;
  lowStock?: number;
  oem?: string[];
  universal?: boolean;
  fits?: SeedFit[];
}

export const SHOPS: SeedShop[] = [
  {
    merchant: "peter.kamau",
    name: "Kamau Auto Spares",
    address: "Kirinyaga Road, Nairobi CBD",
    county: "Nairobi",
    openingHours: "Mon-Sat 8:00-18:00",
    deliveryInCounty: 300,
    deliveryElsewhere: 800,
  },
  {
    merchant: "mary.wanjiku",
    name: "Thika Motor Parts",
    address: "Kenyatta Highway, Thika",
    county: "Kiambu",
    openingHours: "Mon-Sat 8:00-17:30",
    deliveryInCounty: 250,
    deliveryElsewhere: 700,
  },
  {
    merchant: "ali.mohamed",
    name: "Pwani Spares Centre",
    address: "Jomo Kenyatta Avenue, Mombasa",
    county: "Mombasa",
    openingHours: "Mon-Sat 8:30-18:00",
    deliveryInCounty: 350,
    deliveryElsewhere: null,
  },
  {
    merchant: "faith.chebet",
    name: "Eldoret Genuine Parts",
    address: "Uganda Road, Eldoret",
    county: "Uasin Gishu",
    openingHours: "Mon-Fri 8:00-17:00, Sat 9:00-13:00",
    deliveryInCounty: null,
    deliveryElsewhere: null,
  },
];

const toyotaSmall: SeedFit[] = [
  { make: "Toyota", model: "Axio", from: 2012, to: 2019, engine: "1NZ-FE 1.5" },
  { make: "Toyota", model: "Fielder", from: 2012, to: 2019, engine: "1NZ-FE 1.5" },
  { make: "Toyota", model: "Premio", from: 2007, to: 2016 },
  { make: "Toyota", model: "Allion", from: 2007, to: 2016 },
];

export const PRODUCTS: SeedProduct[] = [
  // Kamau Auto Spares, Nairobi: service parts and brakes, mostly Toyota.
  {
    merchant: "peter.kamau",
    category: "oil-filters",
    title: "Oil filter 90915-YZZE1",
    brand: "Toyota",
    description: "Genuine Toyota spin-on oil filter. Change at every oil service.",
    condition: "new_genuine",
    price: 650,
    stock: 48,
    lowStock: 10,
    oem: ["90915-YZZE1"],
    fits: [...toyotaSmall, { make: "Toyota", model: "Vitz", from: 2010, to: 2019 }],
  },
  {
    merchant: "peter.kamau",
    category: "air-filters",
    title: "Air filter for Axio / Fielder 1NZ",
    brand: "Sakura",
    description: "Panel air filter, direct fit for the 1NZ-FE engine.",
    condition: "new_aftermarket",
    price: 900,
    stock: 30,
    oem: ["17801-21050"],
    fits: toyotaSmall,
  },
  {
    merchant: "peter.kamau",
    category: "spark-plugs",
    title: "Iridium spark plug SK16R11 (set of 4)",
    brand: "Denso",
    description: "Four iridium plugs. Long life, for Toyota petrol engines.",
    condition: "new_aftermarket",
    price: 3800,
    stock: 15,
    oem: ["90919-01210"],
    fits: [...toyotaSmall, { make: "Toyota", model: "Vitz", from: 2010, to: 2019 }],
  },
  {
    merchant: "peter.kamau",
    category: "brake-pads",
    title: "Front brake pads, Axio / Fielder",
    brand: "Akebono",
    description: "Ceramic front pads, quiet and low dust. Sold as an axle set.",
    condition: "new_aftermarket",
    price: 3200,
    stock: 22,
    oem: ["04465-52260"],
    fits: toyotaSmall,
  },
  {
    merchant: "peter.kamau",
    category: "discs",
    title: "Front brake disc, Premio / Allion",
    brand: "Toyota",
    description: "Genuine vented front disc. Sold singly; replace in pairs.",
    condition: "new_genuine",
    price: 5500,
    stock: 6,
    oem: ["43512-20690"],
    fits: [
      { make: "Toyota", model: "Premio", from: 2007, to: 2016 },
      { make: "Toyota", model: "Allion", from: 2007, to: 2016 },
    ],
  },
  {
    merchant: "peter.kamau",
    category: "wiper-blades",
    title: "Frameless wiper blade 24\"",
    brand: "Bosch",
    description: "Universal hook-fit frameless blade, 600 mm.",
    condition: "new_aftermarket",
    price: 1200,
    stock: 40,
    universal: true,
  },
  {
    merchant: "peter.kamau",
    category: "oils-and-fluids",
    title: "Engine oil 5W-30 fully synthetic, 4 L",
    brand: "Total Quartz",
    description: "API SN fully synthetic oil for petrol engines. 4 litre can.",
    condition: "new_aftermarket",
    price: 4600,
    stock: 3,
    lowStock: 5,
    universal: true,
  },
  {
    merchant: "peter.kamau",
    category: "shock-absorbers",
    title: "Front shock absorber, Vitz",
    brand: "KYB",
    description: "Gas strut, front left or right. Excel-G series.",
    condition: "new_aftermarket",
    price: 6800,
    stock: 8,
    oem: ["48510-59265"],
    fits: [{ make: "Toyota", model: "Vitz", from: 2010, to: 2019 }],
  },
  {
    merchant: "peter.kamau",
    category: "headlights",
    title: "Headlight assembly, Fielder (left)",
    description: "Ex-Japan halogen headlight, left side. Lens clear, mounts intact.",
    condition: "used",
    price: 9500,
    stock: 1,
    fits: [{ make: "Toyota", model: "Fielder", from: 2012, to: 2015 }],
  },
  {
    merchant: "peter.kamau",
    category: "alternators",
    title: "Alternator, 1NZ-FE",
    description: "Rebuilt alternator, new bearings and regulator, bench tested.",
    condition: "refurbished",
    price: 12500,
    stock: 0,
    fits: toyotaSmall,
  },

  // Thika Motor Parts, Kiambu: Nissan and Honda, suspension and engine.
  {
    merchant: "mary.wanjiku",
    category: "control-arms-and-bushes",
    title: "Lower control arm, Note E12 (front right)",
    brand: "555",
    description: "Front lower arm with bushes and ball joint fitted.",
    condition: "new_aftermarket",
    price: 5200,
    stock: 7,
    fits: [{ make: "Nissan", model: "Note", from: 2012, to: 2020 }],
  },
  {
    merchant: "mary.wanjiku",
    category: "ball-joints",
    title: "Ball joint, X-Trail T31",
    brand: "CTR",
    description: "Front lower ball joint, press-in.",
    condition: "new_aftermarket",
    price: 2400,
    stock: 12,
    fits: [{ make: "Nissan", model: "X-Trail", from: 2007, to: 2013 }],
  },
  {
    merchant: "mary.wanjiku",
    category: "engine-mounts",
    title: "Engine mount, Honda Fit GE",
    description: "Right-hand hydraulic engine mount.",
    condition: "new_aftermarket",
    price: 4300,
    stock: 5,
    fits: [{ make: "Honda", model: "Fit", from: 2008, to: 2013 }],
  },
  {
    merchant: "mary.wanjiku",
    category: "belts-and-chains",
    title: "Timing chain kit, Nissan HR15",
    brand: "Nissan",
    description: "Genuine chain, guides and tensioner for the HR15DE.",
    condition: "new_genuine",
    price: 14800,
    stock: 2,
    lowStock: 2,
    fits: [
      { make: "Nissan", model: "Note", from: 2005, to: 2020, engine: "HR15DE" },
      { make: "Nissan", model: "Tiida", from: 2005, to: 2012, engine: "HR15DE" },
      { make: "Nissan", model: "Wingroad", from: 2005, to: 2018, engine: "HR15DE" },
    ],
  },
  {
    merchant: "mary.wanjiku",
    category: "radiators",
    title: "Radiator, Nissan Wingroad Y12",
    brand: "Koyo",
    description: "Aluminium core radiator, automatic gearbox version.",
    condition: "new_aftermarket",
    price: 8900,
    stock: 4,
    fits: [{ make: "Nissan", model: "Wingroad", from: 2005, to: 2018 }],
  },
  {
    merchant: "mary.wanjiku",
    category: "ignition-coils",
    title: "Ignition coil, Honda L15",
    brand: "Hitachi",
    description: "Plug-top coil, one per cylinder.",
    condition: "new_aftermarket",
    price: 3100,
    stock: 16,
    fits: [
      { make: "Honda", model: "Fit", from: 2008, to: 2013 },
      { make: "Honda", model: "Insight", from: 2009, to: 2014 },
    ],
  },
  {
    merchant: "mary.wanjiku",
    category: "tail-lights",
    title: "Tail light, Nissan Note E12 (right)",
    description: "Ex-Japan tail light, right side, no cracks.",
    condition: "used",
    price: 4500,
    stock: 1,
    fits: [{ make: "Nissan", model: "Note", from: 2012, to: 2020 }],
  },
  {
    merchant: "mary.wanjiku",
    category: "batteries",
    title: "Car battery N50 maintenance free",
    brand: "Chloride Exide",
    description: "12 V 50 Ah, for most small and mid-size saloons.",
    condition: "new_aftermarket",
    price: 9800,
    stock: 10,
    universal: true,
  },

  // Pwani Spares Centre, Mombasa: pickups, SUVs and trucks.
  {
    merchant: "ali.mohamed",
    category: "clutch-kits",
    title: "Clutch kit, Hilux 2KD",
    brand: "Exedy",
    description: "Cover, disc and release bearing for the 2.5 D-4D.",
    condition: "new_aftermarket",
    price: 18500,
    stock: 6,
    fits: [{ make: "Toyota", model: "Hilux", from: 2005, to: 2015, engine: "2KD-FTV" }],
  },
  {
    merchant: "ali.mohamed",
    category: "fuel-filters",
    title: "Diesel fuel filter, Hilux / Prado",
    brand: "Toyota",
    description: "Genuine fuel filter element for D-4D engines.",
    condition: "new_genuine",
    price: 2900,
    stock: 25,
    oem: ["23390-0L041"],
    fits: [
      { make: "Toyota", model: "Hilux", from: 2005, to: 2015 },
      { make: "Toyota", model: "Land Cruiser Prado", from: 2009, to: 2017 },
    ],
  },
  {
    merchant: "ali.mohamed",
    category: "springs",
    title: "Rear leaf spring, Isuzu D-Max",
    description: "Heavy-duty five-leaf rear spring pack.",
    condition: "new_aftermarket",
    price: 16000,
    stock: 3,
    fits: [{ make: "Isuzu", model: "D-Max", from: 2012, to: 2020 }],
  },
  {
    merchant: "ali.mohamed",
    category: "tyres",
    title: "Tyre 265/65 R17 all-terrain",
    brand: "BFGoodrich",
    description: "All-terrain T/A KO2. Price is per tyre.",
    condition: "new_aftermarket",
    price: 24500,
    stock: 12,
    fits: [
      { make: "Toyota", model: "Hilux", from: 2005, to: 2020 },
      { make: "Toyota", model: "Land Cruiser Prado", from: 2009, to: 2020 },
    ],
  },
  {
    merchant: "ali.mohamed",
    category: "wheel-bearings-and-hubs",
    title: "Front wheel bearing kit, Navara D40",
    brand: "Koyo",
    description: "Bearing, seal and nut kit for one side.",
    condition: "new_aftermarket",
    price: 6200,
    stock: 9,
    fits: [{ make: "Nissan", model: "Navara", from: 2005, to: 2015 }],
  },
  {
    merchant: "ali.mohamed",
    category: "injectors",
    title: "Injector, Isuzu NQR 4HK1",
    brand: "Denso",
    description: "Rebuilt common-rail injector, tested and coded.",
    condition: "refurbished",
    price: 21000,
    stock: 4,
    fits: [{ make: "Isuzu", model: "NQR", from: 2008, to: 2020, engine: "4HK1" }],
  },
  {
    merchant: "ali.mohamed",
    category: "gearboxes",
    title: "Manual gearbox, Hilux 2KD",
    description: "Ex-Japan five-speed gearbox, low mileage, tested before removal.",
    condition: "used",
    price: 85000,
    stock: 1,
    fits: [{ make: "Toyota", model: "Hilux", from: 2005, to: 2015, engine: "2KD-FTV" }],
  },
  {
    merchant: "ali.mohamed",
    category: "mats-and-covers",
    title: "Rubber floor mats, 4 piece",
    description: "Heavy rubber mats, trim to fit.",
    condition: "new_aftermarket",
    price: 2500,
    stock: 20,
    universal: true,
  },

  // Eldoret Genuine Parts, Uasin Gishu: Subaru and Mazda, genuine first.
  {
    merchant: "faith.chebet",
    category: "oil-filters",
    title: "Oil filter 15208AA15A",
    brand: "Subaru",
    description: "Genuine Subaru oil filter for FB and EJ engines.",
    condition: "new_genuine",
    price: 1100,
    stock: 30,
    oem: ["15208AA15A"],
    fits: [
      { make: "Subaru", model: "Forester", from: 2008, to: 2020 },
      { make: "Subaru", model: "Impreza", from: 2008, to: 2020 },
      { make: "Subaru", model: "Legacy", from: 2009, to: 2019 },
    ],
  },
  {
    merchant: "faith.chebet",
    category: "cv-joints-and-shafts",
    title: "Drive shaft, Forester SH (front left)",
    description: "Complete front drive shaft with CV joints.",
    condition: "new_aftermarket",
    price: 13500,
    stock: 3,
    fits: [{ make: "Subaru", model: "Forester", from: 2008, to: 2012 }],
  },
  {
    merchant: "faith.chebet",
    category: "sensors",
    title: "Oxygen sensor, Mazda Demio DE",
    brand: "NGK",
    description: "Upstream lambda sensor, plug-in fit.",
    condition: "new_aftermarket",
    price: 7400,
    stock: 5,
    fits: [{ make: "Mazda", model: "Demio", from: 2007, to: 2014 }],
  },
  {
    merchant: "faith.chebet",
    category: "water-pumps",
    title: "Water pump, Subaru EJ20",
    brand: "Aisin",
    description: "Water pump with gasket for the EJ20 engine.",
    condition: "new_aftermarket",
    price: 8200,
    stock: 4,
    fits: [
      { make: "Subaru", model: "Forester", from: 2002, to: 2012, engine: "EJ20" },
      { make: "Subaru", model: "Impreza", from: 2002, to: 2011, engine: "EJ20" },
    ],
  },
  {
    merchant: "faith.chebet",
    category: "mirrors",
    title: "Side mirror, Mazda Axela (right)",
    description: "Ex-Japan power-fold mirror, right side, glass intact.",
    condition: "used",
    price: 6500,
    stock: 1,
    fits: [{ make: "Mazda", model: "Axela", from: 2013, to: 2018 }],
  },
  {
    merchant: "faith.chebet",
    category: "cabin-filters",
    title: "Cabin air filter, Mazda CX-5",
    brand: "Mazda",
    description: "Genuine pollen filter.",
    condition: "new_genuine",
    price: 1900,
    stock: 14,
    fits: [{ make: "Mazda", model: "CX-5", from: 2012, to: 2020 }],
  },
  {
    merchant: "faith.chebet",
    category: "bulbs",
    title: "H4 halogen bulb pair, 60/55 W",
    brand: "Philips",
    description: "Standard H4 headlight bulbs, pair.",
    condition: "new_aftermarket",
    price: 1500,
    stock: 35,
    universal: true,
  },
];
