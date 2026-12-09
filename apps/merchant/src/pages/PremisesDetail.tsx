import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { DeliveryFees } from "../components/parts/DeliveryFees.js";
import { OutletPhotos } from "../components/premises/OutletPhotos.js";
import { PremisesFacts, PremisesMast, PremisesNote, PremisesServices } from "../components/premises/PremisesParts.js";
import { EditPremisesSheet, RemovePremisesSheet } from "../components/premises/PremisesSheets.js";
import { ApiClientError } from "../lib/api.js";
import { useOutlet, useOutletAction } from "../lib/outlets-api.js";
import { pauseWords, sentWords } from "../lib/premises-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const RED = "#FF8A8A";
const errText = (err: unknown) => (err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");

/**
 * One set of premises on v2 (Phase 7 M6a): the mast with send, pause,
 * edit and remove, the facts, services, the reviewer's note and the
 * photos. A parts shop keeps its Delivery card (v1 look) until the Parts
 * PR. Same calls and rules as before. Not from a canvas file: v2 tokens.
 */
export function PremisesDetail(): JSX.Element {
  const { outletId } = useParams();
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useOutlet(outletId);
  const o = q.data;
  const loading = !o && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(o ? o.name : "Premises");

  const submit = useOutletAction(outletId ?? "", "submit");
  const pause = useOutletAction(outletId ?? "", "pause");
  const resume = useOutletAction(outletId ?? "", "resume");
  const [sheet, setSheet] = useState<null | "edit" | "remove">(null);

  /** After a failed move: a lost response may have landed, so read the premises again. */
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["outlets"] });
    void qc.invalidateQueries({ queryKey: ["outlet", outletId] });
  };

  const back = (
    <Link to="/premises" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All premises
    </Link>
  );

  // A 404 wins over data kept from before (premises removed by a lost-response delete).
  const notFound = !outletId || (q.error instanceof ApiClientError && q.error.status === 404);
  if (!o || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's own words for 404 `outlet_not_found`.
      state = <EmptyState title="Premises not found">Those premises aren't on your account.</EmptyState>;
    } else if (loading && online) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={200} r={16} />
        </>
      );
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

  const fail = (err: unknown) => {
    flash(errText(err), RED);
    refresh();
  };

  return (
    <div className="m-vh m-vh--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      <PremisesMast
        o={o}
        online={online}
        sending={submit.isPending}
        pausing={pause.isPending || resume.isPending}
        onSend={() => submit.mutate(undefined, { onSuccess: () => flash(sentWords(o), "#57D69E"), onError: fail })}
        onPause={() =>
          (o.status === "live" ? pause : resume).mutate(undefined, {
            onSuccess: () => flash(o.status === "live" ? `Paused. ${pauseWords(o.kind)}` : "Taking requests again.", "#8C97A8"),
            onError: fail,
          })
        }
        onEdit={() => setSheet("edit")}
        onRemove={() => setSheet("remove")}
      />

      <PremisesNote o={o} />
      <PremisesFacts o={o} />
      <PremisesServices o={o} />
      {/* A parts shop's delivery fees (PT4): unchanged, moves with the Parts PR. */}
      {o.kind === "parts" && <DeliveryFees o={o} flash={flash} />}
      <OutletPhotos o={o} flash={flash} onRefresh={refresh} />

      {sheet === "edit" && <EditPremisesSheet o={o} onClose={() => setSheet(null)} onRefresh={refresh} />}
      {sheet === "remove" && <RemovePremisesSheet o={o} onClose={() => setSheet(null)} onRemoved={() => navigate("/premises")} onRefresh={refresh} />}
    </div>
  );
}
