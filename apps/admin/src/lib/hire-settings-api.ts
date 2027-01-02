import { apiGet, apiPut } from "./api.js";

/** "Require payment to hold and start a hire" (hire safety HS5) - openapi/admin-settings.yaml. */

export interface HireSettings {
  payment_required: boolean;
}

export const fetchHireSettings = () => apiGet<HireSettings>("/admin/settings/hire");

export const saveHireSettings = (payment_required: boolean) => apiPut<HireSettings>("/admin/settings/hire", { payment_required });
