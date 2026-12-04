import "../lib/load-env.js";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import { db } from "../db/client.js";
import { generateId } from "../lib/ids.js";
import { hashPassword } from "../lib/password.js";
import { writeAuditEntry } from "../lib/audit.js";
import { nairobiDayKey } from "../lib/dates.js";
import { createStorageAdapter, type StorageAdapter } from "../adapters/storage/index.js";
import { SEED_EMAIL_DOMAIN } from "./seed-hire-fleet.js";
import { fixturePdf } from "./seed-fixture-pdf.js";
import {
  COLOURS,
  EXTRAS,
  FAULTS,
  MODEL_MIX,
  SALE_MODELS,
  SEED_SALES_PLATE_SQL_PATTERN,
  SELLERS,
  SLOTS,
  VIEWING_AREAS,
  salePlate,
  type SaleModelKey,
  type SaleSeller,
} from "./seed-sales-data.js";

/**
 * `npm run seed:sales -w apps/api [-- --dry-run | --clear | --server | --sample]`
 *
 * Cars for sale for local dev (PR CS3a of `docs/plans/buy-and-sell-cars.md`):
 * 100 live sale listings and 10 in other states (3 draft, 3 waiting for
 * review, 2 with changes asked, 2 sold) from 10 approved sellers, 5 dealers
 * and 5 private, across 10 counties. Prices about KES 500,000 to 9,000,000 as
 * bigint cents, years and mileage that fit, locally and foreign used (only
 * 2019 or newer can be foreign used, the 8-year import rule), most
 * negotiable, a few with a bank claim on the logbook (`encumbered`).
 *
 * Photos: 4 per listing from the free-licence pool in
 * `seed-assets/vehicles/` (see its `CREDITS.md`), the model's own folder
 * plus its older flat photo, so every photo shows that make and model. The
 * pool has 4 to 7 photos per model, so listings of the same model share
 * photos (each starts from a different one); there is no set of photos of
 * its own per listing, as `seed:hire` has. Each listing has a placeholder
 * logbook PDF that reads "not a real document".
 *
 * Viewing requests (CS3c): 15 from 5 seed buyers
 * (`sales.buyer<N>@cral-seed.test`, no phone) on the first 8 live listings,
 * in every state: 6 waiting (2 of them over a day), 4 confirmed, 2
 * declined, 1 cancelled by the buyer, 1 lapsed, 1 done. Each run replaces
 * the seed buyers' requests, so the dates stay relative to today.
 *
 * Safety, enforced before anything is read or written:
 * - refuses `NODE_ENV=production`, any database but `cral_dev`/`cral_test`,
 *   a checkout under `/srv/cral/` (production), and a non-local database
 *   host unless `--server` is passed (the dev VPS run, which also needs
 *   `SEED_HIRE_PASSWORD`);
 * - refuses unless `SMS_ADAPTER` is `console` (or unset);
 * - every seller is `sales.<key>@cral-seed.test` with no phone at all;
 *   plates are `KZX 001S`-`KZX 110S`;
 * - re-runnable: users upsert by email, listings by plate, files by a fixed
 *   key; `--clear` removes exactly the sellers and listings this made, and
 *   refuses while a seller holds anything else or a listing has a report.
 *
 * `--sample` (owner's call, 2026-12-03, `docs/decisions/admin-ops.md`
 * "Sample listings on production") is the one run allowed on production:
 * only the 100 live listings (no draft, review, changes-asked or sold
 * ones, so the Ops queue gets nothing fake), no seed buyers and no viewing
 * requests. The sellers get `is_sample` and a random password that is
 * never printed or kept, so every car shows tagged and the API refuses a
 * viewing request on it. It skips the database allowlist, the `/srv/cral`
 * checkout check and the SMS adapter check (nothing here sends a message).
 * A sample run refuses sellers that already exist as real ones, and the
 * other way round.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = join(__dirname, "seed-assets", "vehicles");
const KEY_PREFIX = "seed-sales/";
const ALLOWED_DATABASES = ["cral_dev", "cral_test"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
const OWNER_DOCS = ["national_id", "kra_pin"] as const;
const COMPANY_DOCS = ["certificate_of_incorporation", "company_kra_pin", "cr12"] as const;
const PHOTOS_PER_LISTING = 4;
const LIVE_COUNT = 100;
const THIS_YEAR = 2026;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const CLEAR = args.has("--clear");
const SERVER = args.has("--server");
const SAMPLE = args.has("--sample");

// eslint-disable-next-line no-console
const say = (line = ""): void => console.log(line);

// ---------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------

function refuse(reason: string): never {
  console.error(`seed:sales refused: ${reason}`);
  process.exit(1);
}

function assertSafeTarget(): void {
  const known = new Set(["--dry-run", "--clear", "--server", "--sample"]);
  for (const a of args) if (!known.has(a)) refuse(`unknown option ${a}.`);
  if (DRY_RUN && CLEAR) refuse("pick one of --dry-run and --clear.");
  if (process.env.NODE_ENV === "production" && !SAMPLE) refuse("NODE_ENV is production. Production takes --sample runs only.");

  const sms = process.env.SMS_ADAPTER ?? "console";
  if (!SAMPLE && sms !== "console") refuse(`SMS_ADAPTER is "${sms}". Run with SMS_ADAPTER=console.`);

  const raw = process.env.DATABASE_URL;
  if (!raw) refuse("DATABASE_URL is not set.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse("DATABASE_URL is not a URL.");
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!SAMPLE && !ALLOWED_DATABASES.includes(database)) {
    refuse(`database "${database}" is not one of ${ALLOWED_DATABASES.join(", ")}.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!SAMPLE && !LOCAL_HOSTS.includes(host) && !SERVER) {
    refuse(`database host "${host}" is not local. Pass --server for the dev VPS run.`);
  }

  for (const path of SAMPLE ? [] : [process.cwd(), __dirname]) {
    const p = resolve(path).replace(/\\/g, "/");
    if (p === "/srv/cral" || p.startsWith("/srv/cral/")) refuse(`running from the production checkout (${p}).`);
  }

  if (SERVER && !SAMPLE && !DRY_RUN && !CLEAR && !process.env.SEED_HIRE_PASSWORD) {
    refuse("set SEED_HIRE_PASSWORD for a --server run, so the dev accounts don't share a password from the repo.");
  }
}

function storageLine(): string {
  const kind = process.env.STORAGE_ADAPTER ?? "local";
  if (kind === "b2") return `b2, bucket "${process.env.B2_BUCKET ?? "(unset)"}"`;
  return `local, ${resolve(process.env.STORAGE_LOCAL_DIR ?? "./.local-storage")}`;
}

// ---------------------------------------------------------------------
// The listings, built from the data file
// ---------------------------------------------------------------------

/** Small fixed-seed generator, so every run builds the same cars. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
const roundTo = (n: number, step: number): number => Math.round(n / step) * step;

export type SaleStatusSeeded = "live" | "draft" | "pending" | "action" | "sold";

export interface SaleSpec {
  index: number;
  plate: string;
  seller: string;
  model: SaleModelKey;
  status: SaleStatusSeeded;
  note: string | null;
  partial: boolean;
  year: number;
  mileageKm: number;
  fuel: "petrol" | "diesel" | "hybrid";
  colour: string;
  importStatus: "locally_used" | "foreign_used";
  accident: "none" | "minor" | "major";
  knownFaults: string;
  encumbered: boolean;
  priceKes: number;
  negotiable: boolean;
  county: string;
  viewingArea: string;
  description: string;
}

/** The 100 models in a fixed shuffled order, so each county gets a spread. */
function liveModels(): SaleModelKey[] {
  const out: SaleModelKey[] = [];
  for (const [k, n] of Object.entries(MODEL_MIX) as [SaleModelKey, number][]) for (let i = 0; i < n; i++) out.push(k);
  const r = rng(7);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function describe(spec: Omit<SaleSpec, "description">, seller: SaleSeller, r: () => number): string {
  const m = SALE_MODELS[spec.model];
  const first =
    spec.importStatus === "foreign_used"
      ? `${spec.year} ${m.make} ${m.model}, foreign used, not yet registered in Kenya. ${spec.mileageKm.toLocaleString("en-KE")} km on the clock.`
      : `${spec.year} ${m.make} ${m.model}, locally used, ${spec.mileageKm.toLocaleString("en-KE")} km.`;
  const middle =
    seller.ownerType === "company"
      ? pick(r, ["Trade-ins considered.", "Viewing at our yard, Monday to Saturday.", "Clean interior, new tyres fitted this year."])
      : pick(r, ["Selling because I'm relocating.", "Upgrading to a bigger car.", "Daily driver, clean interior.", "Used mostly for town driving."]);
  const bank = spec.encumbered ? " The logbook has a bank's claim on it; the balance is cleared from the sale price at transfer." : "";
  return `${first} ${middle}${bank}`;
}

function buildSpec(
  index: number,
  model: SaleModelKey,
  seller: string,
  county: string,
  status: SaleStatusSeeded,
  extra: { note?: string; partial?: boolean },
): SaleSpec {
  const r = rng(2026 + index * 101);
  const m = SALE_MODELS[model];
  const sellerRow = SELLERS.find((s) => s.key === seller)!;
  const span = m.years[1] - m.years[0];
  const year = m.years[0] + Math.min(span, Math.floor(Math.pow(r(), 0.55) * (span + 1)));
  const t = span === 0 ? 1 : (year - m.years[0]) / span;

  const encumbered = status === "live" && index % 17 === 5;
  const localOnly = "localOnly" in m && m.localOnly === true;
  const importStatus = !localOnly && !encumbered && year >= 2019 && r() < 0.9 ? "foreign_used" : "locally_used";
  const roll = r();
  const accident = importStatus === "foreign_used" ? "none" : roll < 0.78 ? "none" : roll < 0.95 ? "minor" : "major";

  const age = THIS_YEAR - year;
  const mileageKm =
    importStatus === "foreign_used"
      ? roundTo(35_000 + r() * 55_000, 1_000)
      : roundTo(Math.max(1, age) * m.kmPerYear * (0.75 + r() * 0.5), 1_000);

  let price = m.price[0] + t * (m.price[1] - m.price[0]);
  if (importStatus === "foreign_used") price *= 1.07;
  if (accident === "minor") price *= 0.95;
  if (accident === "major") price *= 0.82;
  price *= 0.95 + r() * 0.1;
  const priceKes = price < 1_000_000 ? roundTo(price, 5_000) : roundTo(price, 10_000);

  const hybridShare = "hybridShare" in m ? m.hybridShare : 0;
  const fuel = r() < hybridShare ? "hybrid" : m.fuel;
  const faultRoll = r();
  const knownFaults =
    accident === "major"
      ? "Repaired after a front-end collision in 2023; bonnet and bumper resprayed."
      : faultRoll < 0.68
        ? "None known."
        : pick(r, FAULTS);

  const base = {
    index,
    plate: salePlate(index),
    seller,
    model,
    status,
    note: extra.note ?? null,
    partial: extra.partial ?? false,
    year,
    mileageKm,
    fuel,
    colour: pick(r, COLOURS),
    importStatus,
    accident,
    knownFaults,
    encumbered,
    priceKes,
    negotiable: r() < 0.72,
    county,
    viewingArea: pick(r, VIEWING_AREAS[county] ?? [county]),
  } satisfies Omit<SaleSpec, "description">;
  return { ...base, description: describe(base, sellerRow, r) };
}

export function buildListings(): SaleSpec[] {
  const models = liveModels();
  const places: [string, string][] = [];
  for (const [seller, county, n] of SLOTS) for (let i = 0; i < n; i++) places.push([seller, county]);
  if (models.length !== LIVE_COUNT || places.length !== LIVE_COUNT) {
    refuse(`MODEL_MIX gives ${models.length} and SLOTS ${places.length} live listings; both must be ${LIVE_COUNT}.`);
  }
  const out = models.map((model, i) => buildSpec(i, model, places[i]![0], places[i]![1], "live", {}));
  // A sample run seeds only live cars: a fake draft or review would land in the Ops queue.
  if (!SAMPLE) EXTRAS.forEach((e, i) => out.push(buildSpec(LIVE_COUNT + i, e.model, e.seller, e.county, e.status, e)));
  return out;
}

// ---------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------

interface PoolPhoto {
  name: string;
  body: Buffer;
}

/** Every photo each model can use, checked present and distinct before any write. */
function loadPools(): Map<SaleModelKey, PoolPhoto[]> {
  const pools = new Map<SaleModelKey, PoolPhoto[]>();
  const seen = new Map<string, string>();
  for (const [key, m] of Object.entries(SALE_MODELS) as [SaleModelKey, (typeof SALE_MODELS)[SaleModelKey]][]) {
    const names: string[] = [];
    for (let n = 1; existsSync(join(ASSETS_DIR, m.photos, `${n}.jpg`)); n++) names.push(`${m.photos}/${n}.jpg`);
    if ("flat" in m && m.flat) names.push(`${m.flat}.jpg`);
    const pool = names.map((name) => {
      const path = join(ASSETS_DIR, name);
      if (!existsSync(path)) refuse(`missing photo ${path}.`);
      const body = readFileSync(path);
      const hash = createHash("sha256").update(body).digest("hex");
      const twin = seen.get(hash);
      if (twin) refuse(`${name} is the same image as ${twin}.`);
      seen.set(hash, name);
      return { name, body };
    });
    if (pool.length < PHOTOS_PER_LISTING) refuse(`${key} has ${pool.length} photos; a listing needs ${PHOTOS_PER_LISTING}.`);
    pools.set(key, pool);
  }
  return pools;
}

/** Listing `spec`'s photos: its model's pool, starting one further on for each earlier listing of the model. */
function photosFor(spec: SaleSpec, all: SaleSpec[], pools: Map<SaleModelKey, PoolPhoto[]>): PoolPhoto[] {
  const pool = pools.get(spec.model)!;
  const k = all.slice(0, spec.index).filter((s) => s.model === spec.model).length;
  const count = spec.partial ? 2 : PHOTOS_PER_LISTING;
  return Array.from({ length: count }, (_, j) => pool[(k + j) % pool.length]!);
}

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

let storage: StorageAdapter | null = null;
const getStorage = (): StorageAdapter => (storage ??= createStorageAdapter());
const emailFor = (key: string): string => `sales.${key}${SEED_EMAIL_DOMAIN}`;
const plateSlug = (plate: string): string => plate.toLowerCase().replace(/\s+/g, "-");
const daysAgo = (n: number): Date => new Date(Date.now() - n * DAY_MS);
const seq = (i: number, width = 3): string => String(i + 1).padStart(width, "0");

/** Seed buyers for viewing requests. No phone: a seeded request skips the phone check the API makes. */
const BUYERS = [
  { key: "buyer1", fullName: "Achieng Otieno" },
  { key: "buyer2", fullName: "Brian Kiprotich" },
  { key: "buyer3", fullName: "Mercy Njeri" },
  { key: "buyer4", fullName: "Hassan Abdi" },
  { key: "buyer5", fullName: "Faith Mwende" },
] as const;

type ViewingState = "requested" | "confirmed" | "declined" | "cancelled" | "lapsed" | "done";
/** [buyer index, live listing index, state, created hours ago, day offset of the preferred day]. */
const VIEWINGS: [number, number, ViewingState, number, number][] = [
  [0, 0, "requested", 3, 1],
  [1, 0, "requested", 30, 2],
  [2, 1, "requested", 5, 0],
  [3, 2, "requested", 40, 3],
  [4, 3, "requested", 1, 4],
  [0, 4, "requested", 8, 2],
  [1, 1, "confirmed", 26, 1],
  [2, 2, "confirmed", 50, 2],
  [3, 5, "confirmed", 20, 3],
  [4, 6, "confirmed", 12, 1],
  [0, 7, "declined", 72, 2],
  [3, 0, "declined", 60, 1],
  [4, 4, "cancelled", 48, 2],
  [2, 6, "lapsed", 9 * 24, -2],
  [1, 3, "done", 5 * 24, -3],
];
const VIEWING_MESSAGES = [
  "Can I bring my mechanic along?",
  "Is the price open to discussion?",
  "I can come after work if that suits you.",
  null,
  "Has the car had its service recently?",
];

/** Upsert a seed user by email. Never a phone number, never a verified phone. */
async function ensureUser(
  trx: Knex.Transaction,
  input: { email: string; fullName: string; passwordHash: string; role?: "merchant" | "customer" },
): Promise<{ id: string; created: boolean }> {
  const existing = await trx("users").where({ email: input.email }).first("id");
  const fields = {
    full_name: input.fullName,
    phone: null,
    phone_verified: false,
    two_factor_enabled: false,
    two_factor_phone: null,
    email_verified: true,
    roles: [input.role ?? "merchant"],
    status: "active",
    terms_accepted_version: "2026-06-01",
    terms_accepted_at: daysAgo(90),
  };
  if (existing) {
    await trx("users").where({ id: existing.id }).update(fields);
    return { id: existing.id as string, created: false };
  }
  const id = generateId("user");
  await trx("users").insert({ id, email: input.email, password_hash: input.passwordHash, ...fields });
  return { id, created: true };
}

/** One merchant document (fixture PDF), unless its fixed key is already there. */
async function ensureMerchantDoc(trx: Knex.Transaction, merchantId: string, sellerKey: string, kind: string): Promise<boolean> {
  const key = `${KEY_PREFIX}merchants/${sellerKey}/${kind}.pdf`;
  if (await trx("documents").where({ storage_key: key }).first("id")) return false;
  const body = fixturePdf(kind);
  await getStorage().putObject({ key, body, contentType: "application/pdf" });
  await trx("documents").insert({
    id: generateId("document"),
    merchant_id: merchantId,
    user_id: null,
    vehicle_id: null,
    kind,
    storage_key: key,
    original_name: `${kind}.pdf`,
    size_bytes: body.length,
    content_type: "application/pdf",
    review_state: "ok",
    reviewed_at: new Date(),
    expires_at: null,
  });
  return true;
}

/** Status timestamps that tell a believable story for each state. */
function timeline(spec: SaleSpec): {
  created_at: Date;
  submitted_at: Date | null;
  decided_at: Date | null;
  live_at: Date | null;
  sold_at: Date | null;
} {
  // Millisecond-distinct per listing, so a newest-first cursor never ties.
  const offset = spec.index * 37_000;
  const at = (days: number): Date => new Date(Date.now() - days * DAY_MS - offset);
  switch (spec.status) {
    case "live": {
      const submitted = at(3 + ((spec.index * 7) % 55));
      const decided = new Date(submitted.getTime() + 20 * HOUR_MS);
      return { created_at: new Date(submitted.getTime() - 2 * HOUR_MS), submitted_at: submitted, decided_at: decided, live_at: decided, sold_at: null };
    }
    case "draft":
      return { created_at: at(1 + (spec.index % 4)), submitted_at: null, decided_at: null, live_at: null, sold_at: null };
    case "pending": {
      const submitted = at(1 + (spec.index % 2));
      return { created_at: new Date(submitted.getTime() - 3 * HOUR_MS), submitted_at: submitted, decided_at: null, live_at: null, sold_at: null };
    }
    case "action": {
      const submitted = at(6);
      return { created_at: new Date(submitted.getTime() - 3 * HOUR_MS), submitted_at: submitted, decided_at: at(5), live_at: null, sold_at: null };
    }
    case "sold": {
      const submitted = at(45);
      const decided = new Date(submitted.getTime() + 20 * HOUR_MS);
      return { created_at: new Date(submitted.getTime() - 2 * HOUR_MS), submitted_at: submitted, decided_at: decided, live_at: decided, sold_at: at(4) };
    }
  }
}

/** Seeded listings: a KZX...S plate on a seed seller. */
function seededListingQuery(): Knex.QueryBuilder {
  return db("sale_listings as l")
    .join("merchants as m", "m.id", "l.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .whereIn(
      "u.email",
      SELLERS.map((s) => emailFor(s.key)),
    )
    .whereRaw("l.registration ~ ?", [SEED_SALES_PLATE_SQL_PATTERN]);
}

// ---------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------

async function seed(): Promise<void> {
  // Loaded only after the safety checks: the service's imports build the
  // SMS adapter, which would reach for the real provider's settings.
  const { nextSaleRef } = await import("../modules/sale-listings/service.js");
  const specs = buildListings();
  const pools = loadPools();
  // A sample seller's password is random and never printed: nobody signs in as one.
  const password = SAMPLE ? randomBytes(24).toString("base64url") : (process.env.SEED_HIRE_PASSWORD ?? "CralSeed2026!");
  const passwordHash = await hashPassword(password);
  const counts = { viewings: 0, usersCreated: 0, listingsCreated: 0, listingsUpdated: 0, filesUploaded: 0, filesRemoved: 0, docsUploaded: 0 };
  const uploaded: string[] = [];
  const staleKeys: string[] = [];

  try {
    await db.transaction(async (trx) => {
      // A KZX...S plate on someone else's merchant means the series isn't
      // ours alone on this database: stop rather than touch their listing.
      const foreign = await trx("sale_listings as l")
        .join("merchants as m", "m.id", "l.merchant_id")
        .join("users as u", "u.id", "m.user_id")
        .whereRaw("l.registration ~ ?", [SEED_SALES_PLATE_SQL_PATTERN])
        .whereNotIn(
          "u.email",
          SELLERS.map((s) => emailFor(s.key)),
        )
        .select("l.registration");
      if (foreign.length) {
        throw new Error(`plates ${foreign.map((r) => r.registration).join(", ")} belong to a non-seed merchant; nothing written.`);
      }

      const merchantIds = new Map<string, string>();
      for (const [i, s] of SELLERS.entries()) {
        const user = await ensureUser(trx, { email: emailFor(s.key), fullName: `${s.firstName} ${s.surname}`, passwordHash });
        if (user.created) counts.usersCreated++;
        const company = s.ownerType === "company";
        const fields = {
          owner_type: s.ownerType,
          company_name: s.companyName ?? null,
          trading_name: s.companyName ?? null,
          company_cert_no: company ? `PVT-SALE${seq(i)}` : null,
          company_kra: company ? `P05110${seq(i, 4)}S` : null,
          first_name: s.firstName,
          surname: s.surname,
          national_id: `9910${seq(i, 4)}`,
          kra_pin: `A99100${seq(i, 4)}S`,
          payout_same: true,
          payout_method: "mpesa",
          payout_detail: null,
          onboarding_step: 5,
          onboarding_max_step: 5,
          onboarding_screen: "done",
          onboarding_submitted: true,
          merchant_terms_accepted_version: "2026-06-01",
          merchant_terms_accepted_at: daysAgo(90),
          sms_opt_out: true,
          sells_only: true,
          is_sample: SAMPLE,
        };
        const existing = await trx("merchants").where({ user_id: user.id }).first("id", "approved_at", "is_sample");
        let merchantId: string;
        if (existing && Boolean(existing.is_sample) !== SAMPLE) {
          throw new Error(
            `seller ${emailFor(s.key)} is ${existing.is_sample ? "a sample" : "a real"} merchant; ` +
              `${SAMPLE ? "a --sample run" : "a run without --sample"} never mixes the two. Nothing written.`,
          );
        }
        if (existing) {
          merchantId = existing.id as string;
          await trx("merchants")
            .where({ id: merchantId })
            .update({ ...fields, approved_at: existing.approved_at ?? daysAgo(80) });
        } else {
          merchantId = generateId("merchant");
          await trx("merchants").insert({ id: merchantId, user_id: user.id, ...fields, approved_at: daysAgo(80) });
        }
        merchantIds.set(s.key, merchantId);
        for (const kind of company ? [...OWNER_DOCS, ...COMPANY_DOCS] : [...OWNER_DOCS]) {
          if (await ensureMerchantDoc(trx, merchantId, s.key, kind)) counts.docsUploaded++;
        }
      }

      for (const spec of specs) {
        const m = SALE_MODELS[spec.model];
        const merchantId = merchantIds.get(spec.seller);
        if (!merchantId) throw new Error(`listing ${spec.plate} names unknown seller ${spec.seller}; nothing written.`);
        const when = timeline(spec);
        const fields = {
          merchant_id: merchantId,
          body_type: m.body,
          make: m.make,
          model: m.model,
          year: spec.year,
          mileage_km: spec.mileageKm,
          transmission: m.transmission,
          fuel: spec.fuel,
          engine_cc: m.engineCc,
          colour: spec.colour,
          import_status: spec.importStatus,
          accident_history: spec.accident,
          known_faults: spec.knownFaults,
          encumbered: spec.encumbered,
          asking_price_amount: spec.priceKes * 100,
          asking_price_currency: "KES",
          negotiable: spec.negotiable,
          county: spec.county,
          viewing_area: spec.viewingArea,
          description: spec.description,
          status: spec.status,
          reviewer_note: spec.note,
          review_assignee: null,
          submitted_at: when.submitted_at,
          decided_at: when.decided_at,
          live_at: when.live_at,
          sold_at: when.sold_at,
        };

        const existing = await trx("sale_listings")
          .where({ registration: spec.plate })
          .whereIn("merchant_id", [...merchantIds.values()])
          .orderBy("created_at", "desc")
          .first("id");
        let listingId: string;
        if (existing) {
          listingId = existing.id as string;
          await trx("sale_listings").where({ id: listingId }).update({ ...fields, updated_at: new Date() });
          counts.listingsUpdated++;
        } else {
          listingId = generateId("saleListing");
          await trx("sale_listings").insert({
            id: listingId,
            ref: await nextSaleRef(trx),
            registration: spec.plate,
            created_at: when.created_at,
            ...fields,
          });
          counts.listingsCreated++;
        }

        // Files under fixed keys, so a re-run finds them; any other seed
        // file on this listing (an older mix) is removed.
        const base = `${KEY_PREFIX}listings/${plateSlug(spec.plate)}/`;
        const wanted: { kind: "photo" | "logbook"; key: string; name: string; body: Buffer; contentType: string }[] = photosFor(spec, specs, pools).map((p, j) => ({
          kind: "photo",
          key: `${base}photo-${j + 1}-${p.name.replace(/[/.]/g, "-")}.jpg`,
          name: `photo-${j + 1}.jpg`,
          body: p.body,
          contentType: "image/jpeg",
        }));
        if (!spec.partial) {
          wanted.push({ kind: "logbook", key: `${base}logbook.pdf`, name: "logbook.pdf", body: fixturePdf("logbook"), contentType: "application/pdf" });
        }
        const have = (await trx("sale_listing_files")
          .where({ sale_listing_id: listingId })
          .where("storage_key", "like", `${KEY_PREFIX}%`)
          .select("id", "storage_key")) as { id: string; storage_key: string }[];
        const wantedKeys = new Set(wanted.map((w) => w.key));
        const stale = have.filter((h) => !wantedKeys.has(h.storage_key));
        if (stale.length) {
          await trx("sale_listing_files").whereIn("id", stale.map((s) => s.id)).delete();
          staleKeys.push(...stale.map((s) => s.storage_key));
          counts.filesRemoved += stale.length;
        }
        const haveKeys = new Set(have.map((h) => h.storage_key));
        for (const [j, w] of wanted.entries()) {
          if (haveKeys.has(w.key)) continue;
          await getStorage().putObject({ key: w.key, body: w.body, contentType: w.contentType });
          uploaded.push(w.key);
          await trx("sale_listing_files").insert({
            id: generateId("saleListingFile"),
            sale_listing_id: listingId,
            merchant_id: merchantId,
            kind: w.kind,
            storage_key: w.key,
            original_name: w.name,
            content_type: w.contentType,
            size_bytes: w.body.length,
            // Upload order is display order (oldest first).
            created_at: new Date(when.created_at.getTime() + (j + 1) * 1000),
          });
          counts.filesUploaded++;
        }
      }

      if (!SAMPLE) counts.viewings = await seedViewings(trx, passwordHash);

      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "seed.sales.run",
        entityType: "seed",
        entityId: "seed-sales",
        after: { ...counts, listings: specs.length, sellers: SELLERS.length },
      });
    });
  } catch (error) {
    // The rows rolled back; take the files this run stored with them.
    for (const key of uploaded) await getStorage().deleteObject(key).catch(() => undefined);
    throw error;
  }

  // Storage after the commit, so the database never points at a missing file.
  for (const key of staleKeys) {
    await getStorage()
      .deleteObject(key)
      .catch((error: Error) => console.error(`  could not delete ${key}: ${error.message}`));
  }

  say(`seed:sales done. Storage: ${storageLine()}.`);
  say(
    `Listings: ${counts.listingsCreated} added, ${counts.listingsUpdated} updated. ${counts.usersCreated} new sellers; ` +
      `${counts.filesUploaded} listing files and ${counts.docsUploaded} seller documents uploaded, ${counts.filesRemoved} old files removed.`,
  );
  await printDatabaseCounts();
  say();
  if (SAMPLE) {
    say("Sample sellers (is_sample; random password, not kept - nobody signs in as them). No buyers or viewing requests made.");
    return;
  }
  say(`Sellers (password ${process.env.SEED_HIRE_PASSWORD ? "from SEED_HIRE_PASSWORD" : "CralSeed2026!"}):`);
  for (const s of SELLERS) say(`  ${emailFor(s.key)}${s.companyName ? `  (${s.companyName})` : ""}`);
  say(`Buyers (same password), ${counts.viewings} viewing requests:`);
  for (const b of BUYERS) say(`  ${emailFor(b.key)}  (${b.fullName})`);
}

/**
 * Replace the seed buyers' viewing requests with the VIEWINGS set, dated
 * from now. Only seed buyers on seed listings; nobody else's rows.
 */
async function seedViewings(trx: Knex.Transaction, passwordHash: string): Promise<number> {
  const buyerIds: string[] = [];
  for (const b of BUYERS) {
    buyerIds.push((await ensureUser(trx, { email: emailFor(b.key), fullName: b.fullName, passwordHash, role: "customer" })).id);
  }
  const live = (await trx("sale_listings as l")
    .join("merchants as m", "m.id", "l.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .whereRaw("l.registration ~ ?", [SEED_SALES_PLATE_SQL_PATTERN])
    .whereIn(
      "u.email",
      SELLERS.map((s) => emailFor(s.key)),
    )
    .where("l.status", "live")
    .orderBy("l.registration")
    .limit(8)
    .select("l.id", "l.merchant_id", "l.viewing_area")) as { id: string; merchant_id: string; viewing_area: string }[];
  await trx("sale_viewings").whereIn("buyer_user_id", buyerIds).delete();
  if (live.length < 8) return 0;

  const now = Date.now();
  const slots = ["morning", "afternoon", "evening"] as const;
  for (const [i, [b, l, state, hoursAgo, dayOffset]] of VIEWINGS.entries()) {
    const listing = live[l]!;
    const created = new Date(now - hoursAgo * HOUR_MS);
    const preferred = new Date(now + dayOffset * DAY_MS);
    const slot = slots[i % 3]!;
    // The confirmed hour follows the slot: 10:00, 14:00 or 17:00 Nairobi (UTC+3).
    const at = new Date(`${nairobiDayKey(preferred)}T${slot === "morning" ? "07" : slot === "afternoon" ? "11" : "14"}:00:00.000Z`);
    const answered = new Date(created.getTime() + 2 * HOUR_MS);
    await trx("sale_viewings").insert({
      id: generateId("saleViewing"),
      sale_listing_id: listing.id,
      merchant_id: listing.merchant_id,
      buyer_user_id: buyerIds[b]!,
      status: state,
      preferred_day: nairobiDayKey(preferred),
      preferred_slot: slot,
      message: VIEWING_MESSAGES[i % VIEWING_MESSAGES.length],
      scheduled_at: state === "confirmed" || state === "done" ? at : null,
      place: state === "confirmed" || state === "done" ? `${listing.viewing_area}, by the main gate` : null,
      decline_reason: state === "declined" ? "Another buyer is ahead of you; I will call if it falls through." : null,
      cancelled_by: state === "cancelled" ? "buyer" : null,
      cancel_reason: state === "cancelled" ? "Bought another car" : null,
      responded_at: ["confirmed", "declined", "done"].includes(state) ? answered : null,
      closed_at: ["declined", "cancelled", "lapsed", "done"].includes(state) ? answered : null,
      created_at: created,
      updated_at: answered.getTime() < now ? answered : created,
    });
  }
  return VIEWINGS.length;
}

const BANDS: [string, number, number][] = [
  ["under 1M", 0, 1_000_000],
  ["1M-2M", 1_000_000, 2_000_000],
  ["2M-4M", 2_000_000, 4_000_000],
  ["4M-7M", 4_000_000, 7_000_000],
  ["7M and up", 7_000_000, Number.MAX_SAFE_INTEGER],
];

function tallyLine(rows: { k: string; n: number }[]): string {
  return rows
    .sort((a, b) => b.n - a.n)
    .map((r) => `${r.k} ${r.n}`)
    .join(", ");
}

/** Counts of what is in the database now, read back rather than assumed. */
async function printDatabaseCounts(): Promise<void> {
  const rows = (await seededListingQuery().select(
    "l.id",
    "l.status",
    "l.county",
    "l.import_status",
    "l.encumbered",
    "l.negotiable",
    "l.asking_price_amount",
    "u.email",
  )) as { id: string; status: string; county: string; import_status: string; encumbered: boolean; negotiable: boolean; asking_price_amount: string; email: string }[];
  const files = (await db("sale_listing_files")
    .whereIn(
      "sale_listing_id",
      rows.map((r) => r.id),
    )
    .groupBy("sale_listing_id", "kind")
    .select("sale_listing_id", "kind")
    .count<{ sale_listing_id: string; kind: string; count: string }[]>("* as count")) as { sale_listing_id: string; kind: string; count: string }[];

  const tally = (list: typeof rows, f: (r: (typeof rows)[number]) => string) => {
    const t = new Map<string, number>();
    for (const r of list) t.set(f(r), (t.get(f(r)) ?? 0) + 1);
    return [...t].map(([k, n]) => ({ k, n }));
  };
  const live = rows.filter((r) => r.status === "live");
  const kes = (r: (typeof rows)[number]) => Number(r.asking_price_amount) / 100;
  const photos = new Map(files.filter((f) => f.kind === "photo").map((f) => [f.sale_listing_id, Number(f.count)]));
  const logbooks = new Set(files.filter((f) => f.kind === "logbook").map((f) => f.sale_listing_id));
  const prices = live.map(kes);

  say();
  say(`In the database: ${rows.length} seeded sale listings from ${new Set(rows.map((r) => r.email)).size} sellers.`);
  say(`By state:      ${tallyLine(tally(rows, (r) => r.status))}`);
  say(`Live, county:  ${tallyLine(tally(live, (r) => r.county))}`);
  say(
    `Live, price:   ${BANDS.map(([label, lo, hi]) => `${label} ${prices.filter((p) => p >= lo && p < hi).length}`).join(", ")}` +
      (prices.length ? ` (KES ${Math.min(...prices).toLocaleString("en-KE")} to ${Math.max(...prices).toLocaleString("en-KE")})` : ""),
  );
  say(`Live, import:  ${tallyLine(tally(live, (r) => r.import_status))}`);
  say(`Live: ${live.filter((r) => r.negotiable).length} negotiable, ${live.filter((r) => r.encumbered).length} with a bank claim.`);
  say(
    `Files: ${live.filter((r) => (photos.get(r.id) ?? 0) >= PHOTOS_PER_LISTING).length}/${live.length} live listings with ${PHOTOS_PER_LISTING}+ photos, ` +
      `${rows.filter((r) => logbooks.has(r.id)).length}/${rows.length} listings with a logbook.`,
  );
}

function printPlan(): void {
  const specs = buildListings();
  const live = specs.filter((s) => s.status === "live");
  const tally = (list: SaleSpec[], f: (s: SaleSpec) => string) => {
    const t = new Map<string, number>();
    for (const s of list) t.set(f(s), (t.get(f(s)) ?? 0) + 1);
    return tallyLine([...t].map(([k, n]) => ({ k, n })));
  };
  const url = new URL(process.env.DATABASE_URL!);
  say("seed:sales --dry-run: nothing written.");
  say(`Database: ${url.pathname.slice(1)} on ${url.hostname}`);
  say(
    SAMPLE
      ? `Would seed ${SELLERS.length} SAMPLE sellers and ${specs.length} SAMPLE listings, live only (tagged, never viewable), no buyers (${salePlate(0)} to ${salePlate(specs.length - 1)}).`
      : `Would seed ${SELLERS.length} sellers and ${specs.length} listings (${salePlate(0)} to ${salePlate(specs.length - 1)}).`,
  );
  say(`By state:     ${tally(specs, (s) => s.status)}`);
  say(`Live, county: ${tally(live, (s) => s.county)}`);
  say(`Live, price:  ${BANDS.map(([label, lo, hi]) => `${label} ${live.filter((s) => s.priceKes >= lo && s.priceKes < hi).length}`).join(", ")}`);
  say(`Live, import: ${tally(live, (s) => s.importStatus)}`);
  say(`Live, model:  ${tally(live, (s) => s.model)}`);
}

// ---------------------------------------------------------------------
// Clear
// ---------------------------------------------------------------------

async function clear(): Promise<void> {
  const users = (await db("users")
    .whereIn("email", [...SELLERS.map((s) => emailFor(s.key)), ...BUYERS.map((b) => emailFor(b.key))])
    .select("id", "email")) as { id: string; email: string }[];
  const userIds = users.map((u) => u.id);
  const buyerEmails = new Set(BUYERS.map((b) => emailFor(b.key)));
  const buyerIds = users.filter((u) => buyerEmails.has(u.email)).map((u) => u.id);
  if (buyerIds.length) {
    // A seed buyer's viewing on someone else's car would go with the user.
    const elsewhere = await db("sale_viewings as v")
      .join("sale_listings as l", "l.id", "v.sale_listing_id")
      .whereIn("v.buyer_user_id", buyerIds)
      .whereRaw("l.registration !~ ?", [SEED_SALES_PLATE_SQL_PATTERN])
      .first("v.id");
    if (elsewhere) refuse("a seed buyer has asked to view a car that is not a seed listing; remove that request first.");
  }
  const merchantIds = userIds.length ? ((await db("merchants").whereIn("user_id", userIds).select("id")) as { id: string }[]).map((m) => m.id) : [];
  if (!userIds.length) {
    say("seed:sales --clear: nothing to clear.");
    return;
  }
  const listingIds = ((await seededListingQuery().select("l.id")) as { id: string }[]).map((l) => l.id);

  // Anything a seller added by hand would go with its merchant row; stop
  // instead of deleting someone's real work.
  if (merchantIds.length) {
    const otherListings = await db("sale_listings")
      .whereIn("merchant_id", merchantIds)
      .whereRaw("registration !~ ?", [SEED_SALES_PLATE_SQL_PATTERN])
      .select("registration");
    if (otherListings.length) refuse(`seeded sellers also list ${otherListings.map((l) => l.registration).join(", ")}; remove those first.`);
    if (await db("vehicles").whereIn("merchant_id", merchantIds).first("id")) refuse("seeded sellers have hire vehicles; remove those first.");
    if (await db("outlets").whereIn("merchant_id", merchantIds).first("id")) refuse("seeded sellers have outlets; remove those first.");
  }
  if (listingIds.length && (await db("sale_listing_reports").whereIn("sale_listing_id", listingIds).first("id"))) {
    refuse("seeded listings have buyer reports. seed:sales never deletes those; clear them by hand first.");
  }

  const fileKeys = listingIds.length
    ? ((await db("sale_listing_files").whereIn("sale_listing_id", listingIds).select("storage_key")) as { storage_key: string }[]).map((f) => f.storage_key)
    : [];
  const docKeys = merchantIds.length
    ? ((await db("documents").whereIn("merchant_id", merchantIds).select("storage_key")) as { storage_key: string }[]).map((d) => d.storage_key)
    : [];

  await db.transaction(async (trx) => {
    // Files and review checks go with the listings; merchants and their
    // documents with the users.
    if (listingIds.length) await trx("sale_listings").whereIn("id", listingIds).delete();
    await trx("users").whereIn("id", userIds).delete();
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "seed.sales.clear",
      entityType: "seed",
      entityId: "seed-sales",
      before: { users: userIds.length, merchants: merchantIds.length, listings: listingIds.length },
    });
  });

  // Storage after the commit, so the database never points at a missing file.
  const keys = [...fileKeys, ...docKeys];
  let removed = 0;
  for (const key of keys) {
    try {
      await getStorage().deleteObject(key);
      removed++;
    } catch (error) {
      console.error(`  could not delete ${key}: ${(error as Error).message}`);
    }
  }
  say(`seed:sales --clear: removed ${listingIds.length} listings, ${userIds.length} sellers and buyers, ${removed}/${keys.length} files.`);
}

// ---------------------------------------------------------------------

async function main(): Promise<void> {
  assertSafeTarget();
  if (DRY_RUN) {
    loadPools();
    printPlan();
    const existing = await seededListingQuery().count<{ count: string }[]>("* as count");
    say(`Already in the database: ${existing[0]?.count ?? 0} seeded sale listings.`);
  } else if (CLEAR) {
    await clear();
  } else {
    await seed();
  }
  await db.destroy();
}

main().catch(async (error: unknown) => {
  console.error("seed:sales failed:", error);
  await db.destroy().catch(() => undefined);
  process.exit(1);
});
