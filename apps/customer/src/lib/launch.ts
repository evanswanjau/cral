import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api.js";
import { SERVICES, type ComingService, type LiveService, type Service, type ServiceKey } from "./services.js";

/**
 * The launch switch (Phase 7 R2): `GET /launch` says which of garage,
 * parts and towing are open. The API is the guard (closed routes 404);
 * this only decides what the site shows.
 *
 * Until the first answer arrives, and if it fails, the last answer this
 * browser saw is used, else everything switched is treated as off: the
 * site never advertises a service it can't confirm is open.
 */

export type LaunchKey = "garage" | "parts" | "towing";
export type LaunchServices = Record<LaunchKey, boolean>;

const LAUNCH_KEYS: readonly LaunchKey[] = ["garage", "parts", "towing"];
const STORE_KEY = "cral-launch-v1";
const CLOSED: LaunchServices = { garage: false, parts: false, towing: false };

export function isLaunchKey(key: ServiceKey): key is LaunchKey {
  return (LAUNCH_KEYS as readonly string[]).includes(key);
}

function readStored(): LaunchServices | undefined {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return undefined;
    const v = JSON.parse(raw) as Partial<LaunchServices>;
    if (LAUNCH_KEYS.every((k) => typeof v[k] === "boolean")) return v as LaunchServices;
  } catch {
    // Storage blocked or corrupt: fall through to closed.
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

/**
 * `ready` is false only while nothing is known yet: no remembered answer
 * and the first request still in flight. A failed request with nothing
 * remembered is ready, and closed.
 */
export function useLaunch(): { services: LaunchServices; ready: boolean } {
  const { data, isError } = useQuery({
    queryKey: ["launch"],
    queryFn: fetchLaunch,
    staleTime: 30_000,
    initialData: readStored,
    // The remembered value is a start, not an answer: always ask once.
    initialDataUpdatedAt: 0,
  });
  return { services: data ?? CLOSED, ready: data !== undefined || isError };
}

/** A switched-off service reads as "coming": no tab, no door, no footer link. */
export function withLaunch(services: Service[], launch: LaunchServices): Service[] {
  return services.map((s): Service => {
    if (s.status !== "live" || !isLaunchKey(s.key) || launch[s.key]) return s;
    const coming: ComingService = {
      status: "coming",
      key: s.key,
      label: s.label,
      kicker: s.kicker,
      pill: "NEXT",
      title: s.h1,
      sub: s.lede,
      icon: s.icon,
    };
    return coming;
  });
}

export function useServices(): { live: LiveService[]; coming: ComingService[] } {
  const { services } = useLaunch();
  const all = withLaunch(SERVICES, services);
  return {
    live: all.filter((s): s is LiveService => s.status === "live"),
    coming: all.filter((s): s is ComingService => s.status === "coming"),
  };
}
