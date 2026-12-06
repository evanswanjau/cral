import { afterAll, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { notify } from "../../lib/notifications.js";
import { nextListingRef } from "../../lib/vehicle-events.js";
import { createTestBooking, createVerifiedTestUser } from "../../test/helpers.js";
import type { StorageAdapter } from "../../adapters/storage/index.js";
import { removeSampleData } from "../unseed-sample.js";

/**
 * `unseed:sample` takes the `is_sample` merchants and everything of theirs,
 * leaves real data alone, and refuses to run when money ever touched a
 * sample. Runs against the shared test database, so other suites' sample
 * merchants (if any) are swept too; assertions only look at rows made here.
 */

const realUserIds: string[] = [];
const realMerchantIds: string[] = [];
const bookingIds: string[] = [];

afterAll(async () => {
  await db("payment_requests").whereIn("booking_id", bookingIds).delete();
  await db("bookings").whereIn("id", bookingIds).delete();
  await db("vehicles").whereIn("merchant_id", realMerchantIds).delete();
  await db("merchants").whereIn("id", realMerchantIds).delete();
  await db("users").whereIn("id", realUserIds).delete();
  await db.destroy();
});

function plate(): string {
  const L = () => String.fromCharCode(65 + Math.floor(Math.random() * 26));
  const D = () => String.fromCharCode(48 + Math.floor(Math.random() * 10));
  return `K${L()}${L()} ${D()}${D()}${D()}${L()}`;
}

async function merchantWithCar(isSample: boolean) {
  const u = await createVerifiedTestUser();
  const [m] = await db("merchants")
    .insert({ id: generateId("merchant"), user_id: u.userId, owner_type: "individual", first_name: "Wanjiru", surname: "Kamau", is_sample: isSample })
    .returning("*");
  const vehicleId = generateId("vehicle");
  await db("vehicles").insert({
    id: vehicleId,
    merchant_id: m.id,
    type: "sedan",
    make: "Toyota",
    model: "Axio",
    year: "2019",
    registration: plate(),
    transmission: "Automatic",
    fuel: "Petrol",
    colour: "Silver",
    seats: 5,
    county: "Nairobi",
    pickup_address: "Nairobi CBD",
    daily_rate_amount: 450000,
    minimum_hire_days: 1,
    chauffeured: false,
    status: "live",
    listing_ref: await nextListingRef(db),
  });
  const docKey = `test/${m.id}/national_id-${ulid()}`;
  await db("documents").insert({
    id: generateId("document"),
    merchant_id: m.id,
    vehicle_id: null,
    kind: "national_id",
    storage_key: docKey,
    original_name: "id.pdf",
    size_bytes: 100,
    content_type: "application/pdf",
    review_state: "ok",
  });
  if (!isSample) {
    realUserIds.push(u.userId);
    realMerchantIds.push(m.id);
  }
  return { merchantId: m.id as string, userId: u.userId, vehicleId, docKey };
}

function fakeStorage() {
  const deleted: string[] = [];
  const storage = { deleteObject: async (key: string) => void deleted.push(key) } as unknown as StorageAdapter;
  return { storage, deleted };
}

describe("unseed:sample", () => {
  it("a dry run deletes nothing; --confirm removes the sample merchant, its user, car, documents and files, and nothing real", async () => {
    const sample = await merchantWithCar(true);
    const real = await merchantWithCar(false);
    // A real customer's notification about the sample car goes too.
    const notifiedUser = await createVerifiedTestUser();
    realUserIds.push(notifiedUser.userId);
    await db.transaction((trx) =>
      notify(trx, {
        userId: notifiedUser.userId,
        category: "review",
        title: "A car you looked at",
        body: "x",
        subjectType: "vehicle",
        subjectId: sample.vehicleId,
      }),
    );

    const dry = await removeSampleData({ confirm: false, storage: fakeStorage().storage });
    expect(dry.deleted).toBe(false);
    expect(dry.merchants).toBeGreaterThanOrEqual(1);
    expect(await db("merchants").where({ id: sample.merchantId }).first()).toBeTruthy();

    const { storage, deleted } = fakeStorage();
    const done = await removeSampleData({ confirm: true, storage });
    expect(done.deleted).toBe(true);

    expect(await db("merchants").where({ id: sample.merchantId }).first()).toBeUndefined();
    expect(await db("users").where({ id: sample.userId }).first()).toBeUndefined();
    expect(await db("vehicles").where({ id: sample.vehicleId }).first()).toBeUndefined();
    expect(await db("notifications").where({ subject_id: sample.vehicleId }).first()).toBeUndefined();
    expect(deleted).toContain(sample.docKey);

    expect(await db("merchants").where({ id: real.merchantId }).first()).toBeTruthy();
    expect(await db("vehicles").where({ id: real.vehicleId }).first()).toBeTruthy();
    expect(await db("users").where({ id: notifiedUser.userId }).first()).toBeTruthy();
    expect(deleted).not.toContain(real.docKey);

    const audit = await db("audit_log").where({ action: "sample_data.removed" }).orderBy("created_at", "desc").first();
    expect(audit?.actor_type).toBe("system");
  });

  it("stops and deletes nothing when a sample merchant has a booking", async () => {
    const hirer = await createVerifiedTestUser();
    realUserIds.push(hirer.userId);
    const booking = await createTestBooking(hirer.userId, {}, { is_sample: true });
    bookingIds.push(booking.bookingId);
    realMerchantIds.push(booking.merchantId);
    realUserIds.push(booking.ownerUserId);

    await expect(removeSampleData({ confirm: true, storage: fakeStorage().storage })).rejects.toThrow(/nothing deleted/);
    expect(await db("merchants").where({ id: booking.merchantId }).first()).toBeTruthy();
    await db("merchants").where({ id: booking.merchantId }).update({ is_sample: false });
  });
});
