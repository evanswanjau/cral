import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ErrorState, OfflineState, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { ratingWords } from "../../lib/parts-shop.js";
import { leaveReview, listReviews, myReviewsOn, type Rating } from "../../lib/parts-store-api.js";
import { TextArea } from "../garage/TextArea.js";
import "./shop.css";

/**
 * Reviews in the parts store (Phase 5 PT10), on v2 in Phase 7 C7b2. Every
 * review is from a real, completed purchase; an average shows with its
 * real count and nothing shows when there are none. Stars are a drawn
 * icon (v2 has none), never emoji. Not from a canvas file.
 */

const STAR = "M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.5-4.2 6.1-.8z";

function StarIcon({ on, size }: { on: boolean; size: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={on ? "cral-star is-on" : "cral-star"}>
      <path d={STAR} />
    </svg>
  );
}

export function Stars({ value, size = 14 }: { value: number; size?: number }): JSX.Element {
  const n = Math.round(value);
  return (
    <span className="cral-stars" role="img" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <StarIcon key={i} on={i <= n} size={size} />
      ))}
    </span>
  );
}

/** "★★★★☆ 4.5 (3 reviews across its parts)", or nothing without a rating. */
export function RatingLine({ rating, label }: { rating: Rating | null | undefined; label?: string }): JSX.Element | null {
  const words = ratingWords(rating);
  if (!rating || !words) return null;
  return (
    <span className="cral-rating">
      <Stars value={rating.average} />
      <span>{label ? words.replace(/\)$/, ` ${label})`) : words}</span>
    </span>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });

/** Under a product: what buyers said. Nothing at all until there is a review. */
export function ProductReviews({ productId }: { productId: string }): JSX.Element | null {
  const online = useOnline();
  const list = useInfiniteQuery({
    queryKey: ["parts", "reviews", productId],
    queryFn: ({ pageParam }) => listReviews(productId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  if (rows.length === 0) return null;
  const more = () => void list.fetchNextPage();
  return (
    <section className="cral-pshop__reviews" aria-labelledby="pp-reviews">
      <h2 id="pp-reviews" className="cral-pshop__h2">
        What buyers say
      </h2>
      <ul className="cral-pshop__review-list">
        {rows.map((r) => (
          <li key={r.id} className="cral-pshop__review">
            <div className="cral-pshop__review-top">
              <Stars value={r.rating} />
              <span className="cral-pshop__review-who">{r.reviewer}</span>
              <span className="cral-pshop__review-day">{day(r.created_at)}</span>
            </div>
            {r.body && <p className="cral-pshop__review-body">{r.body}</p>}
          </li>
        ))}
      </ul>
      {list.isFetchNextPageError && !list.isFetchingNextPage ? (
        online ? <ErrorState onRetry={more} /> : <OfflineState onRetry={more} />
      ) : (
        list.hasNextPage && (
          <div>
            <Button variant="secondary" size="sm" loading={list.isFetchingNextPage} onClick={more}>
              More reviews
            </Button>
          </div>
        )
      )}
    </section>
  );
}

/** On a completed order: rate each part that wasn't refunded, once. */
export function ReviewItems({ orderId, items }: { orderId: string; items: { id: string; title: string; status: string }[] }): JSX.Element | null {
  const qc = useQueryClient();
  const online = useOnline();
  const mine = useQuery({ queryKey: ["parts-order", orderId, "reviews"], queryFn: () => myReviewsOn(orderId) });
  const [draft, setDraft] = useState<Record<string, { rating: number; body: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ item: string; text: string } | null>(null);
  const inFlight = useRef(false);
  const done = new Map((mine.data?.data ?? []).map((r) => [r.order_item_id, r]));
  const open = items.filter((i) => i.status === "ok");
  if (!open.length || !mine.data) return null;

  async function send(itemId: string) {
    const d = draft[itemId];
    if (!d?.rating || inFlight.current) return;
    inFlight.current = true;
    setBusy(itemId);
    setError(null);
    try {
      await leaveReview(orderId, itemId, d.rating, d.body);
    } catch (err) {
      setError({ item: itemId, text: err instanceof ApiClientError ? err.message : "That didn't save. Try again." });
    } finally {
      // Saved or not, read what the account has: a lost answer may have landed.
      await qc.invalidateQueries({ queryKey: ["parts-order", orderId, "reviews"] });
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <section className="cral-trip__card" aria-labelledby="po-rate">
      <h2 id="po-rate" className="cral-trip__card-h">
        Rate what you bought
      </h2>
      {open.map((i) => {
        const r = done.get(i.id);
        const d = draft[i.id] ?? { rating: 0, body: "" };
        const set = (patch: Partial<typeof d>) => setDraft({ ...draft, [i.id]: { ...d, ...patch } });
        return (
          <div key={i.id} className="cral-pshop__rate">
            <p className="cral-pshop__rate-title">{i.title}</p>
            {r ? (
              <p className="cral-pshop__rate-done">
                <Stars value={r.rating} /> Thanks for your review.
              </p>
            ) : (
              <>
                <div role="radiogroup" aria-label={`Stars for ${i.title}`} className="cral-pshop__rate-stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={d.rating === n}
                      aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
                      disabled={busy === i.id}
                      onClick={() => set({ rating: n })}
                    >
                      <StarIcon on={n <= d.rating} size={26} />
                    </button>
                  ))}
                </div>
                <TextArea
                  label="Your review (optional)"
                  value={d.body}
                  onChange={(e) => set({ body: e.target.value })}
                  rows={2}
                  maxLength={1000}
                  placeholder="Did it fit? Was it as described?"
                  disabled={busy === i.id}
                />
                {error?.item === i.id && (
                  <p className="cral-trip__error" role="alert">
                    {error.text}
                  </p>
                )}
                <div>
                  <Button size="sm" loading={busy === i.id} disabled={!d.rating || busy !== null || !online} onClick={() => void send(i.id)}>
                    Send review
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {!online && <p className="cral-trip__text">You're offline. Connect to send a review.</p>}
    </section>
  );
}
