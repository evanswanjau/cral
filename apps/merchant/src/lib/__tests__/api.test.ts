import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubBrowser } from "./browser-stubs.js";

/**
 * lib/api.ts: every call says it's the web app and sends the cookie; a
 * 401 refreshes the cookie session once and retries; two requests that
 * 401 together share one refresh (the single-flight guard); a failed
 * refresh signs the merchant out (review finding #16).
 */

stubBrowser();
const { apiGet, ApiClientError } = await import("../api.js");
const { setSession, getAccessToken } = await import("../auth.js");

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
type Init = { headers?: Record<string, string>; credentials?: string; signal?: unknown };

beforeEach(() => {
  setSession(true);
});

describe("cookie requests, 401 refresh and retry", () => {
  it("sends the web header and the cookie, never a Bearer token", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: Init) => json(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await apiGet("/a");
    const init = fetchMock.mock.calls[0]![1];
    expect(init.headers?.["X-CRAL-Client"]).toBe("web");
    expect(init.headers?.["Authorization"]).toBeUndefined();
    expect(init.credentials).toBe("include");
  });

  it("refreshes once for two requests that fail together, then retries both", async () => {
    let refreshes = 0;
    let fresh = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.endsWith("/auth/token/refresh")) {
          refreshes++;
          await new Promise((r) => setTimeout(r, 10));
          fresh = true;
          return json(200, { signed_in: true, expires_in: 900 });
        }
        return fresh ? json(200, { ok: url }) : json(401, { error: { code: "token_expired", message: "expired" } });
      }),
    );

    const [a, b] = await Promise.all([apiGet<{ ok: string }>("/a"), apiGet<{ ok: string }>("/b")]);
    expect(a.ok).toMatch(/\/a$/);
    expect(b.ok).toMatch(/\/b$/);
    expect(refreshes).toBe(1);
    expect(getAccessToken()).toBe("cookie");
  });

  it("signs out and surfaces the 401 when the refresh fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/auth/token/refresh") ? json(401, { error: { code: "invalid_refresh", message: "no" } }) : json(401, { error: { code: "token_expired", message: "expired" } }),
      ),
    );
    await expect(apiGet("/a")).rejects.toBeInstanceOf(ApiClientError);
    expect(getAccessToken()).toBeNull();
  });

  it("never refreshes or retries a wrong password (401 invalid_credentials)", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: Init) =>
      json(401, { error: { code: "invalid_credentials", message: "That password isn't right.", field: "password" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiGet("/auth/x")).rejects.toMatchObject({ code: "invalid_credentials", message: "That password isn't right." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBe("cookie");
  });

  it("sends a timeout signal with every request", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: Init) => json(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await apiGet("/a");
    expect(fetchMock.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });
});
