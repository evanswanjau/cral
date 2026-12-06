import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubBrowser } from "./browser-stubs.js";

/**
 * lib/auth.ts: "remember me" decides where the tokens live, and every
 * session change empties the query cache so one account's data never
 * shows in the next (review finding #16).
 */

const stores = stubBrowser();
const { setSession, getAccessToken, getRefreshToken, updateTokens } = await import("../auth.js");
const { queryClient } = await import("../query-client.js");

const T = (n: number) => ({ access_token: `a${n}`, refresh_token: `r${n}` });

beforeEach(() => {
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

describe("session storage", () => {
  it("keeps a remembered session in localStorage", () => {
    setSession(T(1), true);
    expect(getAccessToken()).toBe("a1");
    expect(stores.localStorage.getItem("cral_merchant_access_token")).toBe("a1");
    expect(stores.sessionStorage.length).toBe(0);
  });

  it("keeps an unremembered session in sessionStorage only", () => {
    setSession(T(1), true);
    setSession(T(2), false);
    expect(getAccessToken()).toBe("a2");
    expect(stores.sessionStorage.getItem("cral_merchant_access_token")).toBe("a2");
    expect(stores.localStorage.getItem("cral_merchant_access_token")).toBeNull();
  });

  it("refreshes tokens where the session already lives", () => {
    setSession(T(1), false);
    updateTokens(T(3));
    expect(stores.sessionStorage.getItem("cral_merchant_refresh_token")).toBe("r3");
    expect(getRefreshToken()).toBe("r3");
  });

  it("signing out clears both storages", () => {
    setSession(T(1), true);
    setSession(null);
    expect(getAccessToken()).toBeNull();
    expect(stores.localStorage.length).toBe(0);
  });

  it("empties the query cache on every session change", () => {
    const clear = vi.spyOn(queryClient, "clear");
    setSession(T(1));
    setSession(null);
    expect(clear).toHaveBeenCalledTimes(2);
  });
});
