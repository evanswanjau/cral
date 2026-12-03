import { useState } from "react";
import { P } from "../portal/styles.js";
import { O } from "../onboarding/styles.js";
import { Modal } from "../portal/Modal.js";
import { SLOT_LABELS, useAnswerViewing, useListingSale, useSaleViewings, useSellerAnswer, type SaleViewing } from "../../lib/sales-api.js";

/**
 * Viewing requests on one car for sale (Phase 6 CS3c,
 * docs/decisions/car-sales.md "Viewings"). Buyers ask for a day and a part
 * of the day; the seller confirms a time and place or declines with a
 * reason. Only once confirmed do both get each other's number, so a
 * waiting request shows the buyer's first name and no phone. A request
 * nobody answers closes by itself after 7 days.
 *
 * CS3d: once a viewing day has passed CRAL asks "Did you sell it to them?"
 * (either answer is one tap), and the sale CRAL has recorded shows at the
 * top. A buyer's "I bought it" records the sale too; answering "Still
 * available" against it puts the listing on hold until CRAL has called
 * you both.
 * Not from a canvas; built from tokens.ts and the portal's card idiom.
 */

const NAIROBI = "Africa/Nairobi";
const SLOT_HOUR = { morning: "10:00", afternoon: "14:00", evening: "17:00" } as const;

const dayLabel = (key: string): string =>
  new Date(`${key}T12:00:00+03:00`).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });
const when = (iso: string): string =>
  new Date(iso).toLocaleString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const dateOnly = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });

const text = { margin: 0, font: "400 13.5px/1.55 'Instrument Sans',sans-serif", color: "#333B4A" } as const;
const muted = { ...text, color: "#838C9B" } as const;

function pastLine(v: SaleViewing): string {
  switch (v.status) {
    case "declined":
      return `You declined${v.decline_reason ? `: ${v.decline_reason}` : "."}`;
    case "lapsed":
      return "Not answered within 7 days; it closed.";
    case "done": {
      const seen = v.scheduled_at ? `Viewed ${when(v.scheduled_at)}.` : "Viewing day passed.";
      const said = v.seller_answer === "sold" ? " You said you sold it to them." : v.seller_answer === "available" ? " You said it's still available." : "";
      return seen + said;
    }
    case "cancelled":
      if (v.cancelled_by === "buyer") return "The buyer cancelled.";
      if (v.cancelled_by === "seller") return "You cancelled.";
      return "Closed when the listing came down.";
    default:
      return "";
  }
}

type Dialog = null | { kind: "confirm" | "decline" | "cancel"; v: SaleViewing };

export function SaleViewings({
  listingId,
  viewingArea,
  canAnswer,
  sellable,
  flash,
}: {
  listingId: string;
  viewingArea: string;
  /** Only a live listing takes new confirmations. */
  canAnswer: boolean;
  /** Live, paused or withdrawn: a sale can still be recorded (CS3d). */
  sellable: boolean;
  flash: (message: string, dot?: string) => void;
}): JSX.Element | null {
  const { data } = useSaleViewings(listingId);
  const answer = useAnswerViewing(listingId);
  const { data: saleData } = useListingSale(listingId);
  const sellerAnswer = useSellerAnswer(listingId);
  const sale = saleData?.sale ?? null;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [at, setAt] = useState("");
  const [place, setPlace] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const rows = data?.data ?? [];
  if (!data) return null;
  const waiting = rows.filter((v) => v.status === "requested");
  const confirmed = rows.filter((v) => v.status === "confirmed");
  // CS3d: a passed viewing the seller hasn't answered yet.
  const toAnswer = rows.filter((v) => v.status === "done" && !v.seller_answer && (sellable || v.buyer_answer === "bought"));
  const past = rows.filter((v) => v.status !== "requested" && v.status !== "confirmed" && !toAnswer.includes(v));

  function say(v: SaleViewing, a: "sold" | "available"): void {
    sellerAnswer.mutate(
      { id: v.id, answer: a },
      {
        onSuccess: () =>
          flash(
            a === "sold" ? "Sale recorded. Congratulations." : v.buyer_answer === "bought" ? "Thanks. CRAL will call you both." : "Thanks. It stays for sale.",
            a === "sold" ? "#57D69E" : "#8C97A8",
          ),
        onError: (err) => flash(err instanceof Error ? err.message : "Something went wrong. Try again.", "#FF8A8A"),
      },
    );
  }

  function open(kind: "confirm" | "decline" | "cancel", v: SaleViewing): void {
    setError(null);
    setReason("");
    setPlace(viewingArea);
    setAt(`${v.preferred_day}T${SLOT_HOUR[v.preferred_slot]}`);
    setDialog({ kind, v });
  }

  function go(): void {
    if (!dialog) return;
    const { kind, v } = dialog;
    if (kind === "confirm" && (!at || place.trim().length < 2)) return setError("Pick a time and say where to meet.");
    if (kind === "decline" && reason.trim().length < 2) return setError("Tell the buyer why, in a few words.");
    const body =
      kind === "confirm"
        ? { id: v.id, action: "confirm" as const, scheduled_at: new Date(`${at}:00+03:00`).toISOString(), place: place.trim() }
        : kind === "decline"
          ? { id: v.id, action: "decline" as const, reason: reason.trim() }
          : { id: v.id, action: "cancel" as const, reason: reason.trim() || null };
    answer.mutate(body, {
      onSuccess: () => {
        setDialog(null);
        flash(
          kind === "confirm" ? "Viewing confirmed. The buyer has your number now." : kind === "decline" ? "Request declined." : "Viewing cancelled. The buyer is told.",
          kind === "confirm" ? "#57D69E" : "#8C97A8",
        );
      },
      onError: (err) => setError(err instanceof Error ? err.message : "Something went wrong. Try again."),
    });
  }

  return (
    <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
      <div style={P.cardHead}>
        <span style={P.cardTitle}>Viewing requests</span>
        {waiting.length > 0 && (
          <span style={{ ...P.cardHeadTag, color: "#8A5200" }}>{waiting.length} WAITING FOR YOU</span>
        )}
      </div>

      {sale && (
        <div style={{ padding: "14px 18px", borderBottom: "1px solid #F1F3F6", background: sale.status === "disputed" ? "#FFF3DB" : "#DDF3E9" }}>
          <p style={{ ...text, color: "#0B0F1A", fontWeight: 600 }}>
            {sale.status === "disputed"
              ? "On hold: you and the buyer answered differently"
              : `Sold${sale.buyer_name ? ` to ${sale.buyer_name}` : " to someone outside CRAL"}`}
          </p>
          <p style={muted}>
            {sale.status === "disputed"
              ? "Buyers can't see the listing for now. CRAL's team will call you both and decide."
              : `Recorded ${dateOnly(sale.created_at)}${sale.source === "buyer_answered" ? ", from the buyer's answer" : ""}.`}
          </p>
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: 18 }}>
          <p style={muted}>
            No requests yet. When a buyer asks to see the car, you pick a time and place here. Your number is shared only
            once you confirm.
          </p>
        </div>
      ) : (
        <div style={{ display: "grid" }}>
          {[...waiting, ...confirmed].map((v) => (
            <div key={v.id} style={{ padding: "14px 18px", borderTop: "1px solid #F1F3F6", display: "grid", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                <span style={{ font: "600 14px/1.3 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>{v.buyer.name}</span>
                <span style={{ font: "500 11px/1 'IBM Plex Mono',monospace", letterSpacing: ".06em", color: v.status === "confirmed" ? "#076945" : "#8A5200" }}>
                  {v.status === "confirmed" ? "CONFIRMED" : "WAITING"}
                </span>
              </div>
              {v.status === "confirmed" && v.scheduled_at ? (
                <>
                  <p style={{ ...text, color: "#0B0F1A", fontWeight: 600 }}>
                    {when(v.scheduled_at)} · {v.place}
                  </p>
                  {v.buyer.phone && (
                    <a href={`tel:${v.buyer.phone}`} style={{ ...text, color: "#0F23A8", fontWeight: 600 }}>
                      {v.buyer.phone}
                    </a>
                  )}
                </>
              ) : (
                <p style={text}>
                  Asks for {dayLabel(v.preferred_day)}, {SLOT_LABELS[v.preferred_slot]}.
                  {v.lapses_at && <span style={{ color: "#838C9B" }}> Closes {dateOnly(v.lapses_at)} if not answered.</span>}
                </p>
              )}
              {v.message && <p style={{ ...text, fontStyle: "italic" }}>"{v.message}"</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {v.status === "requested" ? (
                  <>
                    {canAnswer && (
                      <button type="button" style={{ ...P.actionBtn, background: "#0B0F1A", color: "#FFFFFF", border: "none" }} onClick={() => open("confirm", v)}>
                        Confirm a time
                      </button>
                    )}
                    <button type="button" style={P.actionBtn} onClick={() => open("decline", v)}>
                      Decline
                    </button>
                  </>
                ) : (
                  <button type="button" style={P.actionBtn} onClick={() => open("cancel", v)}>
                    Cancel viewing
                  </button>
                )}
              </div>
            </div>
          ))}
          {toAnswer.map((v) => (
            <div key={v.id} style={{ padding: "14px 18px", borderTop: "1px solid #F1F3F6", display: "grid", gap: 8 }}>
              <span style={{ font: "600 14px/1.3 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>Did you sell it to {v.buyer.name}?</span>
              <p style={text}>
                {v.scheduled_at ? `You met ${when(v.scheduled_at)}.` : "The viewing day has passed."}
                {v.buyer_answer === "bought" && " They say they bought it."}
                {v.buyer_answer === "deciding" && " They're still deciding."}
                {v.buyer_answer === "not_bought" && " They say they didn't buy it."}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" disabled={sellerAnswer.isPending} style={{ ...P.actionBtn, background: "#0B0F1A", color: "#FFFFFF", border: "none" }} onClick={() => say(v, "sold")}>
                  Yes, sold to them
                </button>
                <button type="button" disabled={sellerAnswer.isPending} style={P.actionBtn} onClick={() => say(v, "available")}>
                  Still available
                </button>
              </div>
            </div>
          ))}
          {past.length > 0 && (
            <details style={{ borderTop: "1px solid #F1F3F6" }}>
              <summary style={{ padding: "12px 18px", minHeight: 44, boxSizing: "border-box", cursor: "pointer", font: "500 13px/1.3 'Instrument Sans',sans-serif", color: "#5A6373" }}>
                Earlier requests ({past.length})
              </summary>
              {past.map((v) => (
                <div key={v.id} style={{ padding: "10px 18px", borderTop: "1px solid #F1F3F6" }}>
                  <p style={text}>
                    <strong style={{ fontWeight: 600, color: "#0B0F1A" }}>{v.buyer.name}</strong> · {pastLine(v)}
                  </p>
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      <div style={P.cardFoot}>Never take a deposit or payment to hold the car for a viewing.</div>

      {dialog?.kind === "confirm" && (
        <Modal
          title={`Confirm a viewing with ${dialog.v.buyer.name}`}
          sub={`They asked for ${dayLabel(dialog.v.preferred_day)}, ${SLOT_LABELS[dialog.v.preferred_slot]}. Once you confirm, you each get the other's phone number.`}
          onClose={() => setDialog(null)}
          onConfirm={go}
          ctaLabel={answer.isPending ? "Confirming…" : "Confirm viewing"}
          ctaDisabled={answer.isPending}
        >
          <label style={{ display: "block", marginBottom: 14 }}>
            <span style={O.label}>Date and time (Nairobi)</span>
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} style={O.input} />
          </label>
          <label style={{ display: "block" }}>
            <span style={O.label}>Where to meet</span>
            <input value={place} maxLength={160} onChange={(e) => setPlace(e.target.value)} placeholder="For example: Yaya Centre car park" style={O.input} />
          </label>
          {error && <div style={O.fieldError}>{error}</div>}
        </Modal>
      )}

      {dialog && dialog.kind !== "confirm" && (
        <Modal
          title={dialog.kind === "decline" ? `Decline ${dialog.v.buyer.name}'s request?` : `Cancel the viewing with ${dialog.v.buyer.name}?`}
          sub={dialog.kind === "decline" ? "The buyer reads your reason and can ask again." : "The buyer is told, and the phone numbers stop showing."}
          onClose={() => setDialog(null)}
          onConfirm={go}
          ctaLabel={answer.isPending ? "Saving…" : dialog.kind === "decline" ? "Decline" : "Cancel viewing"}
          ctaBg="#D81E32"
          ctaDisabled={answer.isPending}
        >
          <label style={{ display: "block" }}>
            <span style={O.label}>{dialog.kind === "decline" ? "Reason" : "Reason (optional)"}</span>
            <input
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
              placeholder={dialog.kind === "decline" ? "For example: that day doesn't work, try the weekend" : ""}
              style={O.input}
            />
          </label>
          {error && <div style={O.fieldError}>{error}</div>}
        </Modal>
      )}
    </div>
  );
}
