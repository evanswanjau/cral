import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { db } from "../db/client.js";
import { createVerifiedTestUser } from "../test/helpers.js";

/**
 * One sign-in for the customer site and the merchant portal
 * (middleware/web-session.ts). The web apps get HttpOnly cookies, never a
 * token in the body; the cookie authenticates like a Bearer header; a
 * cookie-authenticated write needs an allowed Origin; refresh and sign-out
 * work from the cookie; Bearer clients are unchanged.
 */

const app = createApp();
const userIds: string[] = [];
const ORIGIN = "http://localhost:5173";
const web = { "X-CRAL-Client": "web", Origin: ORIGIN };

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

async function signedInWeb(remember = true) {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  const res = await request(app).post("/auth/login").set(web).send({ identifier: u.email, password: "correct horse battery staple", device_id: "web-test", remember });
  return { u, res };
}

const cookiesOf = (res: request.Response): string[] => {
  const raw = res.headers["set-cookie"] as unknown;
  return Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [];
};
const cookie = (res: request.Response, name: string) => cookiesOf(res).find((c) => c.startsWith(`${name}=`));
const jar = (res: request.Response) =>
  cookiesOf(res)
    .map((c) => c.split(";")[0]!)
    .filter((c) => !c.endsWith("="))
    .join("; ");

describe("web session cookies", () => {
  it("signs a web app in with HttpOnly cookies and no token in the body", async () => {
    const { res } = await signedInWeb();
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeUndefined();
    expect(res.body.refresh_token).toBeUndefined();
    expect(res.body.signed_in).toBe(true);
    const at = cookie(res, "cral_at")!;
    const rt = cookie(res, "cral_rt")!;
    expect(at).toMatch(/HttpOnly/i);
    expect(at).toMatch(/SameSite=Lax/i);
    expect(at).not.toMatch(/Domain=/i);
    expect(rt).toMatch(/Path=\/auth/);
    expect(rt).toMatch(/Max-Age=/);
  });

  it("without Remember me, the refresh cookie ends with the browser session", async () => {
    const { res } = await signedInWeb(false);
    expect(cookie(res, "cral_rt")).not.toMatch(/Max-Age=/);
  });

  it("authenticates from the cookie, and /me says whether there's a merchant account", async () => {
    const { res } = await signedInWeb();
    const me = await request(app).get("/me").set("Cookie", jar(res));
    expect(me.status).toBe(200);
    expect(me.body.active_merchant_id).toBeNull();
  });

  it("refuses a cookie-authenticated write from another origin or none", async () => {
    const { res } = await signedInWeb();
    const c = jar(res);
    const evil = await request(app).post("/auth/logout").set("Cookie", c).set("Origin", "https://evil.example").send({});
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe("origin_not_allowed");
    expect((await request(app).post("/auth/logout").set("Cookie", c).send({})).status).toBe(403);
  });

  it("refreshes from the cookie, rotating it, and signs out clearing both", async () => {
    const { res } = await signedInWeb();
    const refreshed = await request(app).post("/auth/token/refresh").set(web).set("Cookie", jar(res)).send({});
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.access_token).toBeUndefined();
    expect(cookie(refreshed, "cral_rt")).toBeDefined();
    expect(cookie(refreshed, "cral_rt")).not.toBe(cookie(res, "cral_rt"));

    const out = await request(app).post("/auth/logout").set(web).set("Cookie", jar(refreshed)).send({});
    expect(out.status).toBe(204);
    expect(cookie(out, "cral_at")).toMatch(/Expires=Thu, 01 Jan 1970/);
    // The session row is revoked: the old access cookie no longer works.
    expect((await request(app).get("/me").set("Cookie", jar(refreshed))).status).toBe(401);
  });

  it("leaves Bearer clients as they were", async () => {
    const u = await createVerifiedTestUser();
    userIds.push(u.userId);
    const res = await request(app).post("/auth/login").send({ identifier: u.email, password: "correct horse battery staple", device_id: "bearer-test" });
    expect(res.body.access_token).toEqual(expect.any(String));
    expect(cookie(res, "cral_at")).toBeUndefined();
    expect((await request(app).get("/me").set("Authorization", `Bearer ${res.body.access_token}`)).status).toBe(200);
  });
});
