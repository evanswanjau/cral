import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon, StatusBadge, useOnline } from "@cral/ui/v2";
import {
  decideRenterDocument,
  fetchRenterFile,
  renterDocObjectUrl,
  type RenterDocKind,
  type RenterFile as RenterFileData,
} from "../lib/renters-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../lib/review-view.js";
import { docDecisionOff, docLineTone, renterBadge, renterDocWords } from "../lib/review-cases.js";
import { CaseBack, CaseLoadState, DocLineRow, StaleLine } from "../components/console/review/CaseParts.js";
import { Toast } from "../components/console/review/Progress.js";

const LABEL: Record<RenterDocKind, string> = {
  national_id: "National ID",
  driving_licence: "Driving licence",
};

const SINCE = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Nairobi" });

/**
 * A renter's file: their two identity documents, each accepted or sent
 * back with a note the renter reads by email.
 *
 * Phase 7 O2c: on `@cral/ui/v2` in the vehicle case's idiom (O2a). Not
 * from a canvas or preview screen. Same calls and payloads as v1. A failed
 * document decision now shows in the page's one alert (v1 said nothing),
 * then re-reads the file and the list. Decisions are off offline and while
 * one is on its way; Open scan and the way back stay on.
 */
export function RenterFile(): JSX.Element {
  const { userId } = useParams<{ userId: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "renters", userId];
  const { data: r, error, isError, isFetching, refetch } = useQuery({
    queryKey: key,
    queryFn: () => fetchRenterFile(userId!),
    enabled: !!userId,
  });
  usePageTitle(r ? r.name : "Renter");

  const [rejecting, setRejecting] = useState<RenterDocKind | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);

  useEffect(() => {
    setRejecting(null);
    setActionError(null);
  }, [userId]);

  const flash = (text: string, dot: string) => {
    setToast({ text, dot });
    window.setTimeout(() => setToast(null), 3600);
  };
  const reReadList = () => void qc.invalidateQueries({ queryKey: ["admin", "renters", "list"] });

  const docMut = useMutation({
    mutationFn: (v: { kind: RenterDocKind; decision: "accept" | "reject"; note?: string }) =>
      decideRenterDocument(userId!, v.kind, v.decision, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (updated: RenterFileData, v) => {
      qc.setQueryData(key, updated);
      reReadList();
      if (v.decision === "reject") {
        setRejecting(null);
        flash("Rejection sent - the renter has been emailed.", "var(--cr-pending)");
      } else flash("Document accepted.", "var(--cr-verified)");
    },
    onError: (e) => {
      const out = failureOutcome(e, "That didn't go through. Try again.");
      setActionError(out.words);
      if (out.reRead) {
        void qc.invalidateQueries({ queryKey: key });
        reReadList();
      }
    },
  });
  const locked = actionsLocked({ online, pending: docMut.isPending });

  if (!r) {
    return (
      <CaseLoadState
        heading="Renter"
        backTo="/renters"
        backLabel="Back to renters"
        missingTitle="No renter file here"
        missing="There's no renter at this link."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const badge = renterBadge(r.verified);
  const docPending = (kind: RenterDocKind) => (docMut.isPending && docMut.variables?.kind === kind ? docMut.variables.decision : null);

  return (
    <div className="ops-review ops-review--narrow">
      <CaseBack to="/renters" label="Back to renters" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            {/* From the API's `verified` only. */}
            <StatusBadge tone={badge.tone} label={badge.label} />
          </div>
          <h1 className="cr-title ops-review__h">{r.name}</h1>
          <p className="cr-muted ops-case-head__facts">
            {r.email}
            {r.phone ? `, ${r.phone}` : ""}
          </p>
        </div>
        <dl className="ops-kv ops-case-head__side">
          <div>
            <dt>Bookings</dt>
            <dd>{r.booking_count}</dd>
          </div>
          <div>
            <dt>On CRAL since</dt>
            <dd>{SINCE.format(new Date(r.member_since))}</dd>
          </div>
        </dl>
      </header>

      <div className="ops-review__alert" role="alert">
        {actionError && (
          <p>
            <Icon name="alert" size={16} /> {actionError}
          </p>
        )}
      </div>
      {!online && <p className="ops-review__offline ops-review__gap">{OFFLINE_ACTION_WORDS}</p>}

      <section className="ops-panel" aria-labelledby="ids-h">
        <div className="ops-panel__head">
          <h2 id="ids-h" className="ops-panel__title">
            Identity documents
          </h2>
        </div>
        <ul className="ops-doclines">
          {r.documents.map((d) => (
            <DocLineRow
              key={d.kind}
              label={LABEL[d.kind]}
              words={renterDocWords(d)}
              tone={docLineTone(d.state)}
              hasFile={!!d.document_id}
              onOpenScan={async () => {
                if (!d.document_id) return;
                window.open(await renterDocObjectUrl(userId!, d.document_id), "_blank");
              }}
              decide={{
                state: d.state,
                off: docDecisionOff({ locked, state: d.state }),
                pending: docPending(d.kind),
                online,
                rejecting: rejecting === d.kind,
                reader: "renter",
                onAccept: () => docMut.mutate({ kind: d.kind, decision: "accept" }),
                onRejectOpen: () => setRejecting(d.kind),
                onRejectCancel: () => setRejecting(null),
                onRejectSend: (note) => docMut.mutate({ kind: d.kind, decision: "reject", note }),
              }}
            />
          ))}
        </ul>
        <p className="ops-panel__foot">
          A rejection emails the renter what you write here, as written. Nothing else is sent to them yet (renters have no
          in-app notifications).
        </p>
      </section>

      <Toast toast={toast} />
    </div>
  );
}
