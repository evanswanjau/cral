import { apiGet, apiPatch, apiPost } from "./api.js";

/**
 * Parts store reference data (Phase 5 PT3, `openapi/parts-catalog.yaml`):
 * the category tree and the make/model list. `admin_super` only. Nothing
 * is deleted; a row is hidden instead.
 */

export type ListStatus = "active" | "hidden";

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  used_allowed: boolean;
  sort_order: number;
  status: ListStatus;
  created_at: string;
  children: AdminCategory[];
}

export interface AdminModel {
  id: string;
  make_id: string;
  name: string;
  status: ListStatus;
  created_at: string;
}

export interface AdminMake {
  id: string;
  name: string;
  status: ListStatus;
  created_at: string;
  models: AdminModel[];
}

export const fetchCategories = () => apiGet<{ data: AdminCategory[] }>("/admin/part-categories");
export const createCategory = (input: { name: string; parent_id?: string | null; used_allowed?: boolean }) =>
  apiPost<AdminCategory>("/admin/part-categories", input);
export const updateCategory = (
  id: string,
  input: Partial<{ name: string; parent_id: string | null; used_allowed: boolean; sort_order: number; status: ListStatus }>,
) => apiPatch<AdminCategory>(`/admin/part-categories/${id}`, input);

export const fetchMakes = () => apiGet<{ data: AdminMake[] }>("/admin/vehicle-makes");
export const createMake = (name: string) => apiPost<AdminMake>("/admin/vehicle-makes", { name });
export const updateMake = (id: string, input: Partial<{ name: string; status: ListStatus }>) =>
  apiPatch<AdminMake>(`/admin/vehicle-makes/${id}`, input);
export const createModel = (makeId: string, name: string) =>
  apiPost<AdminModel>(`/admin/vehicle-makes/${makeId}/models`, { name });
export const updateModel = (id: string, input: Partial<{ name: string; status: ListStatus }>) =>
  apiPatch<AdminModel>(`/admin/vehicle-models/${id}`, input);
