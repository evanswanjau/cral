import { apiGet, apiPut } from "./api.js";

/** The launch switch (Phase 7 R2) - openapi/admin-settings.yaml. */

export type LaunchServices = { garage: boolean; parts: boolean; towing: boolean };

export const fetchLaunch = () => apiGet<{ services: LaunchServices }>("/admin/settings/launch");

export const saveLaunch = (services: LaunchServices) =>
  apiPut<{ services: LaunchServices }>("/admin/settings/launch", { services });
