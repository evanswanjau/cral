import type { NextFunction, Request, Response } from "express";
import { ApiError } from "@cral/types";
import { ACCESS_TOKEN_TTL_SECONDS } from "../lib/jwt.js";

/**
 * One sign-in for the customer site and the merchant portal (2026-12-05
 * design, `docs/decisions/identity-auth.md` "One login, two portals").
 *
 * The two web apps send `X-CRAL-Client: web`. For them the session lives
 * in two `HttpOnly` cookies on the API host, so no script on either page
 * can read a token:
 *
 * - `cral_at`: the access JWT, `Path=/`, lives as long as the token.
 * - `cral_rt`: the refresh token, `Path=/auth`, 30 days with "Remember
 *   me", a browser-session cookie without (`cral_rm` remembers which).
 *
 * Host-only (no `Domain`), so `api.cral.co.ke`'s cookie never reaches
 * `dev.api.cral.co.ke` or anything else on the VPS. `SameSite=Lax`:
 * `cral.co.ke` -> `api.cral.co.ke` is same-site, so it travels with
 * `credentials: "include"`; a page on another site can't send it on a
 * POST. On top, every state-changing request authenticated by cookie must
 * carry an `Origin` from the CORS allowlist (CSRF).
 *
 * Everything else is unchanged: a request with `Authorization: Bearer`
 * (the API tests, an assist session, any non-browser client) works as
 * before, and gets tokens in the body. The session row stays the source of
 * truth: `authenticate()` checks it on every request either way.
 */

export const ACCESS_COOKIE = "cral_at";
export const REFRESH_COOKIE = "cral_rt";
export const REMEMBER_COOKIE = "cral_rm";
const REFRESH_PATH = "/auth";
const REFRESH_MAX_AGE_MS = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 30) * 86_400_000;
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

const isWebClient = (req: Request) => req.header("X-CRAL-Client") === "web";

function base(req: Request) {
  return { httpOnly: true, secure: req.secure, sameSite: "lax" as const };
}

export function clearSessionCookies(req: Request, res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(req), path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...base(req), path: REFRESH_PATH });
  res.clearCookie(REMEMBER_COOKIE, { ...base(req), path: REFRESH_PATH });
}

function setSessionCookies(req: Request, res: Response, body: { access_token: string; refresh_token?: string; expires_in?: number }, remember: boolean) {
  const accessMs = (body.expires_in ?? ACCESS_TOKEN_TTL_SECONDS) * 1000;
  res.cookie(ACCESS_COOKIE, body.access_token, { ...base(req), path: "/", maxAge: accessMs });
  if (body.refresh_token) {
    res.cookie(REFRESH_COOKIE, body.refresh_token, { ...base(req), path: REFRESH_PATH, ...(remember ? { maxAge: REFRESH_MAX_AGE_MS } : {}) });
    if (remember) res.cookie(REMEMBER_COOKIE, "1", { ...base(req), path: REFRESH_PATH, maxAge: REFRESH_MAX_AGE_MS });
    else res.clearCookie(REMEMBER_COOKIE, { ...base(req), path: REFRESH_PATH });
  }
}

export function webSession(allowedOrigins: () => string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = parseCookies(req.header("Cookie"));
    const bearer = req.header("Authorization");
    let cookieAuth = false;

    // The access cookie stands in for the Bearer header; an explicit
    // header (assist, tests, other clients) always wins.
    if (!bearer && cookies[ACCESS_COOKIE]) {
      req.headers.authorization = `Bearer ${cookies[ACCESS_COOKIE]}`;
      cookieAuth = true;
    }
    // Refresh and sign-out read the refresh cookie when the body has none.
    const refreshPath = req.path === "/auth/token/refresh" || req.path === "/auth/logout";
    if (refreshPath && cookies[REFRESH_COOKIE] && req.method === "POST") {
      req.body = req.body && typeof req.body === "object" ? req.body : {};
      if (req.path === "/auth/token/refresh" && !req.body.refresh_token) {
        req.body.refresh_token = cookies[REFRESH_COOKIE];
        cookieAuth = true;
      }
    }

    // CSRF: a cookie-authenticated write must come from one of our pages.
    if (cookieAuth && !SAFE.has(req.method)) {
      const origin = req.header("Origin");
      if (!origin || !allowedOrigins().includes(origin)) {
        next(new ApiError({ status: 403, type: "auth_error", code: "origin_not_allowed", message: "This request didn't come from a CRAL page." }));
        return;
      }
    }

    if (!isWebClient(req)) {
      next();
      return;
    }

    // "Remember me" on sign-in (the validators drop unknown fields, so it's
    // read here first); on a refresh, carried by the remember cookie.
    const remember = req.path === "/auth/token/refresh" ? cookies[REMEMBER_COOKIE] === "1" : req.body?.remember !== false;

    // A response that issues tokens sets the cookies instead, and the web
    // app never sees the tokens themselves.
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      if (body && typeof body === "object" && typeof (body as { access_token?: unknown }).access_token === "string" && res.statusCode < 300) {
        const b = body as { access_token: string; refresh_token?: string; expires_in?: number } & Record<string, unknown>;
        setSessionCookies(req, res, b, remember);
        const rest: Record<string, unknown> = { ...b };
        delete rest.access_token;
        delete rest.refresh_token;
        return json({ ...rest, signed_in: true });
      }
      // A refused refresh ends the web session on this browser, and so
      // does signing out, whatever its outcome.
      if ((req.path === "/auth/token/refresh" && res.statusCode >= 400) || req.path === "/auth/logout") clearSessionCookies(req, res);
      return json(body);
    };
    if (req.path === "/auth/logout") {
      const send = res.send.bind(res);
      res.send = (b?: unknown) => {
        if (!res.headersSent) clearSessionCookies(req, res);
        return send(b);
      };
    }
    next();
  };
}
