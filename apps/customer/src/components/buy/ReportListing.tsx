import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Flag } from "@phosphor-icons/react/dist/ssr/Flag";
import { color, font } from "@cral/ui";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { reportSaleListing, type ReportReason } from "../../lib/sales-api.js";
import { fieldInput, fieldLabel } from "../subsite/field-styles.js";

/**
 * "Report this listing" on the car page (Phase 6, the CS2 API,
 * `POST /sale-listings/:id/reports`). Signed out, it sends the buyer to
 * sign in and back here; signed in, it opens a short form in place. Ops
 * reads every report; the seller never learns who sent it.
 * Not from a canvas; built from tokens.ts.
 */

const REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "scam", label: "Looks like a scam" },
  { value: "not_this_car", label: "The photos aren't this car" },
  { value: "wrong_details", label: "The details are wrong" },
  { value: "already_sold", label: "It's already sold" },
  { value: "offensive", label: "Offensive" },
  { value: "other", label: "Something else" },
];

const linkBtn = {
  minHeight: 44,
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  gap: 7,
  background: "none",
  border: "none",
  font: `500 13.5px/1.3 ${font.sans}`,
  color: color.neutral[600],
  textDecoration: "underline",
  cursor: "pointer",
} as const;

export function ReportListing({ listingId }: { listingId: string }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [details, setDetails] = useState("");
  const send = useMutation({
    mutationFn: () => reportSaleListing(listingId, { reason: reason as ReportReason, details: details.trim() || null }),
  });

  if (!signedIn) {
    return (
      <Link to={`/sign-in?next=${encodeURIComponent(`/buy/${listingId}`)}`} style={linkBtn}>
        <Flag size={15} aria-hidden="true" />
        Sign in to report this listing
      </Link>
    );
  }

  if (send.isSuccess) {
    return (
      <p role="status" style={{ margin: 0, font: `400 13.5px/1.5 ${font.sans}`, color: color.neutral[600] }}>
        Thanks. CRAL will look at this listing. The seller isn't told who reported it.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={linkBtn}>
        <Flag size={15} aria-hidden="true" />
        Report this listing
      </button>
    );
  }

  const err = send.error;
  const message =
    err instanceof ApiClientError
      ? err.code === "already_reported" || err.code === "rate_limited" || err.code === "sale_listing_not_found"
        ? err.message
        : "We couldn't send that. Try again."
      : err
        ? "We couldn't send that. Check your connection and try again."
        : null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (reason) send.mutate();
      }}
      style={{ display: "grid", gap: 12, padding: 16, border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF" }}
    >
      <div style={{ font: `600 15px/1.3 ${font.sans}`, color: color.ink }}>Report this listing</div>
      <label>
        <span style={fieldLabel}>WHAT'S WRONG</span>
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)} style={fieldInput} required>
          <option value="">Pick one</option>
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span style={fieldLabel}>MORE DETAIL (OPTIONAL)</span>
        <textarea
          value={details}
          maxLength={1000}
          rows={3}
          onChange={(e) => setDetails(e.target.value)}
          style={{ ...fieldInput, height: "auto", padding: 12, lineHeight: 1.5, resize: "vertical" }}
        />
      </label>
      {message && (
        <p role="alert" style={{ margin: 0, font: `400 13.5px/1.5 ${font.sans}`, color: color.cruzRed }}>
          {message}
        </p>
      )}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button
          type="submit"
          disabled={!reason || send.isPending}
          style={{
            height: 44,
            padding: "0 18px",
            background: color.ink,
            color: "#FFFFFF",
            border: "none",
            borderRadius: 8,
            font: `600 14px/1 ${font.sans}`,
            cursor: reason ? "pointer" : "not-allowed",
            opacity: reason ? 1 : 0.5,
          }}
        >
          {send.isPending ? "Sending..." : "Send report"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="cral-text-btn" style={{ color: color.neutral[600] }}>
          Cancel
        </button>
      </div>
    </form>
  );
}
