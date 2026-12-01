import { apiGet } from "./api.js";

/**
 * CRAL's own reference lists for the parts store (Phase 5 PT3,
 * `openapi/parts-catalog.yaml`): the category tree and the make/model
 * list. Public, whole lists (short, and every screen needs all of them).
 */

export interface VehicleMake {
  id: string;
  name: string;
  models: { id: string; name: string }[];
}

export interface PartCategory {
  id: string;
  name: string;
  slug: string;
  used_allowed: boolean;
  children: { id: string; name: string; slug: string; used_allowed: boolean }[];
}

export const listVehicleMakes = () => apiGet<{ data: VehicleMake[] }>("/catalog/vehicle-makes");
export const listPartCategories = () => apiGet<{ data: PartCategory[] }>("/catalog/part-categories");

/** The query key every screen shares, so the list is fetched once. */
export const VEHICLE_MAKES_KEY = ["catalog", "vehicle-makes"] as const;
