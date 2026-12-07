import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "../api.js";
import { createKeyedAttempt } from "../keyed-attempt.js";
import { payForBooking } from "../payments-api.js";
import { createBooking } from "../bookings-api.js";

/** Phase 7 C3 review focus: a double tap is one request; a retry never books twice. */

const apiPost = vi.hoisted(() => vi.fn());
vi.mock("../api.js", async (orig) => ({ ...(await orig<typeof import("../api.js")>()), apiPost }));

let n = 0;
const keys = () => `key-${++n}`;

beforeEach(() => {
  apiPost.mockReset();
  n = 0;
});

describe("createKeyedAttempt", () => {
  it("a double tap on Pay sends one request with one key", async () => {
    let resolve!: (v: unknown) => void;
    apiPost.mockReturnValue(new Promise((r) => (resolve = r)));
    const pay = createKeyedAttempt((k) => payForBooking("bk_1", "0712345678", k), keys);
    const first = pay.run();
    const second = pay.run();
    expect(second).toBe(first);
    resolve({ payment_request_id: "pay_1", status: "pending" });
    await first;
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost.mock.calls[0]![2]).toEqual({ headers: { "Idempotency-Key": "key-1" } });
  });

  it("try again after a timeout posts to the same booking with a new key, never to /bookings", async () => {
    apiPost.mockResolvedValue({ payment_request_id: "pay_1", status: "pending" });
    const pay = createKeyedAttempt((k) => payForBooking("bk_1", "0712345678", k), keys);
    await pay.run();
    pay.reset(); // the prompt timed out
    await pay.run();
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost.mock.calls.map((c) => c[0])).toEqual(["/bookings/bk_1/pay", "/bookings/bk_1/pay"]);
    const sent = apiPost.mock.calls.map((c) => (c[2] as { headers: Record<string, string> }).headers["Idempotency-Key"]);
    expect(sent[0]).not.toBe(sent[1]);
  });

  it("a network failure keeps the key, so the retry is the same attempt", async () => {
    apiPost.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ id: "bk_1" });
    const send = createKeyedAttempt((k) => createBooking({ vehicle_id: "veh_1", pickup_at: "a", dropoff_at: "b" }, k), keys);
    await expect(send.run()).rejects.toThrow();
    await send.run();
    const sent = apiPost.mock.calls.map((c) => (c[2] as { headers: Record<string, string> }).headers["Idempotency-Key"]);
    expect(sent).toEqual(["key-1", "key-1"]);
    expect(apiPost.mock.calls.every((c) => c[0] === "/bookings")).toBe(true);
  });

  it("keeps the key while the first request is still in progress on the server", async () => {
    apiPost.mockRejectedValueOnce(new ApiClientError(409, "idempotency_in_progress", "busy"));
    const pay = createKeyedAttempt((k) => payForBooking("bk_1", "0712345678", k), keys);
    await expect(pay.run()).rejects.toThrow();
    expect(pay.currentKey()).toBe("key-1");
  });

  it("drops the key when the server refused the request", async () => {
    apiPost.mockRejectedValueOnce(new ApiClientError(422, "invalid_phone", "bad"));
    const pay = createKeyedAttempt((k) => payForBooking("bk_1", "07", k), keys);
    await expect(pay.run()).rejects.toThrow();
    expect(pay.currentKey()).toBeNull();
  });
});
