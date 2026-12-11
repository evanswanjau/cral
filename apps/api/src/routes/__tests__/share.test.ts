import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ulid } from "ulid";
import { createApp } from "../../app.js";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { setShellPathForTests } from "../../lib/share-shell.js";
import { createTestDriver } from "../../test/helpers.js";

/**
 * GET /share/{kind}/{id} (Phase 7 R4, openapi/share.yaml; Review focus 2
 * in docs/plans/redesign.md). A live public listing fills the shell's
 * head block, escaped; anything else gets the built shell unchanged, 200,
 * never an error page or another listing's data.
 */

const app = createApp();
const dir = mkdtempSync(join(tmpdir(), "cral-share-"));
const shellFile = join(dir, "index.html");

const shell = (asset: string) => `<!doctype html>
<html lang="en">
  <head>
    <!-- cral:head (fixture) -->
    <title>Cral - Cruz Ride Auto Limited</title>
    <!-- /cral:head -->
    <script type="module" crossorigin src="/assets/${asset}.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>
`;

const merchantIds: string[] = [];
const userIds: string[] = [];

beforeAll(() => {
  writeFileSync(shellFile, shell("index-AAAA1111"));
  setShellPathForTests(shellFile);
});

afterAll(async () => {
  setShellPathForTests(null);
  rmSync(dir, { recursive: true, force: true });
  if (merchantIds.length) {
    await db("documents").whereIn("merchant_id", merchantIds).delete();
    await db("drivers").whereIn("merchant_id", merchantIds).delete();
    await db("sale_listings").whereIn("merchant_id", merchantIds).delete();
    await db("vehicles").whereIn("merchant_id", merchantIds).delete();
    await db("merchants").whereIn("id", merchantIds).delete();
  }
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

async function merchant(opts: { approved?: boolean; sample?: boolean } = {}): Promise<string> {
  const userId = generateId("user");
  await db("users").insert({
    id: userId,
    email: `share-${ulid().slice(-10).toLowerCase()}@example.test`,
    password_hash: "x",
    roles: ["merchant"],
    email_verified: true,
  });
  userIds.push(userId);
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: userId,
    owner_type: "individual",
    first_name: "Test",
    surname: "Secretsurname",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    is_sample: opts.sample ?? false,
    ...(opts.approved === false ? {} : { approved_at: new Date() }),
  });
  merchantIds.push(merchantId);
  return merchantId;
}

async function vehicle(merchantId: string, over: Record<string, unknown> = {}): Promise<string> {
  const id = generateId("vehicle");
  await db("vehicles").insert({
    id,
    merchant_id: merchantId,
    type: "sedan",
    make: "Toyota",
    model: "Axio",
    year: "2019",
    registration: `KS${ulid().slice(-5).toUpperCase()}`,
    transmission: "Automatic",
    fuel: "Petrol",
    seats: 5,
    county: "Nairobi",
    daily_rate_amount: 350_000,
    daily_rate_currency: "KES",
    minimum_hire_days: 1,
    chauffeured: false,
    status: "live",
    ...over,
  });
  return id;
}

async function photo(merchantId: string, vehicleId: string): Promise<string> {
  const id = generateId("document");
  await db("documents").insert({
    id,
    merchant_id: merchantId,
    vehicle_id: vehicleId,
    kind: "vehicle_photo",
    storage_key: `test/share/${id}`,
    original_name: "car.jpg",
    size_bytes: 1024,
    content_type: "image/jpeg",
  });
  return id;
}

async function saleListing(merchantId: string, status = "live"): Promise<string> {
  const id = generateId("saleListing");
  await db("sale_listings").insert({
    id,
    ref: `S-${ulid().slice(-6)}`,
    merchant_id: merchantId,
    body_type: "suv",
    make: "Toyota",
    model: "Prado",
    year: 2016,
    registration: `KZ${ulid().slice(-5).toUpperCase()}`,
    mileage_km: 98000,
    transmission: "automatic",
    fuel: "diesel",
    import_status: "foreign_used",
    accident_history: "none",
    known_faults: "None known",
    encumbered: false,
    asking_price_amount: 2_000_000_00,
    asking_price_currency: "KES",
    negotiable: true,
    county: "Mombasa",
    viewing_area: "Nyali",
    status,
    live_at: status === "live" ? new Date() : null,
  });
  return id;
}

const get = (path: string) => request(app).get(path);
const plain = () => readFileSync(shellFile, "utf8");

function expectPlain(res: request.Response) {
  expect(res.status).toBe(200);
  expect(res.headers["content-type"]).toMatch(/^text\/html/);
  expect(res.text).toBe(plain());
}

describe("GET /share/{kind}/{id}", () => {
  it("fills title, description, og:url and og:image for a live car", async () => {
    const m = await merchant();
    const id = await vehicle(m);
    const photoId = await photo(m, id);

    const res = await get(`/share/cars/${id}`);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-cache");
    expect(res.headers["cross-origin-opener-policy"]).toBeUndefined();
    expect(res.text).toContain(`<link rel="canonical" href="https://cral.co.ke/cars/${id}" />`);
    expect(res.text).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(res.text).toContain("<title>Toyota Axio 2019 for hire - Cral</title>");
    expect(res.text).toContain('<meta name="description" content="In Nairobi. From KES 3,500 a day." />');
    expect(res.text).toContain(`<meta property="og:url" content="https://cral.co.ke/cars/${id}" />`);
    expect(res.text).toContain(
      `<meta property="og:image" content="https://api.cral.co.ke/catalog/vehicles/${id}/photos/${photoId}" />`,
    );
    // The built shell's own hashed asset is kept, and nothing private leaks.
    expect(res.text).toContain('src="/assets/index-AAAA1111.js"');
    expect(res.text).not.toContain("Secretsurname");
    expect(res.text).not.toContain("(fixture)");
  });

  it("escapes listing text, so a <script> in a title stays inert", async () => {
    const m = await merchant();
    const id = await vehicle(m, { make: `<script>alert("x")</script>`, model: `O'Neil & $& Co` });

    const res = await get(`/share/cars/${id}`);

    expect(res.status).toBe(200);
    expect(res.text).not.toContain("<script>alert");
    expect(res.text).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; O&#39;Neil &amp; $&amp; Co 2019");
  });

  it("gives the plain shell, 200, for anything that isn't a live public listing", async () => {
    const m = await merchant();
    const live = await vehicle(m);
    const paused = await vehicle(m, { status: "paused" });
    const unapproved = await vehicle(await merchant({ approved: false }));
    const sample = await vehicle(await merchant({ sample: true }));
    const truck = await vehicle(m, { type: "truck" });
    const pausedSale = await saleListing(m, "paused");
    const sampleMerchant = await merchant({ sample: true });
    const sampleDriver = await createTestDriver(sampleMerchant);
    const sampleSale = await saleListing(sampleMerchant);

    for (const path of [
      `/share/cars/${paused}`,
      `/share/cars/${unapproved}`,
      `/share/cars/${sample}`,
      `/share/cars/${generateId("vehicle")}`, // deleted or never existed
      `/share/cars/${truck}`, // a truck under the cars path
      `/share/trucks/${live}`, // a car under the trucks path
      `/share/cars/not-an-id`,
      `/share/cars/${live}x`,
      `/share/drivers/${live}`, // a vehicle id under drivers
      `/share/buy/${pausedSale}`,
      `/share/drivers/${sampleDriver}`,
      `/share/buy/${sampleSale}`,
      `/share/drivers/${generateId("driver")}`,
    ]) {
      const res = await get(path);
      expectPlain(res);
      expect(res.text).not.toContain(live);
    }
  });

  it("files a truck under /trucks", async () => {
    const m = await merchant();
    const truck = await vehicle(m, { type: "truck", make: "Isuzu", model: "FRR", year: "2018" });
    const res = await get(`/share/trucks/${truck}`);
    expect(res.text).toContain("<title>Isuzu FRR 2018 for hire - Cral</title>");
    expect(res.text).toContain(`https://cral.co.ke/trucks/${truck}`);
  });

  it("fills a live driver", async () => {
    const m = await merchant();
    const id = await createTestDriver(m, { full_name: "Jane  Wambui" });
    const res = await get(`/share/drivers/${id}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain("<title>Jane, driver for hire - Cral</title>");
    expect(res.text).not.toContain("Wambui");
    expect(res.text).toContain('content="In Nairobi. From KES 3,000 a day."');
    expect(res.text).not.toContain("og:image");
  });

  it("fills a live car for sale", async () => {
    const m = await merchant();
    const id = await saleListing(m);
    const res = await get(`/share/buy/${id}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain("<title>Toyota Prado 2016 for sale - Cral</title>");
    expect(res.text).toContain('content="In Mombasa. KES 2,000,000, negotiable."');
    expect(res.text).toContain(`https://cral.co.ke/buy/${id}`);
  });

  it("serves the current build: a rebuilt shell's new asset names are picked up", async () => {
    writeFileSync(shellFile, shell("index-BBBB2222-rebuilt"));
    const res = await get(`/share/cars/${generateId("vehicle")}`);
    expectPlain(res);
    expect(res.text).toContain("/assets/index-BBBB2222-rebuilt.js");
  });

  it("answers 503 text/plain when the built shell can't be read", async () => {
    setShellPathForTests(join(dir, "missing.html"));
    try {
      const res = await get(`/share/cars/${generateId("vehicle")}`);
      expect(res.status).toBe(503);
      expect(res.headers["content-type"]).toMatch(/^text\/plain/);
    } finally {
      setShellPathForTests(shellFile);
    }
  });

  it("is a 404 for a kind outside the list", async () => {
    expect((await get(`/share/parts/${generateId("vehicle")}`)).status).toBe(404);
  });

  it("the real customer index.html carries the head block once", () => {
    const real = readFileSync(
      fileURLToPath(new URL("../../../../customer/index.html", import.meta.url)),
      "utf8",
    );
    expect(real.match(/<!-- cral:head\b/g)).toHaveLength(1);
    expect(real.match(/<!-- \/cral:head -->/g)).toHaveLength(1);
  });
});
