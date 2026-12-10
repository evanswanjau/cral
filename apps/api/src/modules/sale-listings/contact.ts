import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { assertNotSample } from "../../lib/sample-listings.js";
import type { RequestContext } from "../merchant/service.js";
import { basePublicSaleQuery, sellerDisplay } from "./public.js";

/**
 * The seller's name and phone, for a buyer (owner's call, 2026-12-10:
 * CRAL approves the seller and the car and doesn't come between the two;
 * openapi/customer-sales.yaml, docs/decisions/car-sales.md "Contacting the
 * seller").
 *
 * This is the only public-side place a seller's phone leaves the API: the
 * caller must be signed in with a verified phone, and the listing must be
 * public. Every reveal is audited, and the route rate-limits them so the
 * numbers can't be collected in bulk. A seller's number is sent only once
 * they have verified it; otherwise `phone` is null.
 */
export async function showSellerContact(userId: string, listingId: string, ctx: RequestContext): Promise<{ seller_name: string; phone: string | null }> {
  const buyer = await db("users").where({ id: userId }).first("phone", "phone_verified");
  if (!buyer?.phone || !buyer.phone_verified) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: buyer?.phone ? "phone_verification_required" : "phone_required",
      message: buyer?.phone ? "Confirm your phone number to see the seller's." : "Add your phone number to see the seller's.",
      field: "phone",
    });
  }

  const listing = (await basePublicSaleQuery()
    .join("users as su", "su.id", "m.user_id")
    .where("l.id", listingId)
    .first(
      "l.id",
      "l.merchant_id",
      "m.user_id as m_user_id",
      "m.owner_type as m_owner_type",
      "m.first_name as m_first_name",
      "m.company_name as m_company_name",
      "m.trading_name as m_trading_name",
      "su.phone as seller_phone",
      "su.phone_verified as seller_phone_verified",
    )) as
    | {
        id: string;
        merchant_id: string;
        m_user_id: string;
        m_owner_type: string;
        m_first_name: string | null;
        m_company_name: string | null;
        m_trading_name: string | null;
        seller_phone: string | null;
        seller_phone_verified: boolean;
      }
    | undefined;
  if (!listing) {
    throw new ApiError({ status: 404, type: "not_found", code: "sale_listing_not_found", message: "That car isn't for sale any more." });
  }
  await assertNotSample([listing.merchant_id]);
  if (listing.m_user_id === userId) {
    throw new ApiError({ status: 409, type: "conflict", code: "own_listing", message: "This is your own listing." });
  }

  const phone = listing.seller_phone_verified ? listing.seller_phone : null;
  await writeAuditEntry(db, {
    actorId: userId,
    actorType: "user",
    action: "sale_listing.contact_shown",
    entityType: "sale_listing",
    entityId: listing.id,
    after: { phone_shown: phone !== null },
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  return { seller_name: sellerDisplay(listing).name, phone };
}
