import { setSession } from "./auth.js";

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | undefined;

  constructor(status: number, code: string, message: string, field?: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE" | "PATCH" | "PUT";
  body?: unknown;
  /** Multipart body - mutually exclusive with `body`. Skips the JSON Content-Type header so the browser sets its own multipart boundary. */
  formData?: FormData;
  /** Attach the access token, and transparently refresh-and-retry once on a 401. Default true. */
  auth?: boolean;
  /** Extra headers merged in on top of Content-Type/Authorization - e.g. Idempotency-Key. */
  headers?: Record<string, string>;
}

let refreshInFlight: Promise<boolean> | null = null;

/** Every call carries the session cookie and says it's the web app (web-session.ts). */
const WEB = { "X-CRAL-Client": "web" };

async function tryRefresh(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      // The refresh token is an HttpOnly cookie scoped to /auth; the API
      // reads it and sets fresh cookies. Nothing comes back to keep.
      const res = await fetch(`${API_BASE_URL}/auth/token/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", ...WEB },
        body: "{}",
      });
      if (!res.ok) {
        setSession(null);
        return false;
      }
      setSession(true);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 120_000;

async function request<T>(path: string, options: RequestOptions, isRetry = false): Promise<T> {
  const { method = "GET", body, formData, auth = true } = options;
  const headers: Record<string, string> = { ...WEB, ...options.headers };
  // formData: no Content-Type here - the browser sets its own multipart
  // boundary, which it can only do if this fetch doesn't specify one.
  if (formData === undefined && body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    // A hung request used to hang its screen forever (review #20). Uploads
    // get longer on a slow line; a timeout rejects like a network error.
    signal: AbortSignal.timeout(formData !== undefined ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
    // The session is the HttpOnly cookie; `auth: false` calls send it too
    // (harmless) so a sign-in response can set it.
    credentials: "include",
    ...(formData !== undefined
      ? { body: formData }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  });

  if (res.status === 401 && auth && !isRetry) {
    const refreshed = await tryRefresh();
    if (refreshed) return request<T>(path, options, true);
  }

  if (res.status === 204) return undefined as T;

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const error = payload?.error;
    throw new ApiClientError(
      res.status,
      error?.code ?? "unknown_error",
      error?.message ?? `Request to ${path} failed with ${res.status}`,
      error?.field,
    );
  }

  return payload as T;
}

export const apiGet = <T>(path: string, options: Omit<RequestOptions, "method" | "body"> = {}) =>
  request<T>(path, { ...options, method: "GET" });

export const apiPost = <T>(path: string, body?: unknown, options: Omit<RequestOptions, "method" | "body"> = {}) =>
  request<T>(path, { ...options, method: "POST", body });

export const apiDelete = <T>(path: string, options: Omit<RequestOptions, "method" | "body"> = {}) =>
  request<T>(path, { ...options, method: "DELETE" });

export const apiPatch = <T>(path: string, body?: unknown, options: Omit<RequestOptions, "method" | "body"> = {}) =>
  request<T>(path, { ...options, method: "PATCH", body });
