import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ChipRow, Field, Skeleton, StatusBadge, formatKes } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { boostOutcome, canOfferBoost } from "../../lib/sale-view.js";
import { useProfile } from "../../lib/settings-api.js";
import { getSaleFeePayment, useBuyBoost, useSaleFees, type SaleListing } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * Boost a car for sale on v2 (Phase 7 M5b; CS4, docs/decisions/car-sales.md
 * "Listing fees and boosts"). Same flow: one M-Pesa prompt, then the
 * invoice is polled every 3 s until it is paid (the boost exists only
 * after the settlement) or the payment fails. Offered only on a car buyers
 * can see, once CRAL has set its prices. Not from a canvas file: v2 tokens.
 */

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short" });

/**
 * A paid boost's end date. Buyers see the boost only while the car is for
 * sale and no fee is overdue (the API's basePublicSaleQuery leaves out every
 * car of a merchant with an overdue fee), so `live` is false in either case.
 */
export function BoostedNote({ until, live }: { until: string; live: boolean }): JSX.Element {
  return (
    <div className="m-vh-card__head">
      <StatusBadge tone="boosted" label="Boosted" />
      <span className="m-vh__muted">
        Until {day(until)}.{live ? "" : " Buyers see it only while the car is for sale and no fee is overdue."}
      </span>
    </div>
  );
}

export function SaleBoost({ l, overdue, flash }: { l: SaleListing; overdue: boolean; flash: (text: string, dot?: string) => void }): JSX.Element | null {
  const qc = useQueryClient();
  const fees = useSaleFees();
  const profile = useProfile();
  const buy = useBuyBoost(l.id);
  const [days, setDays] = useState<number | null>(null);
  const [phone, setPhone] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => setPhone((p) => p || profile.data?.phone || ""), [profile.data?.phone]);
  const packages = fees.data?.boost_packages ?? null;
  // Start on the first package, and move back to it if CRAL's packages change.
  useEffect(() => {
    if (packages?.length && (days === null || !packages.some((p) => p.days === days))) setDays(packages[0]!.days);
  }, [packages, days]);

  // Poll until the M-Pesa prompt is answered.
  useEffect(() => {
    if (!waiting) return;
    // A slow poll can still be in flight when the next tick starts: `done`
    // stops a second "Boost paid" once one tick has settled the outcome.
    let done = false;
    const t = setInterval(async () => {
      if (done) return;
      try {
        const out = boostOutcome(await getSaleFeePayment(waiting));
        if (done) return;
        if (out.kind === "paid") {
          done = true;
          clearInterval(t);
          setWaiting(null);
          flash("Boost paid. Your car can now show in the Boosted strip.", "#57D69E");
          void qc.invalidateQueries({ queryKey: ["sale-listing", l.id] });
          void qc.invalidateQueries({ queryKey: ["sale-listings"] });
          void qc.invalidateQueries({ queryKey: ["sale-fees"] });
        } else if (out.kind === "failed") {
          done = true;
          clearInterval(t);
          setWaiting(null);
          setErr(out.message);
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => {
      done = true;
      clearInterval(t);
    };
  }, [waiting, l.id, qc, flash]);

  // A live car waits on CRAL's prices before the offer can be decided.
  if (l.status === "live" && !overdue && !fees.data) {
    return (
      <section className="m-vh-card">
        <h2 className="m-vh-card__title">Boost this car</h2>
        {l.boosted_until && <BoostedNote until={l.boosted_until} live />}
        {fees.isError ? (
          <p className="m-vh__error" role="alert">
            Couldn't load the boost prices.{" "}
            <Button variant="ghost" size="sm" onClick={() => void fees.refetch()}>
              Try again
            </Button>
          </p>
        ) : (
          <Skeleton h={48} r={12} />
        )}
      </section>
    );
  }

  if (!canOfferBoost(l.status, packages, overdue) || !packages) {
    return l.boosted_until ? (
      <section className="m-vh-card">
        <BoostedNote until={l.boosted_until} live={l.status === "live" && !overdue} />
      </section>
    ) : null;
  }

  const start = () => {
    if (days === null) return;
    setErr(null);
    buy.mutate(
      { days, phone },
      {
        onSuccess: (r) => setWaiting(r.invoice_id),
        onError: (e) => setErr(e instanceof ApiClientError ? e.message : "Couldn't start the payment. Try again."),
      },
    );
  };
  const price = packages.find((p) => p.days === days)?.price ?? packages[0]!.price;

  return (
    <section className="m-vh-card">
      <h2 className="m-vh-card__title">Boost this car</h2>
      {l.boosted_until && <BoostedNote until={l.boosted_until} live />}
      {/* "Up to four": BOOSTED_STRIP in apps/api/src/modules/sale-listings/public.ts. */}
      <p className="m-vh__muted">
        Boosted cars can show in a strip above the cars for sale results, marked as boosted. Up to four show at a time, picked at random from those that
        match the buyer's search.
        {l.boosted_until ? " A new boost starts when this one ends." : ""}
      </p>
      <ChipRow label="Boost length">
        {packages.map((p) => (
          <Chip key={p.days} selected={days === p.days} disabled={!!waiting} onClick={() => setDays(p.days)}>
            {p.days} days - {formatKes(p.price.amount)}
          </Chip>
        ))}
      </ChipRow>
      {waiting ? (
        <p className="m-vh__muted" role="status">
          Check {phone} for the M-Pesa prompt and enter your PIN. This updates once it's paid.
        </p>
      ) : (
        <div className="m-fee__pay">
          <Field label="M-Pesa number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XX XXX XXX" inputMode="tel" />
          <Button loading={buy.isPending} disabled={days === null || phone.trim().length < 9} onClick={start}>
            Pay {formatKes(price.amount)}
          </Button>
        </div>
      )}
      <div role="alert">{err && <p className="m-vh__error">{err}</p>}</div>
    </section>
  );
}
