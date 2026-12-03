import type { Knex } from "knex";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";

/**
 * Parts store reference data (Phase 5 PT3) - openapi/parts-catalog.yaml.
 * The category tree merchants file products under, and the make/model
 * list fitment and "fits my car" use. CRAL owns both: Ops edits them
 * (`admin_super`), the public reads what is active. Nothing is deleted;
 * a row is hidden instead, so products and cars pointing at it keep
 * working.
 */

export type ListStatus = "active" | "hidden";

export interface CategoryRow {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  used_allowed: boolean;
  sort_order: number;
  status: ListStatus;
  created_at: Date;
  updated_at: Date;
}

export interface MakeRow {
  id: string;
  name: string;
  status: ListStatus;
  created_at: Date;
  updated_at: Date;
}

export interface ModelRow {
  id: string;
  make_id: string;
  name: string;
  status: ListStatus;
  created_at: Date;
  updated_at: Date;
}

export interface AdminCtx {
  adminId: string;
  ip: string | null;
  requestId: string | null;
}

function notFound(code: string, message: string): never {
  throw new ApiError({ status: 404, type: "not_found", code, message });
}
function conflict(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message, ...(field ? { field } : {}) });
}
function invalid(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}

function audit(trx: Knex.Transaction, ctx: AdminCtx, action: string, entityType: string, entityId: string, before?: unknown, after?: unknown) {
  return writeAuditEntry(trx, {
    actorId: ctx.adminId,
    actorType: "admin",
    action,
    entityType,
    entityId,
    before,
    after,
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
}

/** Collapses runs of whitespace so "Brake  pads " and "Brake pads" are one name. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "category";
}

// ---------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------

function serializeCategory(c: CategoryRow) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    parent_id: c.parent_id,
    used_allowed: c.used_allowed,
    sort_order: c.sort_order,
    status: c.status,
    created_at: c.created_at.toISOString(),
  };
}

function byOrderThenName<T extends { sort_order: number; name: string }>(a: T, b: T): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

/** Groups rows into the two-level tree, top level and children each in sort order then name. */
function toTree(rows: CategoryRow[]) {
  const children = new Map<string, CategoryRow[]>();
  for (const r of rows) {
    if (r.parent_id) children.set(r.parent_id, [...(children.get(r.parent_id) ?? []), r]);
  }
  return rows
    .filter((r) => !r.parent_id)
    .sort(byOrderThenName)
    .map((top) => ({ top, children: (children.get(top.id) ?? []).sort(byOrderThenName) }));
}

export async function listPublicCategories() {
  const rows = await db<CategoryRow>("part_categories").where({ status: "active" }).select("*");
  return {
    data: toTree(rows).map(({ top, children }) => ({
      id: top.id,
      name: top.name,
      slug: top.slug,
      used_allowed: top.used_allowed,
      children: children.map((c) => ({ id: c.id, name: c.name, slug: c.slug, used_allowed: c.used_allowed })),
    })),
  };
}

export async function listAdminCategories() {
  const rows = await db<CategoryRow>("part_categories").select("*");
  return {
    data: toTree(rows).map(({ top, children }) => ({
      ...serializeCategory(top),
      children: children.map((c) => ({ ...serializeCategory(c), children: [] })),
    })),
  };
}

async function requireCategory(trx: Knex.Transaction | Knex, id: string): Promise<CategoryRow> {
  const row = await trx<CategoryRow>("part_categories").where({ id }).first();
  if (!row) notFound("category_not_found", "That category doesn't exist.");
  return row;
}

/** A parent must be top level: two levels, never three. */
async function checkParent(trx: Knex.Transaction, parentId: string, selfId?: string): Promise<CategoryRow> {
  if (selfId && parentId === selfId) invalid("category_too_deep", "A category can't be its own parent.", "parent_id");
  const parent = await requireCategory(trx, parentId);
  if (parent.parent_id) {
    invalid("category_too_deep", "Categories go two levels deep. Pick a top-level category as the parent.", "parent_id");
  }
  return parent;
}

/**
 * A slug nobody has: the name's own, then prefixed with the parent's
 * ("engine-sensors" next to "electrical-sensors"), then numbered.
 */
async function freeSlug(trx: Knex.Transaction, name: string, parent: CategoryRow | null): Promise<string> {
  const base = slugify(name);
  const candidates = [base, ...(parent ? [`${parent.slug}-${base}`] : [])];
  for (const c of candidates) {
    if (!(await trx("part_categories").where({ slug: c }).first("id"))) return c;
  }
  const stem = candidates[candidates.length - 1]!;
  for (let n = 2; ; n++) {
    const c = `${stem}-${n}`;
    if (!(await trx("part_categories").where({ slug: c }).first("id"))) return c;
  }
}

function rethrowCategoryName(err: unknown): never {
  if (isUniqueViolation(err, "part_categories_sibling_name_unique")) {
    conflict("category_exists", "There's already a category with that name in the same place.", "name");
  }
  throw err;
}

export interface CreateCategoryInput {
  name: string;
  parent_id?: string | null | undefined;
  used_allowed?: boolean | undefined;
  sort_order?: number | undefined;
}

export async function createCategory(input: CreateCategoryInput, ctx: AdminCtx) {
  const name = cleanName(input.name);
  const row = await db
    .transaction(async (trx) => {
      const parent = input.parent_id ? await checkParent(trx, input.parent_id) : null;
      const [created] = await trx<CategoryRow>("part_categories")
        .insert({
          id: generateId("partCategory"),
          parent_id: parent?.id ?? null,
          name,
          slug: await freeSlug(trx, name, parent),
          used_allowed: input.used_allowed ?? true,
          sort_order: input.sort_order ?? 0,
        })
        .returning("*");
      if (!created) throw new Error("Failed to create category");
      await audit(trx, ctx, "part_category.created", "part_category", created.id, undefined, serializeCategory(created));
      return created;
    })
    .catch(rethrowCategoryName);
  return { ...serializeCategory(row), children: [] };
}

export interface UpdateCategoryInput {
  name?: string | undefined;
  parent_id?: string | null | undefined;
  used_allowed?: boolean | undefined;
  sort_order?: number | undefined;
  status?: ListStatus | undefined;
}

export async function updateCategory(id: string, input: UpdateCategoryInput, ctx: AdminCtx) {
  const row = await db
    .transaction(async (trx) => {
      const before = await trx<CategoryRow>("part_categories").where({ id }).forUpdate().first();
      if (!before) notFound("category_not_found", "That category doesn't exist.");

      const patch: Partial<CategoryRow> = {};
      if (input.name !== undefined) patch.name = cleanName(input.name);
      if (input.used_allowed !== undefined) patch.used_allowed = input.used_allowed;
      if (input.sort_order !== undefined) patch.sort_order = input.sort_order;
      if (input.status !== undefined) patch.status = input.status;
      if (input.parent_id !== undefined && input.parent_id !== before.parent_id) {
        if (input.parent_id) {
          await checkParent(trx, input.parent_id, id);
          const hasChildren = await trx("part_categories").where({ parent_id: id }).first("id");
          if (hasChildren) {
            invalid("category_too_deep", "This category has its own sub-categories, so it has to stay at the top level.", "parent_id");
          }
        }
        patch.parent_id = input.parent_id;
      }
      if (!Object.keys(patch).length) return before;

      const [after] = await trx<CategoryRow>("part_categories")
        .where({ id })
        .update({ ...patch, updated_at: new Date() })
        .returning("*");
      if (!after) throw new Error("Failed to update category");
      await audit(trx, ctx, "part_category.updated", "part_category", id, serializeCategory(before), serializeCategory(after));
      return after;
    })
    .catch(rethrowCategoryName);
  const children = await db<CategoryRow>("part_categories").where({ parent_id: row.id }).select("*");
  return {
    ...serializeCategory(row),
    children: children.sort(byOrderThenName).map((c) => ({ ...serializeCategory(c), children: [] })),
  };
}

// ---------------------------------------------------------------------
// Makes and models
// ---------------------------------------------------------------------

function serializeModel(m: ModelRow) {
  return { id: m.id, make_id: m.make_id, name: m.name, status: m.status, created_at: m.created_at.toISOString() };
}
function serializeMake(m: MakeRow, models: ModelRow[]) {
  return {
    id: m.id,
    name: m.name,
    status: m.status,
    created_at: m.created_at.toISOString(),
    models: models.map(serializeModel),
  };
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

function groupModels(models: ModelRow[]): Map<string, ModelRow[]> {
  const out = new Map<string, ModelRow[]>();
  for (const m of [...models].sort(byName)) out.set(m.make_id, [...(out.get(m.make_id) ?? []), m]);
  return out;
}

export async function listPublicMakes() {
  const makes = await db<MakeRow>("vehicle_makes").where({ status: "active" }).select("*");
  const models = makes.length
    ? await db<ModelRow>("vehicle_models").where({ status: "active" }).whereIn("make_id", makes.map((m) => m.id)).select("*")
    : [];
  const grouped = groupModels(models);
  return {
    data: makes.sort(byName).map((m) => ({
      id: m.id,
      name: m.name,
      models: (grouped.get(m.id) ?? []).map((x) => ({ id: x.id, name: x.name })),
    })),
  };
}

export async function listAdminMakes() {
  const [makes, models] = await Promise.all([
    db<MakeRow>("vehicle_makes").select("*"),
    db<ModelRow>("vehicle_models").select("*"),
  ]);
  const grouped = groupModels(models);
  return { data: makes.sort(byName).map((m) => serializeMake(m, grouped.get(m.id) ?? [])) };
}

function rethrowMakeName(err: unknown): never {
  if (isUniqueViolation(err, "vehicle_makes_name_unique")) conflict("make_exists", "That make is already on the list.", "name");
  throw err;
}
function rethrowModelName(err: unknown): never {
  if (isUniqueViolation(err, "vehicle_models_make_name_unique")) {
    conflict("model_exists", "That model is already on the list for this make.", "name");
  }
  throw err;
}

export async function createMake(input: { name: string }, ctx: AdminCtx) {
  const row = await db
    .transaction(async (trx) => {
      const [created] = await trx<MakeRow>("vehicle_makes")
        .insert({ id: generateId("vehicleMake"), name: cleanName(input.name) })
        .returning("*");
      if (!created) throw new Error("Failed to create make");
      await audit(trx, ctx, "vehicle_make.created", "vehicle_make", created.id, undefined, { name: created.name });
      return created;
    })
    .catch(rethrowMakeName);
  return serializeMake(row, []);
}

export async function updateMake(id: string, input: { name?: string | undefined; status?: ListStatus | undefined }, ctx: AdminCtx) {
  const row = await db
    .transaction(async (trx) => {
      const before = await trx<MakeRow>("vehicle_makes").where({ id }).forUpdate().first();
      if (!before) notFound("make_not_found", "That make doesn't exist.");
      const patch: Partial<MakeRow> = {};
      if (input.name !== undefined) patch.name = cleanName(input.name);
      if (input.status !== undefined) patch.status = input.status;
      if (!Object.keys(patch).length) return before;
      const [after] = await trx<MakeRow>("vehicle_makes").where({ id }).update({ ...patch, updated_at: new Date() }).returning("*");
      if (!after) throw new Error("Failed to update make");
      await audit(trx, ctx, "vehicle_make.updated", "vehicle_make", id, { name: before.name, status: before.status }, { name: after.name, status: after.status });
      return after;
    })
    .catch(rethrowMakeName);
  const models = await db<ModelRow>("vehicle_models").where({ make_id: row.id }).select("*");
  return serializeMake(row, models.sort(byName));
}

export async function createModel(makeId: string, input: { name: string }, ctx: AdminCtx) {
  const row = await db
    .transaction(async (trx) => {
      const make = await trx<MakeRow>("vehicle_makes").where({ id: makeId }).first();
      if (!make) notFound("make_not_found", "That make doesn't exist.");
      const [created] = await trx<ModelRow>("vehicle_models")
        .insert({ id: generateId("vehicleModel"), make_id: make.id, name: cleanName(input.name) })
        .returning("*");
      if (!created) throw new Error("Failed to create model");
      await audit(trx, ctx, "vehicle_model.created", "vehicle_model", created.id, undefined, { make: make.name, name: created.name });
      return created;
    })
    .catch(rethrowModelName);
  return serializeModel(row);
}

export async function updateModel(id: string, input: { name?: string | undefined; status?: ListStatus | undefined }, ctx: AdminCtx) {
  const row = await db
    .transaction(async (trx) => {
      const before = await trx<ModelRow>("vehicle_models").where({ id }).forUpdate().first();
      if (!before) notFound("model_not_found", "That model doesn't exist.");
      const patch: Partial<ModelRow> = {};
      if (input.name !== undefined) patch.name = cleanName(input.name);
      if (input.status !== undefined) patch.status = input.status;
      if (!Object.keys(patch).length) return before;
      const [after] = await trx<ModelRow>("vehicle_models").where({ id }).update({ ...patch, updated_at: new Date() }).returning("*");
      if (!after) throw new Error("Failed to update model");
      await audit(trx, ctx, "vehicle_model.updated", "vehicle_model", id, { name: before.name, status: before.status }, { name: after.name, status: after.status });
      return after;
    })
    .catch(rethrowModelName);
  return serializeModel(row);
}

// ---------------------------------------------------------------------
// My cars: linking a car to the list
// ---------------------------------------------------------------------

export interface ResolvedCarModel {
  make: string;
  model: string;
  make_id: string | null;
  model_id: string | null;
}

/**
 * What a My cars row stores for its make and model. With `model_id` the
 * list is the truth: the text is written from it (a hidden model is still
 * accepted for a car already on it, never for a new pick). Without one,
 * the typed text is kept, and linked to the list when it matches one make
 * and one of its active models exactly, ignoring case.
 */
export async function resolveCarModel(
  trx: Knex.Transaction | Knex,
  input: { model_id?: string | null | undefined; make?: string | undefined; model?: string | undefined },
  current?: { model_id: string | null },
): Promise<ResolvedCarModel> {
  if (input.model_id) {
    const row = (await trx("vehicle_models as vm")
      .join("vehicle_makes as mk", "mk.id", "vm.make_id")
      .where("vm.id", input.model_id)
      .select("vm.id", "vm.make_id", "vm.name", "vm.status", "mk.name as make_name", "mk.status as make_status")
      .first()) as { id: string; make_id: string; name: string; status: ListStatus; make_name: string; make_status: ListStatus } | undefined;
    const keeping = current?.model_id === input.model_id;
    if (!row || (!keeping && (row.status !== "active" || row.make_status !== "active"))) {
      invalid("model_not_found", "Pick the model from the list.", "model_id");
    }
    return { make: row.make_name, model: row.name, make_id: row.make_id, model_id: row.id };
  }
  const make = cleanName(input.make ?? "");
  const model = cleanName(input.model ?? "");
  if (make.length < 2) invalid("make_required", "Enter the make, like Toyota.", "make");
  if (!model.length) invalid("model_required", "Enter the model, like Fielder.", "model");
  const match = (await trx("vehicle_models as vm")
    .join("vehicle_makes as mk", "mk.id", "vm.make_id")
    .whereRaw("lower(mk.name) = lower(?)", [make])
    .whereRaw("lower(vm.name) = lower(?)", [model])
    .where({ "mk.status": "active", "vm.status": "active" })
    .select("mk.id as make_id", "vm.id as model_id", "mk.name as make_name", "vm.name as model_name")
    .first()) as { make_id: string; model_id: string; make_name: string; model_name: string } | undefined;
  if (match) return { make: match.make_name, model: match.model_name, make_id: match.make_id, model_id: match.model_id };
  return { make, model, make_id: null, model_id: null };
}
