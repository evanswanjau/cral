import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Phone } from "@phosphor-icons/react/dist/ssr/Phone";
import { MapPin } from "@phosphor-icons/react/dist/ssr/MapPin";
import { color, font, StatusBadge, type StatusTone } from "@cral/ui";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ApiClientError } from "../../lib/api.js";
import {
  SLOT_LABELS,
  answerMySaleViewing,
  cancelMySaleViewing,
  listMySaleViewings,
  type BuyerAnswer,
  type MySaleViewing,
  type ViewingStatus,
} from "../../lib/sales-api.js";
import { Skeleton } from "../../components/site/Skeleton.js";
import { ListError } from "../../components/hire/ListStates.js";

/**
 * `/viewings`: the buyer's requests to view cars for sale (Phase 6 CS3c,
 * docs/decisions/car-sales.md "Viewings"). Signed in only, from the
 * account menu, the request confirmation and every viewing email.
 *
 * The seller's number shows only while a viewing is confirmed, as the API
 * sends it; a request still waiting shows the day it lapses. The buyer can
 * cancel a request or a confirmed viewing. Nothing here is paid or held.
 *
 * CS3d: once the viewing day has passed the card asks "Did you buy it?"
 * (bought / still deciding / no). The answer records the sale, or, when
 * it disagrees with the seller's, CRAL's team calls you both.
 * Not from a canvas; built from tokens.ts.
 */

const NAIROBI = "Africa/Nairobi";

const STATUS: Record<ViewingStatus, { tone: StatusTone; label: string }> = {
  requested: { tone: "pending", label: "Waiting for the seller" },
  confirmed: { tone: "verified", label: "Confirmed" },
  declined: { tone: "rejected", label: "Declined" },
  cancelled: { tone: "rejected", label: "Cancelled" },
  lapsed: { tone: "review", label: "No answer" },
  done: { tone: "review", label: "Viewing day passed" },
};

const dayLabel = (key: string): string =>
  new Date(`${key}T12:00:00+03:00`).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });
const when = (iso: string): string =>
  new Date(iso).toLocaleString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const card = { background: "#FFFFFF", border: `1px solid ${color.neutral[200]}`, borderRadius: 12, padding: 18 } as const;
const line = { margin: 0, font: `400 14px/1.55 ${font.sans}`, color: color.neutral[700] } as const;

function closedLine(v: MySaleViewing): string | null {
  if (v.status === "declined") return v.decline_reason ? `${v.seller.name} said: ${v.decline_reason}` : `${v.seller.name} can't show the car then.`;
  if (v.status === "lapsed") return "The seller didn't answer within 7 days. You can ask again.";
  if (v.status === "cancelled") {
    if (v.cancelled_by === "buyer") return "You cancelled this.";
    if (v.cancelled_by === "seller") return `${v.seller.name} cancelled${v.cancel_reason ? `: ${v.cancel_reason}` : "."}`;
    if (v.cancel_reason === "listing_sold") return "The car was sold.";
    return "The listing is no longer up.";
  }
  if (v.status === "done") {
    if (v.buyer_answer === "bought") return v.seller_answer === "available" ? "You said you bought it; the seller says it's still for sale. CRAL will call you." : "You bought it. Remember the logbook transfer on the NTSA portal.";
    if (v.buyer_answer === "not_bought") return "You said you didn't buy it.";
    if (v.seller_answer === "sold") return "The seller says they sold it to you.";
    return "The viewing day has passed.";
  }
  return null;
}

/** A passed viewing still waiting for "Did you buy it?" (CS3d). */
const needsAnswer = (v: MySaleViewing): boolean =>
  v.status === "done" && (v.buyer_answer === null || v.buyer_answer === "deciding" || (v.seller_answer === "sold" && v.buyer_answer !== "not_bought" && v.buyer_answer !== "bought"));

function ViewingCard({ v }: { v: MySaleViewing }): JSX.Element {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelMySaleViewing(v.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-sale-viewings"] }),
  });
  const s = STATUS[v.status];
  const open = v.status === "requested" || v.status === "confirmed";
  const closed = closedLine(v);
  const answer = useMutation({
    mutationFn: (a: BuyerAnswer) => answerMySaleViewing(v.id, a),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-sale-viewings"] }),
  });
  const ask = needsAnswer(v);

  return (
    <li style={{ ...card, listStyle: "none", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <Link to={`/buy/${v.listing.id}`} style={{ font: `600 16px/1.3 ${font.sans}`, color: color.ink }}>
            {v.listing.title}
          </Link>
          <div style={{ font: `400 13px/1.4 ${font.sans}`, color: color.neutral[600], marginTop: 2 }}>
            {v.listing.county} · {v.seller.name}
          </div>
        </div>
        <StatusBadge tone={s.tone} label={s.label} />
      </div>

      {v.status === "confirmed" && v.scheduled_at ? (
        <div style={{ display: "grid", gap: 6 }}>
          <p style={{ ...line, color: color.ink, fontWeight: 600 }}>{when(v.scheduled_at)}</p>
          {v.place && (
            <p style={{ ...line, display: "flex", gap: 8 }}>
              <MapPin size={18} aria-hidden="true" style={{ flex: "none", marginTop: 2 }} />
              {v.place}
            </p>
          )}
          {v.seller.phone && (
            <a href={`tel:${v.seller.phone}`} style={{ ...line, display: "inline-flex", gap: 8, alignItems: "center", minHeight: 44, color: color.cruzBlue, fontWeight: 600 }}>
              <Phone size={18} aria-hidden="true" />
              Call {v.seller.name}: {v.seller.phone}
            </a>
          )}
        </div>
      ) : (
        <p style={line}>
          You asked for {dayLabel(v.preferred_day)}, {SLOT_LABELS[v.preferred_slot].toLowerCase()}.
          {v.status === "requested" && v.lapses_at && ` If the seller hasn't answered by ${new Date(v.lapses_at).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" })}, the request closes.`}
        </p>
      )}
      {closed && <p style={{ ...line, color: color.neutral[600] }}>{closed}</p>}

      {ask && (
        <div style={{ display: "grid", gap: 8, padding: 14, borderRadius: 8, background: color.neutral[50] }}>
          <p style={{ ...line, color: color.ink, fontWeight: 600 }}>
            {v.seller_answer === "sold" ? "Did you buy it from them?" : "Did you buy it?"}
            {v.buyer_answer === "deciding" && <span style={{ fontWeight: 400, color: color.neutral[600] }}> You said you're still deciding.</span>}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(
              [
                ["bought", "Yes, I bought it"],
                ...(v.seller_answer === "sold" ? [] : [["deciding", "Still deciding"]]),
                ["not_bought", "No"],
              ] as Array<[BuyerAnswer, string]>
            ).map(([a, label]) => (
              <button
                key={a}
                type="button"
                disabled={answer.isPending}
                onClick={() => answer.mutate(a)}
                style={{
                  minHeight: 44,
                  padding: "0 16px",
                  borderRadius: 8,
                  border: a === "bought" ? "none" : `1px solid ${color.neutral[300]}`,
                  background: a === "bought" ? color.ink : "#FFFFFF",
                  color: a === "bought" ? "#FFFFFF" : color.ink,
                  font: `600 14px/1 ${font.sans}`,
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {answer.error && (
            <p role="alert" style={{ ...line, color: "#8A1020" }}>
              {answer.error instanceof ApiClientError ? answer.error.message : "Couldn't save that. Try again."}
            </p>
          )}
        </div>
      )}

      {open &&
        (asking ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ font: `500 13.5px/1.4 ${font.sans}`, color: color.ink }}>
              {v.status === "confirmed" ? "Cancel this viewing? The seller is told." : "Cancel this request?"}
            </span>
            <button
              type="button"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
              style={{ minHeight: 44, padding: "0 16px", borderRadius: 8, border: "none", background: color.cruzRed, color: "#FFFFFF", font: `600 14px/1 ${font.sans}`, cursor: "pointer" }}
            >
              {cancel.isPending ? "Cancelling..." : "Yes, cancel"}
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              style={{ minHeight: 44, padding: "0 12px", background: "none", border: "none", font: `500 14px/1 ${font.sans}`, color: color.neutral[600], cursor: "pointer" }}
            >
              Keep it
            </button>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setAsking(true)}
              style={{ minHeight: 44, padding: 0, background: "none", border: "none", font: `500 13.5px/1 ${font.sans}`, color: color.neutral[600], textDecoration: "underline", cursor: "pointer" }}
            >
              {v.status === "confirmed" ? "Cancel viewing" : "Cancel request"}
            </button>
          </div>
        ))}
      {cancel.error && (
        <p role="alert" style={{ ...line, color: "#8A1020" }}>
          {cancel.error instanceof ApiClientError ? cancel.error.message : "Couldn't cancel that. Try again."}
        </p>
      )}
    </li>
  );
}

export function MyViewings(): JSX.Element {
  usePageTitle("My viewings");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["my-sale-viewings"], queryFn: () => listMySaleViewings() });
  const rows = data?.data ?? [];
  const isOpen = (v: MySaleViewing) => v.status === "requested" || v.status === "confirmed" || needsAnswer(v);
  const open = rows.filter(isOpen);
  const past = rows.filter((v) => !isOpen(v));

  return (
    <div style={{ padding: "clamp(16px,2.4vw,26px) clamp(14px,3vw,32px) clamp(40px,6vw,72px)" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", display: "grid", gap: 18 }}>
        <div>
          <h1 style={{ margin: "0 0 6px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, fontVariationSettings: "'wdth' 108", letterSpacing: "-.02em", color: color.ink }}>
            My viewings
          </h1>
          <p style={line}>Cars you've asked to see. A seller's number shows here once they confirm a time.</p>
        </div>

        {isLoading ? (
          <Skeleton height={140} radius={12} />
        ) : isError ? (
          <ListError onRetry={() => void refetch()} />
        ) : rows.length === 0 ? (
          <div style={{ ...card, display: "grid", gap: 10 }}>
            <p style={line}>You haven't asked to view a car yet.</p>
            <Link to="/buy" style={{ font: `600 14px/1.3 ${font.sans}`, color: color.cruzBlue }}>
              Browse cars for sale
            </Link>
          </div>
        ) : (
          <>
            {open.length > 0 && (
              <ul style={{ margin: 0, padding: 0, display: "grid", gap: 12 }}>
                {open.map((v) => (
                  <ViewingCard key={v.id} v={v} />
                ))}
              </ul>
            )}
            {past.length > 0 && (
              <section style={{ display: "grid", gap: 12 }}>
                <h2 style={{ margin: "8px 0 0", font: `600 15px/1.3 ${font.sans}`, color: color.neutral[600] }}>Earlier</h2>
                <ul style={{ margin: 0, padding: 0, display: "grid", gap: 12 }}>
                  {past.map((v) => (
                    <ViewingCard key={v.id} v={v} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
