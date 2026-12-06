import { beforeEach, describe, expect, it, vi } from "vitest";
import { stubBrowser } from "./browser-stubs.js";

/**
 * lib/auth.ts since one login (identity-auth.md "One login, two
 * portals"): the session is an HttpOnly cookie, so nothing token-like is
 * stored here; an assist token lives in this tab's sessionStorage only;
 * every session change empties the query cache so one account's data
 * never shows in the next (review finding #16).
 */

const stores = stubBrowser();
const { setSession, getAccessToken, getAssistToken, setAssistToken, getCurrentUserId } = await import("../auth.js");
const { queryClient } = await import("../query-client.js");

beforeEach(() => {
  setSession(null);
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

describe("cookie session state", () => {
  it("a sign-in response marks the session in, keeps the user id, and stores no token", () => {
    setSession({ signed_in: true, expires_in: 900, user: { id: "usr_1" } });
    expect(getAccessToken()).toBe("cookie");
    expect(getCurrentUserId()).toBe("usr_1");
    const stored = [...Array(stores.localStorage.length).keys()].map((i) => stores.localStorage.getItem(stores.localStorage.key(i)!));
    expect(stored).toEqual(["1"]);
    expect(stores.sessionStorage.length).toBe(0);
  });

  it("a response without signed_in is not a sign-in", () => {
    setSession({ challenge_id: "x" });
    expect(getAccessToken()).toBeNull();
  });

  it("an assist token is kept for this tab only and ends with sign-out", () => {
    setAssistToken("assist-t");
    expect(getAssistToken()).toBe("assist-t");
    expect(getAccessToken()).toBe("assist");
    expect(stores.localStorage.getItem("cral_merchant_assist_token")).toBeNull();
    setSession(null);
    expect(getAssistToken()).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(getCurrentUserId()).toBeNull();
  });

  it("empties the query cache on every session change", () => {
    const clear = vi.spyOn(queryClient, "clear");
    setSession(true);
    setSession(null);
    expect(clear).toHaveBeenCalledTimes(2);
  });
});
