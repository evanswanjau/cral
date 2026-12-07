import type { CatalogVehicleDetail } from "../catalog-api.js";

const KES = (amount: number) => ({ amount, currency: "KES" });

/** A live, non-sample car listing for the C2 detail tests; override what a test is about. */
export function detail(over: Partial<CatalogVehicleDetail> = {}): CatalogVehicleDetail {
  return {
    id: "veh_1",
    listing_ref: "H-261201-003",
    make: "Toyota",
    model: "Axio",
    year: "2016",
    category: "sedan",
    registration: "KDA 123A",
    transmission: "automatic",
    fuel: "petrol",
    colour: null,
    seats: 5,
    truck_type: null,
    payload_kg: null,
    machine_type: null,
    registration_kind: "plate",
    chauffeured: false,
    county: "Nairobi",
    daily_rate: KES(450000),
    hiring_unit: "day",
    hourly_rate: null,
    trip_rate: null,
    km_rate: null,
    tonne_rate: null,
    minimum_charge: null,
    quoted: false,
    sample: false,
    verified: false,
    primary_photo_url: null,
    owner: { display_name: "Wanjiru", since: "2025-03-01T00:00:00.000Z", listed_count: 1, rating: null },
    created_at: "2026-12-01T00:00:00.000Z",
    minimum_hire_days: 1,
    photo_urls: [],
    documents_cleared: [
      { kind: "logbook", label: "Logbook", cleared: true },
      { kind: "comprehensive_insurance", label: "Comprehensive insurance", cleared: false },
      { kind: "tracker_certificate", label: "Tracker certificate", cleared: true },
    ],
    owner_rating: null,
    rating: null,
    reviews: [],
    ...over,
  };
}
