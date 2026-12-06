import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubBrowser } from "./browser-stubs.js";

/**
 * lib/api.ts: a 401 refreshes the session once and retries; two requests
 * that 401 together share one refresh (the single-flight guard); a failed
 * refresh signs the merchant out (review finding #16).
 */

stubBrowser();
const { apiGet, ApiClientError } = await import("../api.js");
const { setSession, getAccessToken } = await import("../auth.js");

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  setSession({ access_token: "old", refresh_token: "r-old" });
});

describe("401 refresh and retry", () => {
  it("refreshes once for two requests that fail together, then retries both with the new token", async () => {
    let refreshes = 0;
    const fetchMock = vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      if (url.endsWith("/auth/token/refresh")) {
        refreshes++;
        await new Promise((r) => setTimeout(r, 10));
        return json(200, { access_token: "new", refresh_token: "r-new" });
      }
      const auth = init?.headers?.["Authorization"];
      return auth === "Bearer new" ? json(200, { ok: url }) : json(401, { error: { code: "token_expired", message: "expired" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const [a, b] = await Promise.all([apiGet<{ ok: string }>("/a"), apiGet<{ ok: string }>("/b")]);
    expect(a.ok).toMatch(/\/a$/);
    expect(b.ok).toMatch(/\/b$/);
    expect(refreshes).toBe(1);
    expect(getAccessToken()).toBe("new");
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

  it("sends a timeout signal with every request", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: { signal?: unknown }) => json(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await apiGet("/a");
    const init = fetchMock.mock.calls[0]![1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
