/**
 * The hires and parts orders `seed:ratings` adds, and what each side said.
 * Most are good and a few are not; some sides left nothing, the way real
 * people do.
 */

export type Said = [stars: number, comment: string | null];

export interface SeedHire {
  key: string;
  /** Row in `FLEET` (0-based). */
  vehicle: number;
  /** Key in `RENTERS`. */
  renter: string;
  /** Returned this many days ago. */
  returned: number;
  days: number;
  /** The renter's rating of the owner. */
  renterSays: Said | null;
  /** The owner's rating of the renter. */
  ownerSays: Said | null;
}

export interface SeedPartsOrder {
  key: string;
  renter: string;
  /** Collected and confirmed this many days ago. */
  completed: number;
  /** All from one shop. */
  lines: { sku: string; review: Said | null }[];
}

export const HIRES: SeedHire[] = [
  // Peter Kamau, Nairobi
  { key: "h01", vehicle: 0, renter: "renter.amina", returned: 10, days: 3, renterSays: [5, "Clean car, full tank, and Peter was on time."], ownerSays: [5, "Returned early and spotless."] },
  { key: "h02", vehicle: 0, renter: "renter.caroline", returned: 5, days: 2, renterSays: [4, "Good on fuel. The AC takes a while to cool."], ownerSays: [5, "Easy to deal with. Would hire to her again."] },
  { key: "h03", vehicle: 0, renter: "renter.joy", returned: 3, days: 1, renterSays: [5, null], ownerSays: null },
  { key: "h04", vehicle: 2, renter: "renter.brian", returned: 12, days: 2, renterSays: [4, "Plenty of boot space. Picked up a bit late because of traffic."], ownerSays: [4, "Good renter. Came back with a little less fuel."] },
  { key: "h05", vehicle: 2, renter: "renter.lilian", returned: 5, days: 3, renterSays: [5, "Took it to Naivasha and back with no trouble."], ownerSays: [5, "Very careful with the car."] },
  { key: "h06", vehicle: 3, renter: "renter.kevin", returned: 11, days: 2, renterSays: [3, "Runs fine but it needed a wash when I got it."], ownerSays: [3, "Left a lot of sand in the back."] },
  { key: "h07", vehicle: 6, renter: "renter.moses", returned: 4, days: 2, renterSays: [5, "Drives like new."], ownerSays: [5, null] },
  // Mary Wanjiku, Kiambu
  { key: "h08", vehicle: 8, renter: "renter.joy", returned: 12, days: 2, renterSays: [5, "Mary explained everything before I drove off."], ownerSays: [5, "Polite and on time."] },
  { key: "h09", vehicle: 8, renter: "renter.brian", returned: 5, days: 3, renterSays: [4, null], ownerSays: [4, "No problems, a little mud inside."] },
  // Ali Mohamed, Mombasa
  { key: "h10", vehicle: 11, renter: "renter.fatma", returned: 8, days: 2, renterSays: [5, "Car was ready when we got there. Very smooth."], ownerSays: [5, "A pleasure. Car came back clean."] },
  { key: "h11", vehicle: 11, renter: "renter.lilian", returned: 3, days: 1, renterSays: null, ownerSays: [5, null] },
  // Faith Chebet, Eldoret
  { key: "h12", vehicle: 15, renter: "renter.samuel", returned: 4, days: 3, renterSays: [4, "Solid car for the Iten road."], ownerSays: [5, "Took good care of it."] },
  // Otieno Ouma, Kisumu
  { key: "h13", vehicle: 20, renter: "renter.kevin", returned: 6, days: 2, renterSays: [4, "Fair price and a tidy car."], ownerSays: [4, "Back when he said he would be."] },
  // Wairimu Ndung'u, Nyeri
  { key: "h14", vehicle: 21, renter: "renter.lilian", returned: 10, days: 2, renterSays: [5, "Great little car for town."], ownerSays: null },
  { key: "h15", vehicle: 22, renter: "renter.amina", returned: 7, days: 2, renterSays: [4, "Good car. One tyre needed air."], ownerSays: [5, "Told me about the tyre straight away."] },
  // Jiji Car Hire, Nairobi
  { key: "h16", vehicle: 23, renter: "renter.david", returned: 10, days: 3, renterSays: [5, "Airport pick-up took five minutes."], ownerSays: [4, null] },
  { key: "h17", vehicle: 23, renter: "renter.joy", returned: 6, days: 2, renterSays: [3, "Car was good but I waited forty minutes for it."], ownerSays: [5, "Patient with us. Thank you."] },
  { key: "h18", vehicle: 26, renter: "renter.moses", returned: 9, days: 3, renterSays: [5, "Perfect for the Mara road."], ownerSays: [4, "Dusty, as you would expect. No damage."] },
  { key: "h19", vehicle: 26, renter: "renter.amina", returned: 4, days: 2, renterSays: null, ownerSays: null },
  // Rift Valley Transporters, Nakuru
  { key: "h20", vehicle: 42, renter: "renter.samuel", returned: 9, days: 3, renterSays: [4, "Strong pickup. Carried everything we needed."], ownerSays: [5, "Straightforward hire."] },
  { key: "h21", vehicle: 42, renter: "renter.fatma", returned: 4, days: 2, renterSays: [2, "Warning light came on the second day. They sorted it but we lost a morning."], ownerSays: [5, "Handled the delay very kindly."] },
  // Grace Mutua, Machakos
  { key: "h22", vehicle: 44, renter: "renter.caroline", returned: 9, days: 2, renterSays: [5, "Comfortable for a family of five."], ownerSays: [5, null] },
  { key: "h23", vehicle: 44, renter: "renter.kevin", returned: 3, days: 2, renterSays: [4, null], ownerSays: null },
  // Athi Plant Hire, Machakos
  { key: "h24", vehicle: 85, renter: "renter.david", returned: 5, days: 2, renterSays: [5, "The operator knew exactly what he was doing."], ownerSays: [5, "Site was ready when we arrived."] },
];

export const PARTS_ORDERS: SeedPartsOrder[] = [
  // Kamau Auto Spares, Nairobi
  { key: "p01", renter: "renter.amina", completed: 20, lines: [{ sku: "SEED-001", review: [5, "Genuine, and a fair price."] }, { sku: "SEED-002", review: [4, "Fits well."] }] },
  { key: "p02", renter: "renter.brian", completed: 14, lines: [{ sku: "SEED-001", review: [5, null] }] },
  { key: "p03", renter: "renter.caroline", completed: 11, lines: [{ sku: "SEED-004", review: [4, "Good pads, no squeal so far."] }] },
  { key: "p04", renter: "renter.lilian", completed: 8, lines: [{ sku: "SEED-004", review: [5, "Right part first time."] }, { sku: "SEED-006", review: null }] },
  { key: "p05", renter: "renter.david", completed: 6, lines: [{ sku: "SEED-007", review: [5, "Sealed and as described."] }] },
  // Thika Motor Parts, Kiambu
  { key: "p06", renter: "renter.kevin", completed: 17, lines: [{ sku: "SEED-012", review: [3, "Works, but the rubber boot was loose."] }] },
  { key: "p07", renter: "renter.joy", completed: 13, lines: [{ sku: "SEED-018", review: [4, "Starts first time every morning."] }] },
  { key: "p08", renter: "renter.amina", completed: 5, lines: [{ sku: "SEED-018", review: [5, "Fitted it at the shop for me."] }] },
  // Pwani Spares Centre, Mombasa
  { key: "p09", renter: "renter.fatma", completed: 15, lines: [{ sku: "SEED-020", review: [5, "Exactly what my mechanic asked for."] }, { sku: "SEED-026", review: [4, "Thick rubber, easy to clean."] }] },
  { key: "p10", renter: "renter.caroline", completed: 7, lines: [{ sku: "SEED-026", review: [2, "The back ones were too wide for my car."] }] },
  { key: "p11", renter: "renter.moses", completed: 9, lines: [{ sku: "SEED-023", review: [5, "Noise is gone."] }] },
  // Eldoret Genuine Parts, Uasin Gishu
  { key: "p12", renter: "renter.samuel", completed: 12, lines: [{ sku: "SEED-027", review: [5, null] }, { sku: "SEED-033", review: [4, "Bright, and simple to fit."] }] },
  { key: "p13", renter: "renter.kevin", completed: 4, lines: [{ sku: "SEED-027", review: [4, "Good filter. The shop opens late on Saturdays."] }] },
];
