import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, StatusBadge, type StatusTone } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import {
  SLOT_LABELS,
  answerMySaleViewing,
  cancelMySaleViewing,
  type BuyerAnswer,
  type MySaleViewing,
  type ViewingStatus,
} from "../../lib/sales-api.js";
import "./account.css";

/**
 * One request to view a car for sale on `/viewings` (CS3c, CS3d), on v2
 * in Phase 7 C6. Not from a canvas file. The seller's number shows only
 * while a viewing is confirmed, as the API sends it; a waiting request
 * shows the day it lapses. Once the viewing day has passed it asks "Did
 * you buy it?". Nothing here is paid or held.
 */

const NAIROBI = "Africa/Nairobi";

export const VIEWING_STATUS: Record<ViewingStatus, { tone: StatusTone; label: string }> = {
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

/** How a closed or passed viewing ended, in a line. */
export function closedLine(v: MySaleViewing): string | null {
  if (v.status === "declined") return v.decline_reason ? `${v.seller.name} said: ${v.decline_reason}` : `${v.seller.name} can't show the car then.`;
  if (v.status === "lapsed") return "The seller didn't answer in 7 days. You can ask again.";
  if (v.status === "cancelled") {
    if (v.cancelled_by === "buyer") return "You cancelled this.";
    if (v.cancelled_by === "seller") return `${v.seller.name} cancelled${v.cancel_reason ? `: ${v.cancel_reason}` : "."}`;
    if (v.cancel_reason === "listing_sold") return "The car was sold.";
    return "The listing is no longer up.";
  }
  if (v.status === "done") {
    if (v.buyer_answer === "bought")
      return v.seller_answer === "available"
        ? "You said you bought it; the seller says it's still for sale. CRAL will call you."
        : "You bought it. Remember the logbook transfer on the NTSA portal.";
    if (v.buyer_answer === "not_bought") return "You said you didn't buy it.";
    if (v.seller_answer === "sold") return "The seller says they sold it to you.";
    return "The viewing day has passed.";
  }
  return null;
}

/** A passed viewing still waiting for "Did you buy it?" (CS3d). */
export const needsAnswer = (v: MySaleViewing): boolean =>
  v.status === "done" &&
  (v.buyer_answer === null ||
    v.buyer_answer === "deciding" ||
    (v.seller_answer === "sold" && v.buyer_answer !== "not_bought" && v.buyer_answer !== "bought"));

/** The card's facts, props only (tested as markup); the answer and cancel controls come in as `children`. */
export function ViewingCardView({
  v,
  headingLevel = "h2",
  children,
}: {
  v: MySaleViewing;
  headingLevel?: "h2" | "h3";
  children?: ReactNode;
}): JSX.Element {
  const Title = headingLevel;
  const s = VIEWING_STATUS[v.status];
  const closed = closedLine(v);
  return (
    <li className="cral-row">
      <div className="cral-row__top">
        <div className="cral-row__main">
          <Title className="cral-row__title">
            <Link to={`/buy/${v.listing.id}`}>{v.listing.title}</Link>
          </Title>
          <p className="cral-row__meta">
            {v.listing.county} · {v.seller.name}
          </p>
        </div>
        <StatusBadge tone={s.tone} label={s.label} />
      </div>

      {v.status === "confirmed" && v.scheduled_at ? (
        <div>
          <p className="cral-row__strong">{when(v.scheduled_at)}</p>
          {v.place && (
            <p className="cral-row__text">
              <Icon name="pin" size={16} /> {v.place}
            </p>
          )}
          {v.seller.phone && (
            <a className="cral-row__link" href={`tel:${v.seller.phone}`}>
              <Icon name="phone" size={18} />
              Call {v.seller.name}: {v.seller.phone}
            </a>
          )}
        </div>
      ) : (
        <p className="cral-row__text">
          You asked for {dayLabel(v.preferred_day)}, {SLOT_LABELS[v.preferred_slot].toLowerCase()}.
          {v.status === "requested" &&
            v.lapses_at &&
            ` It closes on ${new Date(v.lapses_at).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" })} if the seller hasn't answered.`}
        </p>
      )}
      {closed && <p className="cral-row__meta">{closed}</p>}
      {children}
    </li>
  );
}

export function ViewingCard({ v, headingLevel = "h2" }: { v: MySaleViewing; headingLevel?: "h2" | "h3" }): JSX.Element {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const done = () => queryClient.invalidateQueries({ queryKey: ["my-sale-viewings"] });
  const cancel = useMutation({ mutationFn: () => cancelMySaleViewing(v.id), onSuccess: done });
  const answer = useMutation({ mutationFn: (a: BuyerAnswer) => answerMySaleViewing(v.id, a), onSuccess: done });
  const open = v.status === "requested" || v.status === "confirmed";
  const choices: Array<[BuyerAnswer, string]> = [
    ["bought", "Yes, I bought it"],
    // Once the seller says they sold it, "still deciding" isn't an answer.
    ...(v.seller_answer === "sold" ? [] : ([["deciding", "Still deciding"]] as Array<[BuyerAnswer, string]>)),
    ["not_bought", "No"],
  ];

  return (
    <ViewingCardView v={v} headingLevel={headingLevel}>
      {needsAnswer(v) && (
        <div className="cral-row__ask">
          <p className="cral-row__strong">
            {v.seller_answer === "sold" ? "Did you buy it from them?" : "Did you buy it?"}
            {v.buyer_answer === "deciding" && <span className="cral-row__meta"> You said you're still deciding.</span>}
          </p>
          <div className="cral-row__actions">
            {choices.map(([a, label]) => (
              <Button key={a} variant={a === "bought" ? "primary" : "secondary"} disabled={answer.isPending} onClick={() => answer.mutate(a)}>
                {label}
              </Button>
            ))}
          </div>
          {answer.error && (
            <p role="alert" className="cral-acct__error">
              {answer.error instanceof ApiClientError ? answer.error.message : "Couldn't save that. Try again."}
            </p>
          )}
        </div>
      )}

      {open &&
        (asking ? (
          <div className="cral-row__actions">
            <span className="cral-row__strong">{v.status === "confirmed" ? "Cancel this viewing? The seller is told." : "Cancel this request?"}</span>
            <Button variant="danger" loading={cancel.isPending} disabled={cancel.isPending} onClick={() => cancel.mutate()}>
              Yes, cancel
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        ) : (
          <div>
            <button type="button" className="cral-textbtn" onClick={() => setAsking(true)}>
              {v.status === "confirmed" ? "Cancel viewing" : "Cancel request"}
            </button>
          </div>
        ))}
      {cancel.error && (
        <p role="alert" className="cral-acct__error">
          {cancel.error instanceof ApiClientError ? cancel.error.message : "Couldn't cancel that. Try again."}
        </p>
      )}
    </ViewingCardView>
  );
}
