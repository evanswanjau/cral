import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../app.js";
import { db } from "../../db/client.js";
import { clearLaunchCache, setLaunchSettingsKeyForTests, type LaunchServices } from "../../lib/launch.js";
import { createVerifiedTestUser } from "../../test/helpers.js";

/**
 * The launch switch at the HTTP edge (R2, docs/plans/redesign.md Review
 * focus 1). Off closes only the public browse and create routes for that
 * service; an existing request, an order list and a payment callback keep
 * answering. This file switches services off on its own
 * `platform_settings` key, never the shared one.
 */

const app = createApp();
const KEY = `launch.services.r-${ulid().slice(-12).toLowerCase()}`;
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function setLaunch(value: Partial<LaunchServices>) {
  await db("platform_settings")
    .insert({ key: KEY, value: JSON.stringify(value) })
    .onConflict("key")
    .merge({ value: JSON.stringify(value) });
  clearLaunchCache();
}
const ALL_OFF = { garage: false, parts: false, towing: false };

beforeAll(() => setLaunchSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
  clearLaunchCache();
});
afterAll(async () => {
  if (userIds.length) {
    await db("service_requests").whereIn("user_id", userIds).delete();
    await db("notifications").whereIn("user_id", userIds).delete();
    await db("sessions").whereIn("user_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  await db.destroy();
});

async function renter() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  return u;
}

const TOW = {
  reason: "mechanical_breakdown" as const,
  pickup_location: "Mombasa Road, near the Bunyala roundabout",
  contact_phone: "+254712345678",
  description: "Won't start.",
};

describe("GET /launch", () => {
  it("is public and all on by default outside production", async () => {
    const res = await request(app).get("/launch");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ services: { garage: true, parts: true, towing: true } });
  });

  it("reflects a service switched off", async () => {
    await setLaunch({ towing: false });
    const res = await request(app).get("/launch");
    expect(res.body.services).toEqual({ garage: true, parts: true, towing: false });
  });
});

describe("switched off: public browse and create answer 404", () => {
  it("closes each gated route with the unknown-route envelope", async () => {
    const u = await renter();
    await setLaunch(ALL_OFF);
    const auth = bearer(u.accessToken);
    const calls: Array<[string, request.Test]> = [
      ["GET /parts/products", request(app).get("/parts/products")],
      ["GET /parts/products/:id", request(app).get("/parts/products/prd_01JZZZZZZZZZZZZZZZZZZZZZZZ")],
      ["GET /parts/products/:id/reviews", request(app).get("/parts/products/prd_01JZZZZZZZZZZZZZZZZZZZZZZZ/reviews")],
      ["POST /services/towing", request(app).post("/services/towing").set(auth).send(TOW)],
      ["POST /me/garage-requests", request(app).post("/me/garage-requests").set(auth).send({})],
      ["POST /me/parts-requests", request(app).post("/me/parts-requests").set(auth).send({})],
      ["POST /me/checkouts/preview", request(app).post("/me/checkouts/preview").set(auth).send({})],
      ["POST /me/checkouts", request(app).post("/me/checkouts").set(auth).set("Idempotency-Key", ulid()).send({})],
    ];
    for (const [label, call] of calls) {
      const res = await call;
      expect(res.status, label).toBe(404);
      expect(res.body.error.code, label).toBe("route_not_found");
    }
  });

  it("closes only the service that is off", async () => {
    await setLaunch({ parts: false });
    const u = await renter();
    expect((await request(app).get("/parts/products")).status).toBe(404);
    const tow = await request(app).post("/services/towing").set(bearer(u.accessToken)).send(TOW);
    expect(tow.status).toBe(201);
  });
});

describe("switched off: existing requests, orders and callbacks keep working", () => {
  it("lets a renter read and cancel a towing request filed before the switch went off", async () => {
    const u = await renter();
    const auth = bearer(u.accessToken);
    const created = await request(app).post("/services/towing").set(auth).send(TOW);
    expect(created.status).toBe(201);

    await setLaunch(ALL_OFF);
    const one = await request(app).get(`/me/service-requests/${created.body.id}`).set(auth);
    expect(one.status).toBe(200);
    const cancel = await request(app).post(`/me/service-requests/${created.body.id}/cancel`).set(auth).send({});
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe("cancelled");
  });

  it("keeps every order and request list, and the reference data, open", async () => {
    const u = await renter();
    const auth = bearer(u.accessToken);
    await setLaunch(ALL_OFF);
    for (const path of ["/me/garage-requests", "/me/garage-orders", "/me/parts-orders", "/me/service-requests", "/me/cars"]) {
      const res = await request(app).get(path).set(auth);
      expect(res.status, path).toBe(200);
    }
    expect((await request(app).get("/catalog/part-categories")).status).toBe(200);
  });

  it("still takes both payment callbacks", async () => {
    await setLaunch(ALL_OFF);
    // Not 404 is the point: an unknown reference is acknowledged (200),
    // or refused by callback auth if a local .env sets it.
    const daraja = await request(app)
      .post("/payments/daraja/callback")
      .send({ reference: `ws_CO_${ulid()}`, succeeded: false, failureReason: "Request cancelled by user" });
    expect(daraja.status).not.toBe(404);
    const coop = await request(app)
      .post("/payments/coopbank/callback")
      .send({ MessageReference: `R2${ulid()}`, MessageCode: "1", TransactionID: "", TransactionAmount: "0" });
    expect(coop.status).not.toBe(404);
  });
});

describe("GET /sitemap.xml and the switch", () => {
  it("lists towing, garage and parts while they're on", async () => {
    const res = await request(app).get("/sitemap.xml");
    for (const p of ["/towing", "/garage", "/parts"]) expect(res.text).toContain(`${p}</loc>`);
  });

  it("leaves out a service that is off", async () => {
    await setLaunch({ garage: false });
    const res = await request(app).get("/sitemap.xml");
    expect(res.text).not.toContain("/garage</loc>");
    expect(res.text).toContain("/towing</loc>");
    expect(res.text).toContain("/parts</loc>");
  });
});
