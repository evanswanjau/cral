import { apiGet, apiPost, apiPut } from "./api.js";

/** The launch switch (Phase 7 R2) - openapi/admin-settings.yaml. */

export type LaunchServices = { garage: boolean; parts: boolean; towing: boolean };

export const fetchLaunch = () => apiGet<{ services: LaunchServices }>("/admin/settings/launch");

export const saveLaunch = (services: LaunchServices) =>
  apiPut<{ services: LaunchServices }>("/admin/settings/launch", { services });

/** "Notify me" lists (Phase 7 R3) - openapi/admin-launch-interest.yaml. Staff only. */
export const fetchLaunchInterest = () =>
  apiGet<{ data: Array<{ service: keyof LaunchServices; waiting: number }> }>("/admin/launch-interest");

export const sendLaunchMessage = (
  service: keyof LaunchServices,
  input: { subject?: string; body: string },
  idempotencyKey: string,
) =>
  apiPost<{ data: Array<{ id: string; channel: string; recipient_count: number }> }>(
    `/admin/launch-interest/${service}/send`,
    input,
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
