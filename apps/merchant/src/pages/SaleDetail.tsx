import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, StatusBadge, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { SaleBoost } from "../components/sale/SaleBoost.js";
import { SaleFiles } from "../components/sale/SaleFiles.js";
import { SaleViewings } from "../components/sale/SaleViewings.js";
import { OverdueLine } from "../components/sales/OverdueLine.js";
import { DeleteDraftSheet, EditSaleSheet, MoveSheet } from "../components/sales/SaleSheets.js";
import { ApiClientError } from "../lib/api.js";
import { hasOverdueFee, priceWords, saleActions, saleSendBlockers, saleStatus } from "../lib/sale-view.js";
import { ACCIDENT_LABELS, BODY_LABELS, FULLY_EDITABLE, IMPORT_LABELS, useSaleFees, useSaleListing, useSetSaleStatus, useSubmitSaleListing, type SaleListing } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

type SheetKind = null | "edit" | "sold" | "withdrawn" | "delete";
const RED = "#FF8A8A";
const errText = (err: unknown) => (err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");

function facts(l: SaleListing): [string, string][] {
  return [
    ["Body", BODY_LABELS[l.body_type]],
    ["Mileage", `${l.mileage_km.toLocaleString("en-KE")} km`],
    ["Gearbox", l.transmission === "automatic" ? "Automatic" : "Manual"],
    ["Fuel", l.fuel.charAt(0).toUpperCase() + l.fuel.slice(1)],
    ["Engine", l.engine_cc ? `${l.engine_cc.toLocaleString("en-KE")} cc` : "Not given"],
    ["Colour", l.colour ?? "Not given"],
    ["Import", IMPORT_LABELS[l.import_status]],
    ["Accidents", ACCIDENT_LABELS[l.accident_history]],
    ["Logbook", l.encumbered ? "A bank or lender is joint owner" : "Clear"],
    ["Known faults", l.known_faults],
    ["Viewing", `${l.viewing_area}, ${l.county}`],
  ];
}

/**
 * One car for sale on v2 (Phase 7 M5a): the frame, the facts, the
 * reviewer's note and the sheets. Files, boost and viewing requests are
 * still the v1 sections until M5b. Same calls and rules as before. Not
 * from a canvas file: v2 tokens.
 */
export function SaleDetail(): JSX.Element {
  const { listingId } = useParams();
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const q = useSaleListing(listingId);
  const l = q.data;
  const loading = !l && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(l ? `${l.make} ${l.model}` : "Car for sale");

  const submit = useSubmitSaleListing(listingId ?? "");
  const fees = useSaleFees();
  const qc = useQueryClient();
  const setStatus = useSetSaleStatus(listingId ?? "");
  const [sheet, setSheet] = useState<SheetKind>(null);

  const back = (
    <Link to="/sales" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> Cars for sale
    </Link>
  );

  if (!l) {
    let state: JSX.Element;
    if (loading && online) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={200} r={16} />
        </>
      );
    } else if (!listingId || (q.error instanceof ApiClientError && q.error.status === 404)) {
      state = <EmptyState title="Listing not found">It may have been deleted, or the link is wrong.</EmptyState>;
    } else if (online && !q.isPending) {
      state = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      state = <OfflineState onRetry={() => void q.refetch()} />;
    }
    return (
      <div className="m-vh" aria-busy={loading || undefined}>
        {back}
        {state}
      </div>
    );
  }

  const s = saleStatus(l.status);
  const a = saleActions(l.status);
  const fullyEditable = FULLY_EDITABLE.includes(l.status);
  const fail = (err: unknown) => flash(errText(err), RED);
  const blockers = a.send ? saleSendBlockers(l) : [];
  const overdue = hasOverdueFee(fees.data?.data);

  return (
    <div className="m-vh m-vh--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      <header className="m-vh-mast">
        <div className="m-vh-mast__top">
          <span className="m-vh-mast__plate">{l.registration}</span>
          <StatusBadge tone={s.tone} label={s.label} />
          <span className="m-vh-mast__ref">{l.ref}</span>
        </div>
        <h1 className="cr-title m-vh__h">
          {l.year} {l.make} {l.model}
        </h1>
        <p className="m-vh__muted">{priceWords(l)}</p>
        <div className="m-vh-mast__acts">
          {a.send && (
            <Button
              loading={submit.isPending}
              disabled={blockers.length > 0}
              onClick={() =>
                submit.mutate(undefined, {
                  onSuccess: () => flash("Sent. CRAL checks it before it goes up.", "#57D69E"),
                  onError: (err) => {
                    // A listing fee due raises its invoice on the way: show it under Fees.
                    void qc.invalidateQueries({ queryKey: ["sale-fees"] });
                    fail(err);
                  },
                })
              }
            >
              {a.send}
            </Button>
          )}
          {a.edit && (
            <Button variant="secondary" size="sm" onClick={() => setSheet("edit")}>
              {a.edit}
            </Button>
          )}
          {a.pause && (
            <Button
              variant="secondary"
              size="sm"
              loading={setStatus.isPending}
              onClick={() =>
                setStatus.mutate(l.status === "live" ? "paused" : "live", {
                  onSuccess: () => flash(l.status === "live" ? "Paused. Buyers can't see it." : "For sale again.", "#8C97A8"),
                  onError: fail,
                })
              }
            >
              {a.pause}
            </Button>
          )}
          {a.sold && (
            <Button variant="secondary" size="sm" onClick={() => setSheet("sold")}>
              Mark sold
            </Button>
          )}
          {a.deleteDraft && (
            <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={() => setSheet("delete")}>
              Delete draft
            </Button>
          )}
          {a.withdraw && (
            <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={() => setSheet("withdrawn")}>
              Withdraw
            </Button>
          )}
        </div>
        {blockers.length > 0 && (
          <p className="m-vh__muted" role="status">
            To send it, add {blockers.join(" and ")}.
          </p>
        )}
        {l.status === "held" && <p className="m-vh__muted">On hold while CRAL looks into the sale. Buyers can't see it, and CRAL will call you and the buyer.</p>}
      </header>

      {overdue && <OverdueLine />}

      {l.reviewer_note && (l.status === "action" || l.status === "rejected" || l.status === "withdrawn") && (
        <section className="m-vh-note" role={l.status === "withdrawn" ? undefined : "alert"}>
          <span className="m-vh-card__label">Note from the reviewer</span>
          <p>{l.reviewer_note}</p>
        </section>
      )}

      <section className="m-vh-card">
        <h2 className="m-vh-card__title">The car</h2>
        <dl className="m-vh-spec">
          {facts(l).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {l.description && <p className="m-vh__muted">{l.description}</p>}
      </section>

      {/* v1 sections until M5b. */}
      <SaleFiles l={l} editable={fullyEditable} flash={flash} />
      {/* Paid boosts (CS4): live cars, once CRAL has agreed its prices. */}
      <SaleBoost l={l} flash={flash} />
      {/* Viewing requests (CS3c): once a listing has been live it can have them. */}
      {l.live_at && <SaleViewings listingId={l.id} viewingArea={l.viewing_area} canAnswer={l.status === "live"} sellable={["live", "paused", "withdrawn"].includes(l.status)} flash={flash} />}

      {sheet === "edit" && <EditSaleSheet l={l} onClose={() => setSheet(null)} />}
      {(sheet === "sold" || sheet === "withdrawn") && <MoveSheet l={l} to={sheet} onClose={() => setSheet(null)} />}
      {sheet === "delete" && <DeleteDraftSheet l={l} onClose={() => setSheet(null)} onDeleted={() => navigate("/sales")} />}
    </div>
  );
}
