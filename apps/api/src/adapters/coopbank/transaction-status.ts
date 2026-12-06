import type { ParsedCallback } from "../payment/types.js";
import { COOP_PATHS, coopPost, coopUserId, type CoopResponse } from "./client.js";

/**
 * Co-op's Transaction Status Enquiry 3.0.0
 * (`POST /Enquiry/TransactionStatus_V3/3.0.0/`, body
 * `{ MessageReference, UserId }`) - what happened to a funds transfer we
 * sent earlier, asked by the same `MessageReference`.
 *
 * Documented answers (public swagger for 2.0.0; Co-op's collection gives
 * the 3.0.0 request and no response, so the 2.0.0 envelope is assumed):
 * - `200` `MessageCode "0"` "FULL SUCCESS", with `Source` and
 *   `Destinations[]` legs, each carrying `ResponseCode`/`TransactionID`.
 * - `207` `MessageCode "1"` "PARTIAL SUCCESS" - some legs failed.
 * - `404` - no request with that reference.
 * - `400`/`401` - our request or token was wrong.
 *
 * STK pushes have their own enquiry, `queryStkStatus`. Neither response is
 * documented for the versions CRAL uses, so the readers below decide only
 * on answers that are unambiguous and treat everything else as "not known
 * yet". Guessing "failed" would leave a renter who paid looking unpaid;
 * guessing "success" would mark a booking paid for money nobody sent.
 */
export async function queryTransactionStatus(messageReference: string): Promise<CoopResponse> {
  return coopPost(COOP_PATHS.transactionStatus, { MessageReference: messageReference, UserId: coopUserId() });
}

/**
 * STK Status Enquiry 1.0.0 (`POST /Enquiry/STK/1.0.0/`, body
 * `{ MessageReference, UserId }`) - the result of an STK push we sent
 * with that `MessageReference`. Read with `interpretStkStatus`.
 */
export async function queryStkStatus(messageReference: string): Promise<CoopResponse> {
  return coopPost(COOP_PATHS.stkStatus, { MessageReference: messageReference, UserId: coopUserId() });
}

type Leg = { ResponseCode?: unknown; ResponseDescription?: unknown; TransactionID?: unknown; Amount?: unknown };

function legs(body: Record<string, unknown>): Leg[] {
  return Array.isArray(body.Destinations) ? (body.Destinations as Leg[]) : [];
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** `TransactionMetadata.Items[]` as a name -> value map. */
function metadata(body: Record<string, unknown>): Record<string, string> {
  const meta = body.TransactionMetadata as { Items?: unknown } | undefined;
  const items = Array.isArray(meta?.Items) ? (meta!.Items as { Name?: unknown; Value?: unknown }[]) : [];
  const out: Record<string, string> = {};
  for (const item of items) {
    const name = str(item?.Name);
    const value = str(item?.Value);
    if (name && value) out[name] = value;
  }
  return out;
}

/** An M-Pesa receipt: ten capital letters and digits, e.g. `UK94J2GG2D`. */
const MPESA_RECEIPT = /^[A-Z0-9]{10}$/;

/**
 * The receipt in the STK Status Enquiry's narration. Co-op appends it as
 * `<our narration>~<receipt>~<date>` - "CRAL test KES 1~UK94J2GG2D~2026-11-09"
 * on the live KES 1 test of 2026-11-09 - and returns it nowhere else.
 */
function receiptFromNarration(narration: string | undefined): string | null {
  if (!narration) return null;
  const parts = narration.split("~");
  if (parts.length < 3) return null;
  const candidate = parts[parts.length - 2]!.trim();
  return MPESA_RECEIPT.test(candidate) ? candidate : null;
}

/**
 * Reads a status answer for an STK push as the settle rules'
 * `ParsedCallback`, or null when it doesn't settle anything yet.
 *
 * The real STK Status Enquiry answer (production, 2026-11-09) is
 * `{ MessageReference, MessageCode "0", MessageDescription "FULL SUCCESS",
 * TransactionMetadata: { Items: [Amount "1.0", PhoneNumber, Narration] } }`
 * with the receipt only inside `Narration`; an unknown reference is
 * `MessageCode "-13"`. The funds-transfer shape (legs with
 * `TransactionID`) is still read too.
 *
 * - Success: HTTP 200, the answer is about this reference, `MessageCode
 *   "0"` and an M-Pesa receipt somewhere (a leg's or a top-level
 *   `TransactionID`, or the narration). No receipt, no success.
 * - Failure: HTTP 200 and a leg whose `ResponseCode` is present and not
 *   `"0"` - Co-op saying in so many words that it didn't go through.
 * - Everything else (404, 207, `-13`, unknown codes, missing fields):
 *   null. What a cancelled or failed push looks like is not yet seen, so
 *   it stays pending until it expires rather than being guessed at.
 *
 * `amountShillings` comes from the metadata's `Amount`, a leg,
 * `Source.Amount` or a top-level `TransactionAmount`/`Amount`, so
 * `applySettlement`'s amount check still applies.
 */
export function interpretStkStatus(reference: string, res: CoopResponse): ParsedCallback | null {
  if (res.status !== 200) return null;
  const body = res.body;
  const answeredFor = str(body.MessageReference);
  if (answeredFor && answeredFor !== reference) return null;
  const code = str(body.MessageCode);
  const description = str(body.MessageDescription);
  const destinations = legs(body);
  const source = (body.Source && typeof body.Source === "object" ? body.Source : {}) as Leg;

  const failedLeg = [source, ...destinations].find((l) => {
    const rc = str(l.ResponseCode);
    return rc !== null && rc !== "0";
  });
  if (failedLeg) {
    return {
      reference,
      succeeded: false,
      receipt: null,
      failureReason: str(failedLeg.ResponseDescription) ?? description ?? "Co-op reported the transaction failed.",
      amountShillings: null,
    };
  }

  if (code !== "0") return null;
  const meta = metadata(body);
  const receipt =
    destinations.map((d) => str(d.TransactionID)).find(Boolean) ??
    str(body.TransactionID) ??
    receiptFromNarration(meta.Narration);
  if (!receipt) return null;

  const amountRaw = meta.Amount ?? destinations[0]?.Amount ?? source.Amount ?? body.TransactionAmount ?? body.Amount;
  const amount = Number(amountRaw);
  return {
    reference,
    succeeded: true,
    receipt,
    failureReason: null,
    amountShillings: Number.isFinite(amount) && amount > 0 ? amount : null,
  };
}
