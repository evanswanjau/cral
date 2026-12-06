# Co-op callback verification merge - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Land `feature/coop-callback-verify` (eea8de5) on develop so Co-op STK payments settle in production.

**Architecture:** The callback becomes a trigger: `handleCoopCallback(body, ctx, deps)` reads `MessageReference`, asks Co-op for the status of an open request of ours, settles via `applySettlement` / `settleDisbursement`. `interpretStkStatus` learns the narration receipt and checks the answer's reference.

**Tech Stack:** Express, Knex, Vitest + Supertest.

**Spec:** `docs/superpowers/specs/2026-12-06-coop-callback-verify-design.md`

## Global Constraints

- The callback body is never evidence; only Co-op's status answer settles.
- Always 200 from the callback.
- Money in integer cents; audit in the same transaction (inside `applySettlement`, unchanged).
- CLAUDE.md keeps develop's slim version; Co-op notes go in `docs/decisions/payments.md`.
- No production deploy.

## Review Focus

- A sale-fee invoice paid through Co-op settles via the callback (invoice marked paid) - Task 2 test.
- A callback for a payment already settled does nothing (no second query, no double settle) - covered by the `status: "pending"` filter; existing branch test.
- An answer for a different `MessageReference` settles nothing - branch's `interpretStkStatus` test.
- Amount mismatch in the status answer does not settle - `applySettlement` amount check, existing tests.
- A Co-op lookup that throws leaves the payment pending and still answers 200 - branch test.

---

### Task 1: Merge and move docs

**Files:** Modify `CLAUDE.md` (take develop's), `docs/decisions/payments.md` (callback, STK Status, live-push notes).

- [ ] Merge `feature/coop-callback-verify` into develop; resolve `CLAUDE.md` to develop's side.
- [ ] Rewrite payments.md bullets: "Callbacks are HTTP Basic" (Co-op part), "Lost Co-op callbacks are recovered by ..." and the `/payments/coopbank/callback` bullet to match the branch's CLAUDE.md text.
- [ ] `npx tsc --noEmit -p apps/api` clean; run `src/modules/payments` and `src/adapters/coopbank` tests: PASS.

### Task 2: Invoice via callback test

**Files:** Test `apps/api/src/modules/payments/__tests__/coopbank-callback.test.ts`

- [ ] Add `it("settles a sale-fee invoice paid by Co-op STK from the status answer")`: a pending `coopbank` payment request with `purpose: "invoice"` and an open `sale_fee` invoice; `handleCoopCallback({MessageReference: ref}, ctx, {queryStk: fake FULL SUCCESS with narration receipt and matching Amount, ...})` returns `"settled"`; invoice row `status` is `"paid"`; payment `status` `"succeeded"`.
- [ ] Run it: PASS. Commit merge + test + docs.

### Task 3: Gate and push

- [ ] `npm run gate`: passed. Push develop with SSH keepalive.
