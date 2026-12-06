import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { clearLaunchCache, setLaunchSettingsKeyForTests } from "../../../lib/launch.js";

/**
 * "Notify me", public side (Phase 7 R3). This file uses only `parts` and
 * `towing`; the Ops send test owns `garage`, so its "nobody left" check
 * never meets a row from here. Its own launch-switch key keeps parts and
 * towing off (the test env defaults every service on).
 */

const app = createApp();
const KEY = `launch.services.n-${ulid().slice(-12).toLowerCase()}`;
const tag = ulid().slice(-8).toLowerCase();
const emails: string[] = [];
const phones: string[] = [];

function email(label: string): string {
  const e = `notify-${tag}-${label}@example.test`;
  emails.push(e);
  return e;
}
/** A real-shaped Safaricom number unique to this run. */
function phone(n: number): { local: string; e164: string } {
  const digits = `7${String(Date.now()).slice(-6)}${n}`.slice(0, 9).padEnd(9, "0");
  const e164 = `+254${digits}`;
  phones.push(e164);
  return { local: `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`, e164 };
}
const rowsFor = (contact: string) => db("launch_interest").where({ contact });

beforeAll(async () => {
  setLaunchSettingsKeyForTests(KEY);
  await db("platform_settings").insert({ key: KEY, value: JSON.stringify({ garage: false, parts: false, towing: false }) });
  clearLaunchCache();
});
afterAll(async () => {
  await db("launch_interest").whereIn("contact", [...emails, ...phones]).delete();
  await db("platform_settings").where({ key: KEY }).delete();
  await db.destroy();
});

describe("POST /launch/interest", () => {
  it("takes an email and a phone, and stores the consent version, not a count", async () => {
    const e = email("a");
    const p = phone(1);
    const r1 = await request(app).post("/launch/interest").send({ service: "parts", contact: e });
    const r2 = await request(app).post("/launch/interest").send({ service: "towing", contact: p.local });
    expect(r1.status).toBe(202);
    expect(r1.body).toEqual({});
    expect(r2.status).toBe(202);
    expect(r2.body).toEqual({});

    const [row] = await rowsFor(e);
    expect(row.service).toBe("parts");
    expect(row.contact_kind).toBe("email");
    expect(row.consent_version).toBe("2026-12-06");
    expect(row.opt_out_token).toMatch(/^[a-z2-7]{16}$/);
    expect(await rowsFor(p.e164)).toHaveLength(1);
  });

  it("accepts a duplicate quietly: same answer, still one row", async () => {
    const e = email("dup");
    const first = await request(app).post("/launch/interest").send({ service: "parts", contact: e });
    const again = await request(app).post("/launch/interest").send({ service: "parts", contact: `  ${e.toUpperCase()} ` });
    expect(again.status).toBe(first.status);
    expect(again.body).toEqual(first.body);
    expect(await rowsFor(e)).toHaveLength(1);

    const p = phone(2);
    await request(app).post("/launch/interest").send({ service: "towing", contact: p.e164 });
    const p2 = await request(app).post("/launch/interest").send({ service: "towing", contact: p.local });
    expect(p2.status).toBe(202);
    expect(p2.body).toEqual({});
    expect(await rowsFor(p.e164)).toHaveLength(1);
  });

  it("audits a new sign-up without the contact in the audit row", async () => {
    const e = email("audit");
    await request(app).post("/launch/interest").send({ service: "parts", contact: e });
    const [row] = await rowsFor(e);
    const audit = await db("audit_log").where({ entity_type: "launch_interest", entity_id: row.id });
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe("launch_interest.added");
    expect(JSON.stringify(audit[0].after)).not.toContain(e);
  });

  it("rejects a contact that is neither a Kenyan mobile nor an email, and an unknown service", async () => {
    const bad = await request(app).post("/launch/interest").send({ service: "parts", contact: "12345" });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("invalid_contact");
    const svc = await request(app).post("/launch/interest").send({ service: "drivers", contact: email("svc") });
    expect(svc.status).toBe(422);
  });

  it("stores nothing for a service that is already live, and still answers 202", async () => {
    await db("platform_settings").where({ key: KEY }).update({ value: JSON.stringify({ garage: false, parts: true, towing: false }) });
    clearLaunchCache();
    try {
      const e = email("live");
      const res = await request(app).post("/launch/interest").send({ service: "parts", contact: e });
      expect(res.status).toBe(202);
      expect(await rowsFor(e)).toHaveLength(0);
    } finally {
      await db("platform_settings").where({ key: KEY }).update({ value: JSON.stringify({ garage: false, parts: false, towing: false }) });
      clearLaunchCache();
    }
  });

  it("never puts a count on GET /launch", async () => {
    const res = await request(app).get("/launch");
    expect(Object.keys(res.body)).toEqual(["services"]);
  });

  it("holds the per-IP rate limit", async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 200) + 20}`;
    const codes: number[] = [];
    let retryAfter: string | undefined;
    const previous = process.env.RATE_LIMIT_IN_TEST;
    process.env.RATE_LIMIT_IN_TEST = "1";
    try {
      // An empty body: the limiter runs before validation, so nothing is stored.
      for (let i = 0; i < 61; i++) {
        const res = await request(app).post("/launch/interest").set("X-Forwarded-For", ip).send({});
        codes.push(res.status);
        retryAfter = res.headers["retry-after"];
      }
    } finally {
      if (previous === undefined) delete process.env.RATE_LIMIT_IN_TEST;
      else process.env.RATE_LIMIT_IN_TEST = previous;
    }
    expect(codes.slice(0, 60).every((c) => c === 422)).toBe(true);
    expect(codes[60]).toBe(429);
    expect(Number(retryAfter)).toBeGreaterThan(0);
  });
});

describe("POST /launch/interest/opt-out", () => {
  it("stops that contact for every service, and answers 204 to a junk token", async () => {
    const e = email("stop");
    await request(app).post("/launch/interest").send({ service: "parts", contact: e });
    await request(app).post("/launch/interest").send({ service: "towing", contact: e });
    const [partsRow] = await db("launch_interest").where({ contact: e, service: "parts" });

    const res = await request(app).post("/launch/interest/opt-out").send({ token: partsRow.opt_out_token });
    expect(res.status).toBe(204);
    const rows = await rowsFor(e);
    expect(rows).toHaveLength(2);
    expect(rows.every((r: { opted_out_at: Date | null }) => r.opted_out_at !== null)).toBe(true);

    const junk = await request(app).post("/launch/interest/opt-out").send({ token: "notarealtoken000" });
    expect(junk.status).toBe(204);
  });
});
