import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "@phosphor-icons/react/dist/ssr/Star";
import { color, font } from "@cral/ui";
import { ApiClientError } from "../../lib/api.js";
import { leaveReview, listReviews, myReviewsOn, type Rating } from "../../lib/parts-store-api.js";

/**
 * Reviews in the parts store (Phase 5 PT10). Every review is from a real,
 * completed purchase; averages show their real count and nothing shows when
 * there are none. Stars are icons, never emoji. Not from a canvas; built
 * from tokens.ts.
 */

export function Stars({ value, size = 14 }: { value: number; size?: number }): JSX.Element {
  return (
    <span aria-label={`${value} out of 5`} style={{ display: "inline-flex", gap: 1 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} weight={n <= Math.round(value) ? "fill" : "regular"} color={n <= Math.round(value) ? "#C77400" : color.neutral[300]} aria-hidden="true" />
      ))}
    </span>
  );
}

export function RatingLine({ rating, label }: { rating: Rating | null | undefined; label?: string }): JSX.Element | null {
  if (!rating) return null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, font: `600 13px/1.3 ${font.sans}`, color: color.ink }}>
      <Stars value={rating.average} />
      {rating.average.toFixed(1)}
      <span style={{ fontWeight: 400, color: color.neutral[600] }}>
        ({rating.count} {rating.count === 1 ? "review" : "reviews"}
        {label ? ` ${label}` : ""})
      </span>
    </span>
  );
}

export function ProductReviews({ productId }: { productId: string }): JSX.Element | null {
  const list = useInfiniteQuery({
    queryKey: ["parts", "reviews", productId],
    queryFn: ({ pageParam }) => listReviews(productId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  if (!rows.length) return null;
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ margin: "0 0 12px", font: `700 20px/1.2 ${font.display}`, color: color.ink }}>What buyers say</h2>
      <div style={{ display: "grid", gap: 12 }}>
        {rows.map((r) => (
          <div key={r.id} style={{ padding: 14, border: `1px solid ${color.neutral[200]}`, borderRadius: 10, background: "#FFFFFF" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Stars value={r.rating} />
              <span style={{ font: `600 13px/1.3 ${font.sans}`, color: color.ink }}>{r.reviewer}</span>
              <span style={{ font: `400 12px/1.3 ${font.sans}`, color: color.neutral[500] }}>
                {new Date(r.created_at).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" })}
              </span>
            </div>
            {r.body && <p style={{ margin: "8px 0 0", font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>{r.body}</p>}
          </div>
        ))}
      </div>
      {list.hasNextPage && (
        <button
          type="button"
          onClick={() => void list.fetchNextPage()}
          style={{ marginTop: 12, height: 40, padding: "0 16px", background: "#FFFFFF", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `600 13px/1 ${font.sans}`, cursor: "pointer" }}
        >
          More reviews
        </button>
      )}
    </section>
  );
}

/** On a completed order: rate each part that wasn't refunded, once. */
export function ReviewItems({ orderId, items }: { orderId: string; items: { id: string; title: string; status: string }[] }): JSX.Element | null {
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: ["parts-order", orderId, "reviews"], queryFn: () => myReviewsOn(orderId) });
  const [draft, setDraft] = useState<Record<string, { rating: number; body: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = new Map((mine.data?.data ?? []).map((r) => [r.order_item_id, r]));
  const open = items.filter((i) => i.status === "ok");
  if (!open.length || !mine.data) return null;

  async function send(itemId: string) {
    const d = draft[itemId];
    if (!d?.rating) return;
    setBusy(itemId);
    setError(null);
    try {
      await leaveReview(orderId, itemId, d.rating, d.body);
      await qc.invalidateQueries({ queryKey: ["parts-order", orderId, "reviews"] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section style={{ marginTop: 14, padding: 16, border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF", display: "grid", gap: 14 }}>
      <strong style={{ font: `600 15px/1.3 ${font.sans}`, color: color.ink }}>Rate what you bought</strong>
      {error && <p role="alert" style={{ margin: 0, color: "#A50E22", font: `400 13px/1.4 ${font.sans}` }}>{error}</p>}
      {open.map((i) => {
        const r = done.get(i.id);
        const d = draft[i.id] ?? { rating: 0, body: "" };
        return (
          <div key={i.id} style={{ display: "grid", gap: 8 }}>
            <span style={{ font: `600 14px/1.3 ${font.sans}`, color: color.ink }}>{i.title}</span>
            {r ? (
              <span style={{ display: "inline-flex", gap: 8, alignItems: "center", font: `400 13px/1.4 ${font.sans}`, color: color.neutral[600] }}>
                <Stars value={r.rating} /> Thanks for your review.
              </span>
            ) : (
              <>
                <div role="radiogroup" aria-label={`Stars for ${i.title}`} style={{ display: "flex", gap: 4 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={d.rating === n}
                      aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
                      onClick={() => setDraft({ ...draft, [i.id]: { ...d, rating: n } })}
                      style={{ width: 40, height: 40, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", cursor: "pointer" }}
                    >
                      <Star size={24} weight={n <= d.rating ? "fill" : "regular"} color={n <= d.rating ? "#C77400" : color.neutral[400]} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <textarea
                  value={d.body}
                  onChange={(e) => setDraft({ ...draft, [i.id]: { ...d, body: e.target.value } })}
                  rows={2}
                  maxLength={1000}
                  placeholder="Did it fit? Was it as described? (optional)"
                  style={{ padding: 10, border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 14px/1.45 ${font.sans}` }}
                />
                <div>
                  <button
                    type="button"
                    disabled={!d.rating || busy === i.id}
                    onClick={() => void send(i.id)}
                    style={{ height: 40, padding: "0 16px", background: d.rating ? color.cruzBlue : color.neutral[200], color: d.rating ? "#FFFFFF" : color.neutral[600], border: "none", borderRadius: 8, font: `600 13px/1 ${font.sans}`, cursor: d.rating ? "pointer" : "default" }}
                  >
                    Send review
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
