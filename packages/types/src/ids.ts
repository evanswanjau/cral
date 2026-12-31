/**
 * ID prefixes from the platform API spec §2. Every table's primary key is a
 * prefixed ULID (26 chars after the prefix), never an auto-increment integer.
 */
export const ID_PREFIXES = {
  user: "usr",
  merchant: "mer",
  vehicle: "veh",
  document: "doc",
  booking: "bkg",
  handover: "hnd",
  payment: "pay",
  deposit: "dep",
  payoutRun: "pot",
  invoice: "inv",
  dispute: "dsp",
  review: "rev",
  file: "fil",
  campaign: "cmp",
  // Internal entities not named in spec §2's identifier list, but built on
  // the same convention. "passwordResetToken" reuses "prt" from the spec's
  // own §6 example payload ("token": "prt_8Kd…").
  auditLog: "aud",
  session: "ses",
  otpCode: "otp",
  passwordResetToken: "prt",
  twoFactorChallenge: "tfc",
  recoveryCode: "rcv",
  // Onboarding-reminder log rows (spec §9) — an internal entity, no prefix
  // named in the spec's own identifier list.
  merchantOnboardingReminder: "obr",
  // Vehicle-listing review-history rows (portal Vehicles screen) — an
  // internal entity, no prefix named in the spec's own identifier list.
  vehicleEvent: "vev",
  // Booking review-history rows (portal Bookings screen), same pattern as
  // vehicleEvent above — an internal entity, no prefix named in the spec.
  bookingEvent: "bev",
  // Payout-run lines and merchant payout queries — internal entities, no
  // prefix named in the spec's own identifier list. The run itself uses the
  // spec's "pot_".
  payoutRunLine: "ptl",
  payoutQuery: "ptq",
  // A merchant's post-hire report against a booking (spec §28's
  // "insurance claim handoff" gap): either a claim against the held
  // deposit, or a no-money conduct report. Escalates to a Dispute (dsp_)
  // only once it exceeds what the deposit can cover.
  bookingReport: "bkr",
  // Merchant portal Notifications — the feed row a merchant sees, and the
  // per-category channel preference behind it. Internal entities, no
  // prefix named in the spec's own identifier list.
  notification: "ntf",
  notificationPreference: "npr",
  // A merchant's request to change locked profile fields after onboarding
  // submission - an admin approves it and the account goes back to review.
  // Internal entity, no prefix named in the spec's own identifier list.
  profileChangeRequest: "pcr",
  // Admin (Ops) console — spec §8's separate audience. Its own identity
  // store, kept apart from `users`/`sessions` so a compromise of the public
  // auth path can't reach Ops. Internal entities, no prefix in the spec's
  // own identifier list.
  adminUser: "adm",
  adminSession: "ads",
  adminLoginChallenge: "alc",
  // Admin (Ops) console — bulk Communications (compose/templates/logs).
  // Internal entities, no prefix in the spec's own identifier list.
  commsTemplate: "cst",
  commsRun: "cmr",
  // Money sent back to a renter. Its own entity rather than a status on
  // `payment_requests`, because a refund is a separate movement of money
  // that can fail on its own and be retried without touching the record
  // of the payment it reverses. Needed since 2026-09-20, when payment
  // moved ahead of the owner's decision.
  refund: "rfd",
  // A towing/recovery request under the "Services" umbrella (owner's call,
  // 2026-09-23) — CRAL-dispatched, not a vehicle-hire booking, so its own
  // entity rather than a `bookings` row. Internal entity, no prefix named
  // in the spec's own identifier list.
  serviceRequest: "svc",
  // Money CRAL sends out through a bank rail - a merchant payout or a
  // renter refund. One row per attempt; the payout run or refund it pays
  // keeps its own record. Internal entity.
  disbursement: "dsb",
  // A driver a merchant lists for hire (owner's call, 2026-10-18) - their
  // own person or someone they employ. Belongs to exactly one merchant.
  driver: "drv",
  // The consent code a sales agent asks the owner for before an assist
  // session (Phase 3, PR AG3). Internal entity.
  assistChallenge: "asc",
  // A merchant's physical premises - a garage (Phase 4, PR GS1) or, from
  // PT1, a parts shop. Its own record, reviewed after a real visit, the
  // way a driver is. Photos of it are their own rows, kept out of
  // `documents` so no account-document query can mistake one for an ID.
  outlet: "out",
  outletPhoto: "olp",
  // Phase 4 GS2: a customer's own car ("My cars"), a request for a quote
  // on it, and a garage's itemised quote with one row per line.
  customerCar: "car",
  quoteRequest: "rfq",
  quote: "quo",
  quoteLine: "qln",
  // Phase 4 GS3: a paid garage job. Accepting a quote creates one; the
  // customer pays CRAL, the garage is paid out after confirmation.
  order: "ord",
  // Phase 6 CS1: a car a merchant lists for sale, and its photos and
  // logbook (own rows, kept out of `documents` like outlet photos).
  saleListing: "sal",
  saleListingFile: "slf",
  // Phase 6 CS2: a buyer's report of a live listing, for Ops.
  saleListingReport: "slr",
  // Phase 6 CS3c: a buyer's request to view a car for sale. Old rows only.
  saleViewing: "svw",
  // Phase 6 CS3d: a recorded sale of a car for sale. Old rows only.
  saleRecord: "sar",
  // Phase 6 CS4: a paid boost (placement for N days) on a car for sale.
  saleBoost: "sbo",
  // Phase 5 PT3: CRAL-owned reference lists for the parts store - the part
  // categories merchants file products under, and the makes and models
  // that fitment and "fits my car" use.
  partCategory: "pct",
  vehicleMake: "vmk",
  vehicleModel: "vmd",
  // Phase 5 PT4: a merchant's product in the parts store, its photos, the
  // cars it fits, and every change to its stock.
  partsProduct: "prd",
  partsProductPhoto: "pph",
  partsFitment: "pft",
  stockMovement: "psm",
  // Phase 5 PT5: a customer's report of a live parts product, for Ops.
  partsProductReport: "ppr",
  // Phase 5 PT7: a parts checkout (one cart, one M-Pesa payment), its
  // shops and lines, and the lines of the part orders it splits into.
  checkout: "chk",
  checkoutShop: "cks",
  checkoutItem: "cki",
  orderItem: "oit",
  // Phase 5 PT10: a customer's review of a part they bought.
  partsReview: "prv",
  // Phase 7 R3: a "Notify me" contact for a service not launched yet.
  launchInterest: "lin",
  /** An Ops note on a booking (the Portal detail page, 2026-12-17). */
  bookingNote: "bnt",
  /** A staff notification in the Portal bell (2026-12-17). */
  adminNotification: "anf",
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** True if `value` is a well-formed `<prefix>_<ulid>` id, optionally for a specific kind. */
export function isPrefixedId(value: string, kind?: IdKind): boolean {
  const [prefix, ulid] = value.split("_");
  if (!prefix || !ulid) return false;
  if (kind && prefix !== ID_PREFIXES[kind]) return false;
  if (!kind && !Object.values(ID_PREFIXES).includes(prefix as (typeof ID_PREFIXES)[IdKind])) {
    return false;
  }
  return ULID_RE.test(ulid);
}
