import { db } from "../../db/client.js";
import type { CoopResponse } from "../../adapters/coopbank/client.js";
import { interpretStkStatus, queryStkStatus } from "../../adapters/coopbank/transaction-status.js";
import type { DisbursementAdapter } from "../../adapters/disbursement/types.js";
import { disbursementAdapter, settleDisbursement, type DisbursementRow } from "../../lib/disbursements.js";
import { applySettlement, type PaymentRequestRow, type RequestContext } from "./service.js";

/**
 * Co-op's callback is a nudge, never evidence.
 *
 * Co-op calls `POST /payments/coopbank/callback` without the Basic
 * credentials we set for it - the live KES 1 test on 2026-11-09 was
 * answered 401 - so nothing about the caller can be trusted. Instead of
 * reading the body, we take only its `MessageReference`, and if it names a
 * request of ours that is still open, we ask Co-op ourselves (STK Status
 * Enquiry for money in, Transaction Status for money out) over our own
 * authenticated token. That answer goes through the usual settle rules.
 *
 * So a forged callback can at most make us ask Co-op a question about a
 * reference we already hold; it can never mark a booking paid or a payout
 * sent. A callback that arrives before Co-op's own status has caught up
 * settles nothing, and the 5-minute status sweep finishes the job.
 */

export type CallbackOutcome = "settled" | "undecided" | "unknown_reference" | "lookup_failed";

export interface CallbackDeps {
  queryStk: (messageReference: string) => Promise<CoopResponse>;
  disbursements: DisbursementAdapter;
}

const defaultDeps: CallbackDeps = { queryStk: queryStkStatus, disbursements: disbursementAdapter };

function referenceOf(body: unknown): string | null {
  const ref = (body as { MessageReference?: unknown } | null)?.MessageReference;
  // Ours are ULIDs (26 chars); Co-op allows up to 27.
  return typeof ref === "string" && ref.length > 0 && ref.length <= 64 ? ref : null;
}

export async function handleCoopCallback(
  body: unknown,
  ctx: RequestContext,
  deps: CallbackDeps = defaultDeps,
): Promise<CallbackOutcome> {
  const reference = referenceOf(body);
  if (!reference) return "unknown_reference";

  const payment = await db<PaymentRequestRow>("payment_requests")
    .where({ provider: "coopbank", provider_request_id: reference, status: "pending" })
    .first();
  if (payment) {
    try {
      const res = await deps.queryStk(reference);
      const parsed = interpretStkStatus(reference, res);
      if (!parsed) return "undecided";
      await applySettlement(parsed, res.body, ctx, "callback");
      return "settled";
    } catch (err) {
      console.warn(`[payments] coopbank callback lookup failed for ${reference}: ${(err as Error).message}`);
      return "lookup_failed";
    }
  }

  const transfer = (await db<DisbursementRow>("disbursements")
    .where({ provider: "coopbank", message_reference: reference })
    .whereIn("status", ["pending", "processing"])
    .first()) as DisbursementRow | undefined;
  if (transfer) {
    try {
      const answer = await deps.disbursements.queryStatus(reference);
      if (!answer) return "undecided";
      return (await settleDisbursement(answer, answer, "callback")) ? "settled" : "undecided";
    } catch (err) {
      console.warn(`[disbursement] coopbank callback lookup failed for ${reference}: ${(err as Error).message}`);
      return "lookup_failed";
    }
  }

  return "unknown_reference";
}
