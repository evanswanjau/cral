import { apiPost } from "./api.js";
import type { LaunchKey } from "./launch.js";

/** "Notify me" (Phase 7 R3) - openapi/launch.yaml. Public; no answer says who is already listed. */

export const addLaunchInterest = (service: LaunchKey, contact: string) =>
  apiPost<Record<string, never>>("/launch/interest", { service, contact }, { auth: false });

export const stopLaunchMessages = (token: string) =>
  apiPost<void>("/launch/interest/opt-out", { token }, { auth: false });
