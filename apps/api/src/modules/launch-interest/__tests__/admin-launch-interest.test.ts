import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { ulid } from "ulid";

// No job ever reaches Redis from this file: a dev API worker sharing it
// must never pick up a test run. `sendLaunchRun` stays real and is called
// directly below.
vi.mock("../../../jobs/launch-interest-send.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../../jobs/launch-interest-send.js")>();
  return { ...real, enqueueLaunchRun: vi.fn(async () => undefined) };
});

import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { clearLaunchCache, setLaunchSettingsKeyForTests } from "../../../lib/launch.js";
import { emailAdapter, smsAdapter } from "../../../lib/adapters.js";
import { enqueueLaunchRun, sendLaunchRun } from "../../../jobs/launch-interest-send.js";
import { createTestAdmin } from "../../../test/helpers.js";

/**
 * "Notify me", Ops side (Phase 7 R3): the staff-only count and the
 * launch-day send. This file owns `garage` (the public test uses parts
 * and towing), on its own launch-switch key.
 */

const app = createApp();
const KEY = `launch.services.s-${ulid().slice(-12).toLowerCase()}`;
const tag = ulid().slice(-8).toLowerCase();
const adminIds: string[] = [];
const contacts: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `test-${ulid()}` });

async function setGarage(on: boolean) {
  await db("platform_settings")
    .insert({ key: KEY, value: JSON.stringify({ garage: on, parts: false, towing: false }) })
    .onConflict("key")
    .merge({ value: JSON.stringify({ garage: on, parts: false, towing: false }) });
  clearLaunchCache();
}
async function admin(role: Parameters<typeof createTestAdmin>[0]) {
  const a = await createTestAdmin(role);
  adminIds.push(a.adminId);
  return a;
}
async function signUp(contact: string) {
  const res = await request(app).post("/launch/interest").send({ service: "garage", contact });
  expect(res.status).toBe(202);
}

let emailA: string;
let emailB: string;
let emailStopped: string;
let phoneE164: string;

beforeAll(async () => {
  setLaunchSettingsKeyForTests(KEY);
  await setGarage(false);
  emailA = `launch-${tag}-a@example.test`;
  emailB = `launch-${tag}-b@example.test`;
  emailStopped = `launch-${tag}-stop@example.test`;
  const digits = `7${String(Date.now()).slice(-8)}`;
  phoneE164 = `+254${digits}`;
  contacts.push(emailA, emailB, emailStopped, phoneE164);
  for (const c of contacts) await signUp(c);
  const [stopped] = await db("launch_interest").where({ contact: emailStopped, service: "garage" });
  await request(app).post("/launch/interest/opt-out").send({ token: stopped.opt_out_token });
});

afterAll(async () => {
  await db("launch_interest").whereIn("contact", contacts).delete();
  if (adminIds.length) {
    // The send claims every waiting garage row in a shared local DB, not
    // only this file's: hand any other row back to the waiting list.
    const runIds = db("comms_runs").whereIn("sent_by", adminIds).select("id");
    await db("launch_interest")
      .whereIn("notified_run_id", runIds)
      .update({ notified_at: null, notified_run_id: null, sent_at: null });
    await db("comms_runs").whereIn("sent_by", adminIds).delete();
    await db("admin_users").whereIn("id", adminIds).delete();
  }
  await db("platform_settings").where({ key: KEY }).delete();
  await db.destroy();
});

describe("GET /admin/launch-interest", () => {
  it("gives any Ops role a count per service, and nothing to the public", async () => {
    const reviewer = await admin("admin_reviewer");
    const res = await request(app).get("/admin/launch-interest").set(bearer(reviewer.token));
    expect(res.status).toBe(200);
    expect(res.body.data.map((d: { service: string }) => d.service)).toEqual(["garage", "parts", "towing"]);
    const garage = res.body.data.find((d: { service: string }) => d.service === "garage");
    expect(garage.waiting).toBeGreaterThanOrEqual(3);

    expect((await request(app).get("/admin/launch-interest")).status).toBe(401);
  });
});

describe("POST /admin/launch-interest/:service/send", () => {
  it("is owner only", async () => {
    const support = await admin("admin_support");
    const res = await request(app)
      .post("/admin/launch-interest/garage/send")
      .set(bearer(support.token))
      .set(idem())
      .send({ body: "Garage is live on CRAL." });
    expect(res.status).toBe(403);
  });

  it("refuses while the service is still switched off", async () => {
    const owner = await admin("admin_super");
    const res = await request(app)
      .post("/admin/launch-interest/garage/send")
      .set(bearer(owner.token))
      .set(idem())
      .send({ body: "Garage is live on CRAL." });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("service_not_live");
  });

  it("sends once: claims everyone waiting, audits each run, skips opt-outs, and a second send finds nobody", async () => {
    const owner = await admin("admin_super");
    await setGarage(true);
    const res = await request(app)
      .post("/admin/launch-interest/garage/send")
      .set(bearer(owner.token))
      .set(idem())
      .send({ subject: "Garage is live", body: "Get a car fixed on CRAL now." });
    expect(res.status).toBe(202);
    const runs = res.body.data as Array<{ id: string; channel: string; audience_key: string; recipient_count: number }>;
    expect(runs.map((r) => r.channel).sort()).toEqual(["email", "sms"]);
    expect(runs.every((r) => r.audience_key === "launch_garage")).toBe(true);
    expect(vi.mocked(enqueueLaunchRun)).toHaveBeenCalledTimes(2);

    const mine = await db("launch_interest").whereIn("contact", contacts).where({ service: "garage" });
    for (const row of mine) {
      if (row.contact === emailStopped) expect(row.notified_run_id).toBeNull();
      else expect(runs.map((r) => r.id)).toContain(row.notified_run_id);
    }
    for (const r of runs) {
      const audit = await db("audit_log").where({ entity_type: "comms_run", entity_id: r.id, action: "launch_interest.sent" });
      expect(audit).toHaveLength(1);
      expect(audit[0].actor_id).toBe(owner.adminId);
    }

    const again = await request(app)
      .post("/admin/launch-interest/garage/send")
      .set(bearer(owner.token))
      .set(idem())
      .send({ body: "Garage is live on CRAL." });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe("nobody_to_message");
  });

  it("puts each contact's own opt-out link in every message, and never sends one twice", async () => {
    const rows = await db("launch_interest").whereIn("contact", contacts).whereNotNull("notified_run_id");
    const runIds = [...new Set(rows.map((r: { notified_run_id: string }) => r.notified_run_id))];
    expect(runIds.length).toBe(2);

    const sms = vi.spyOn(smsAdapter, "send");
    const mail = vi.spyOn(emailAdapter, "send");
    try {
      for (const runId of runIds) await sendLaunchRun({ runId, subject: "Garage is live", body: "Get a car fixed on CRAL now." });
      for (const row of rows) {
        if (row.contact_kind === "phone") {
          const call = sms.mock.calls.find(([m]) => m.to === row.contact);
          expect(call?.[0].body).toContain(`/stop/${row.opt_out_token}`);
        } else {
          const call = mail.mock.calls.find(([m]) => m.to === row.contact);
          expect(call?.[0].html).toContain(`/stop/${row.opt_out_token}`);
          expect(call?.[0].text).toContain(`/stop/${row.opt_out_token}`);
        }
      }
      const sent = await db("launch_interest").whereIn("contact", contacts).whereNotNull("sent_at");
      expect(sent).toHaveLength(rows.length);

      sms.mockClear();
      mail.mockClear();
      for (const runId of runIds) await sendLaunchRun({ runId, subject: null, body: "again" });
      expect(sms).not.toHaveBeenCalled();
      expect(mail).not.toHaveBeenCalled();
    } finally {
      sms.mockRestore();
      mail.mockRestore();
    }
  });
});

describe("POST /admin/comms/send", () => {
  it("never accepts a Notify me list as a merchant audience", async () => {
    const owner = await admin("admin_super");
    const res = await request(app)
      .post("/admin/comms/send")
      .set(bearer(owner.token))
      .set(idem())
      .send({ audience: "launch_garage", channel: "sms", body: "hi" });
    expect(res.status).toBe(422);
  });
});
