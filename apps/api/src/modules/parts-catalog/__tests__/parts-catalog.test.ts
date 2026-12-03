import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * Parts store reference data (Phase 5 PT3): Ops manages the category tree
 * and the make/model list (`admin_super` only, audited, never deleted);
 * the public reads what is active; My cars links a car to the list.
 *
 * Every name carries a random suffix, so the tests never collide with the
 * real lists or with each other, and every row made here is removed.
 */

const app = createApp();
const userIds: string[] = [];
const adminIds: string[] = [];
const categoryIds: string[] = [];
const makeIds: string[] = [];

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  if (makeIds.length) {
    await db("vehicle_models").whereIn("make_id", makeIds).delete();
    await db("vehicle_makes").whereIn("id", makeIds).delete();
  }
  if (categoryIds.length) {
    await db("part_categories").whereIn("id", categoryIds).whereNotNull("parent_id").delete();
    await db("part_categories").whereIn("id", categoryIds).delete();
  }
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const tag = () => ulid().slice(-6);

async function owner() {
  const a = await createTestAdmin("admin_super");
  adminIds.push(a.adminId);
  return a.token;
}

async function newCategory(token: string, body: Record<string, unknown>) {
  const res = await request(app).post("/admin/part-categories").set(bearer(token)).send(body);
  if (res.status === 201) categoryIds.push(res.body.id as string);
  return res;
}

async function newMake(token: string, name: string) {
  const res = await request(app).post("/admin/vehicle-makes").set(bearer(token)).send({ name });
  if (res.status === 201) makeIds.push(res.body.id as string);
  return res;
}

describe("part categories", () => {
  it("is admin_super only", async () => {
    const reviewer = await createTestAdmin("admin_reviewer", ["outlets"]);
    adminIds.push(reviewer.adminId);
    expect((await request(app).get("/admin/part-categories").set(bearer(reviewer.token))).status).toBe(403);
    expect((await request(app).post("/admin/part-categories").set(bearer(reviewer.token)).send({ name: "Nope" })).status).toBe(403);
    expect((await request(app).get("/admin/part-categories")).status).toBe(401);
  });

  it("builds a two-level tree with stable slugs, audited", async () => {
    const token = await owner();
    const t = tag();
    const top = await newCategory(token, { name: `Brakes ${t}` });
    expect(top.status).toBe(201);
    expect(top.body).toMatchObject({ name: `Brakes ${t}`, parent_id: null, used_allowed: true, status: "active" });
    expect(top.body.slug).toBe(`brakes-${t.toLowerCase()}`);

    const child = await newCategory(token, { name: `Brake  pads ${t}`, parent_id: top.body.id, used_allowed: false });
    expect(child.status).toBe(201);
    expect(child.body).toMatchObject({ name: `Brake pads ${t}`, parent_id: top.body.id, used_allowed: false });

    // Three levels is refused.
    const deep = await newCategory(token, { name: `Too deep ${t}`, parent_id: child.body.id });
    expect(deep.status).toBe(422);
    expect(deep.body.error.code).toBe("category_too_deep");

    // The same name under the same parent is refused, ignoring case.
    const dup = await newCategory(token, { name: `brake pads ${t}`, parent_id: top.body.id });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("category_exists");

    // A rename keeps the slug.
    const renamed = await request(app)
      .patch(`/admin/part-categories/${child.body.id}`)
      .set(bearer(token))
      .send({ name: `Pads ${t}` });
    expect(renamed.status).toBe(200);
    expect(renamed.body.slug).toBe(child.body.slug);

    // A category with children can't become a child.
    const other = await newCategory(token, { name: `Engine ${t}` });
    const move = await request(app).patch(`/admin/part-categories/${top.body.id}`).set(bearer(token)).send({ parent_id: other.body.id });
    expect(move.status).toBe(422);
    expect(move.body.error.code).toBe("category_too_deep");

    const audit = await db("audit_log").where({ entity_id: child.body.id }).orderBy("created_at", "asc").select("action");
    expect(audit.map((a) => a.action)).toEqual(["part_category.created", "part_category.updated"]);
  });

  it("takes the parent's slug when a child's own is taken", async () => {
    const token = await owner();
    const t = tag();
    const a = await newCategory(token, { name: `Elec ${t}` });
    const b = await newCategory(token, { name: `Eng ${t}` });
    const first = await newCategory(token, { name: `Sensors ${t}`, parent_id: a.body.id });
    const second = await newCategory(token, { name: `Sensors ${t}`, parent_id: b.body.id });
    expect(first.body.slug).toBe(`sensors-${t.toLowerCase()}`);
    expect(second.body.slug).toBe(`${b.body.slug}-sensors-${t.toLowerCase()}`);
  });

  it("shows the public only what is active; hiding a parent hides its children", async () => {
    const token = await owner();
    const t = tag();
    const top = await newCategory(token, { name: `Lights ${t}` });
    const kept = await newCategory(token, { name: `Bulbs ${t}`, parent_id: top.body.id });
    const gone = await newCategory(token, { name: `Fog ${t}`, parent_id: top.body.id });
    await request(app).patch(`/admin/part-categories/${gone.body.id}`).set(bearer(token)).send({ status: "hidden" });

    let pub = await request(app).get("/catalog/part-categories");
    expect(pub.status).toBe(200);
    const mine = pub.body.data.find((c: { id: string }) => c.id === top.body.id);
    expect(mine.children.map((c: { id: string }) => c.id)).toEqual([kept.body.id]);

    await request(app).patch(`/admin/part-categories/${top.body.id}`).set(bearer(token)).send({ status: "hidden" });
    pub = await request(app).get("/catalog/part-categories");
    expect(pub.body.data.some((c: { id: string }) => c.id === top.body.id)).toBe(false);

    // Ops still sees every row.
    const adm = await request(app).get("/admin/part-categories").set(bearer(token));
    const all = adm.body.data.find((c: { id: string }) => c.id === top.body.id);
    expect(all.status).toBe("hidden");
    expect(all.children).toHaveLength(2);
  });
});

describe("makes and models", () => {
  it("adds, renames and hides; names are unique ignoring case", async () => {
    const token = await owner();
    const t = tag();
    const make = await newMake(token, `Toyo${t}`);
    expect(make.status).toBe(201);
    expect((await newMake(token, `TOYO${t}`)).status).toBe(409);

    const model = await request(app).post(`/admin/vehicle-makes/${make.body.id}/models`).set(bearer(token)).send({ name: "Fielder" });
    expect(model.status).toBe(201);
    const again = await request(app).post(`/admin/vehicle-makes/${make.body.id}/models`).set(bearer(token)).send({ name: "fielder" });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("model_exists");
    const hiddenModel = await request(app).post(`/admin/vehicle-makes/${make.body.id}/models`).set(bearer(token)).send({ name: "Axio" });
    await request(app).patch(`/admin/vehicle-models/${hiddenModel.body.id}`).set(bearer(token)).send({ status: "hidden" });

    const pub = await request(app).get("/catalog/vehicle-makes");
    const mine = pub.body.data.find((m: { id: string }) => m.id === make.body.id);
    expect(mine.models.map((m: { name: string }) => m.name)).toEqual(["Fielder"]);

    await request(app).patch(`/admin/vehicle-makes/${make.body.id}`).set(bearer(token)).send({ status: "hidden" });
    const after = await request(app).get("/catalog/vehicle-makes");
    expect(after.body.data.some((m: { id: string }) => m.id === make.body.id)).toBe(false);

    const audit = await db("audit_log").where({ entity_id: make.body.id }).select("action");
    expect(audit.map((a) => a.action).sort()).toEqual(["vehicle_make.created", "vehicle_make.updated"]);
  });

  it("404s an unknown make or model", async () => {
    const token = await owner();
    const fakeMake = `vmk_${ulid()}`;
    expect((await request(app).post(`/admin/vehicle-makes/${fakeMake}/models`).set(bearer(token)).send({ name: "X" })).status).toBe(404);
    expect((await request(app).patch(`/admin/vehicle-models/vmd_${ulid()}`).set(bearer(token)).send({ name: "X" })).status).toBe(404);
  });
});

describe("My cars and the list", () => {
  async function setup() {
    const token = await owner();
    const t = tag();
    const make = await newMake(token, `Nissa${t}`);
    const model = await request(app).post(`/admin/vehicle-makes/${make.body.id}/models`).set(bearer(token)).send({ name: "Note" });
    const user = await createVerifiedTestUser();
    userIds.push(user.userId);
    return { token, make: make.body, model: model.body, user, t };
  }

  it("writes the make and model from the list when a model_id is sent", async () => {
    const { make, model, user } = await setup();
    const res = await request(app)
      .post("/me/cars")
      .set(bearer(user.accessToken))
      .send({ model_id: model.id, make: "ignored", model: "ignored", year: 2015, plate: `KDB ${tag()}` });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ make: make.name, model: "Note", make_id: make.id, model_id: model.id, needs_model: false });
  });

  it("links typed text that matches the list exactly, and keeps other text unlinked", async () => {
    const { make, model, user } = await setup();
    const matched = await request(app)
      .post("/me/cars")
      .set(bearer(user.accessToken))
      .send({ make: make.name.toUpperCase(), model: "note", year: 2015, plate: `KDC ${tag()}` });
    expect(matched.status).toBe(201);
    expect(matched.body).toMatchObject({ make: make.name, model: "Note", model_id: model.id, needs_model: false });

    const typed = await request(app)
      .post("/me/cars")
      .set(bearer(user.accessToken))
      .send({ make: "Rare Make", model: "Unknown", year: 2001, plate: `KDD ${tag()}` });
    expect(typed.status).toBe(201);
    expect(typed.body).toMatchObject({ make: "Rare Make", model: "Unknown", make_id: null, model_id: null, needs_model: true });

    // Picking the model later links it.
    const picked = await request(app)
      .patch(`/me/cars/${typed.body.id}`)
      .set(bearer(user.accessToken))
      .send({ model_id: model.id, year: 2001, plate: typed.body.plate });
    expect(picked.status).toBe(200);
    expect(picked.body).toMatchObject({ make_id: make.id, model_id: model.id, needs_model: false });
  });

  it("refuses a hidden or unknown model for a new pick, and needs text without one", async () => {
    const { token, model, user } = await setup();
    await request(app).patch(`/admin/vehicle-models/${model.id}`).set(bearer(token)).send({ status: "hidden" });
    const hidden = await request(app)
      .post("/me/cars")
      .set(bearer(user.accessToken))
      .send({ model_id: model.id, year: 2015, plate: `KDE ${tag()}` });
    expect(hidden.status).toBe(422);
    expect(hidden.body.error.code).toBe("model_not_found");

    const unknown = await request(app)
      .post("/me/cars")
      .set(bearer(user.accessToken))
      .send({ model_id: `vmd_${ulid()}`, year: 2015, plate: `KDF ${tag()}` });
    expect(unknown.status).toBe(422);

    const bare = await request(app).post("/me/cars").set(bearer(user.accessToken)).send({ year: 2015, plate: `KDG ${tag()}` });
    expect(bare.status).toBe(422);
  });
});
