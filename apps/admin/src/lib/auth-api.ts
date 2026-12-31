import type { AdminRole } from "@cral/types/src/ops-access";
import { apiGet, apiPost } from "./api.js";

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

// One definition, shared with the API (Phase 7 O1).
export type { AdminRole };

export interface AdminMe {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  assigned_queues: string[];
}

/** Email + password. A right password is a session. */
export function adminLogin(email: string, password: string, deviceId: string) {
  return apiPost<TokenPair>(
    "/admin/auth/login",
    { email, password, device_id: deviceId },
    { auth: false },
  );
}

export function getAdminMe() {
  return apiGet<AdminMe>("/admin/auth/me");
}

export function adminLogout() {
  return apiPost<void>("/admin/auth/logout");
}
