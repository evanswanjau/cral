import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api.js";

/**
 * The launch switch (Phase 7 R2): `GET /launch` says which of garage,
 * parts and towing are open to the public. While one is off, a merchant
 * isn't offered it at sign-up and gets no menu item for it unless they
 * already have premises or a parts shop (`launch-offering.ts`). Merchant
 * routes themselves stay open: existing jobs and orders keep working.
 *
 * Until the first answer, and if it fails, the last answer this browser
 * saw is used, else garage and parts are treated as off.
 */

export type LaunchServices = { garage: boolean; parts: boolean; towing: boolean };

const STORE_KEY = "cral-launch-v1";
const CLOSED: LaunchServices = { garage: false, parts: false, towing: false };

function readStored(): LaunchServices | undefined {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return undefined;
    const v = JSON.parse(raw) as Partial<LaunchServices>;
    if (typeof v.garage === "boolean" && typeof v.parts === "boolean" && typeof v.towing === "boolean") return v as LaunchServices;
  } catch {
    // Storage blocked or corrupt: closed.
  }
  return undefined;
}

async function fetchLaunch(): Promise<LaunchServices> {
  const res = await apiGet<{ services: LaunchServices }>("/launch", { auth: false });
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(res.services));
  } catch {
    // Not remembered; fine.
  }
  return res.services;
}

/** `ready` is false only while nothing is known yet (no remembered answer, first request in flight). */
export function useLaunchState(): { services: LaunchServices; ready: boolean } {
  const { data, isError } = useQuery({
    queryKey: ["launch"],
    queryFn: fetchLaunch,
    staleTime: 30_000,
    initialData: readStored,
    initialDataUpdatedAt: 0,
  });
  return { services: data ?? CLOSED, ready: data !== undefined || isError };
}

export function useLaunch(): LaunchServices {
  return useLaunchState().services;
}
