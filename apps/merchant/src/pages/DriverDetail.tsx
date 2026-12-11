import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, StatusBadge, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { PhotoTile } from "../components/driver/DriverPhoto.js";
import { DriverDocRow } from "../components/drivers/DriverDocRow.js";
import { EditDriverSheet, RemoveDriverSheet } from "../components/drivers/DriverSheets.js";
import { ApiClientError } from "../lib/api.js";
import { DRIVER_DOC_LABELS, DRIVER_DOC_ORDER, useDriver, useDriverAction, useDriverPhotoSrc, useRemoveDriverPhoto, useSetDriverPhoto, useUploadDriverDocument, type DriverDocKind } from "../lib/drivers-api.js";
import { canEditIdentity, driverRateWords, driverStatus, driverSubmitBlockers, licenceWords } from "../lib/driver-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/drivers/drivers.css";
import "../components/vehicles/vehicles.css";

const RED = "#FF8A8A";
const errText = (err: unknown) => (err instanceof ApiClientError ? err.message : "Something went wrong. Try again.");

/**
 * `/drivers/:id` on v2 (Phase 7 M4): documents, the optional photo,
 * rates, send for review, pause, edit and remove. Same calls and rules as
 * before. Not from a canvas file: v2 tokens.
 */
export function DriverDetail(): JSX.Element {
  const { driverId } = useParams();
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const q = useDriver(driverId);
  const d = q.data;
  const loading = !d && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(d ? d.full_name : "Driver");

  const upload = useUploadDriverDocument(driverId ?? "");
  const submit = useDriverAction(driverId ?? "", "submit");
  const pause = useDriverAction(driverId ?? "", "pause");
  const resume = useDriverAction(driverId ?? "", "resume");
  const setPhoto = useSetDriverPhoto(driverId ?? "");
  const removePhoto = useRemoveDriverPhoto(driverId ?? "");
  const { data: photoSrc } = useDriverPhotoSrc(driverId ?? "", d?.photo_id ?? null);
  const [sheet, setSheet] = useState<null | "edit" | "remove">(null);
  const [uploadingKind, setUploadingKind] = useState<DriverDocKind | null>(null);

  const back = (
    <Link to="/drivers" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All drivers
    </Link>
  );

  if (!d) {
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
    } else if (!driverId || (q.error instanceof ApiClientError && q.error.status === 404)) {
      state = <EmptyState title="Driver not found">They may have been removed, or the link is wrong.</EmptyState>;
    } else if (online && !q.isPending) {
      state = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      state = <OfflineState onRetry={() => void q.refetch()} />;
    }
    return (
      <div className="m-dr" aria-busy={loading || undefined}>
        {back}
        {state}
      </div>
    );
  }

  const s = driverStatus(d);
  const locked = !canEditIdentity(d.status);
  const isDraft = d.status === "draft";
  const blockers = isDraft ? driverSubmitBlockers(d) : [];
  const fail = (err: unknown) => flash(errText(err), RED);

  return (
    <div className="m-dr m-dr--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      <header className="m-vh-mast">
        <div className="m-vh-mast__top">
          <StatusBadge tone={s.tone} label={s.label} />
          {d.licence_expired && d.status !== "live" && <StatusBadge tone="rejected" label="Licence expired" />}
          <span className="m-vh-mast__ref">Licence {d.licence_number}</span>
        </div>
        <h1 className="cr-title m-vh__h">{d.full_name}</h1>
        <p className="m-vh__muted">
          {d.county} - {d.phone} - {driverRateWords(d)}
        </p>
        <div className="m-vh-mast__acts">
          {isDraft && (
            <Button
              loading={submit.isPending}
              disabled={blockers.length > 0}
              onClick={() => submit.mutate(undefined, { onSuccess: () => flash("Sent for review.", "#57D69E"), onError: fail })}
            >
              Send for review
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => setSheet("edit")}>
            {locked ? "Edit rates and county" : "Edit details"}
          </Button>
          {(d.status === "live" || d.status === "paused") && (
            <Button
              variant="secondary"
              size="sm"
              loading={pause.isPending || resume.isPending}
              onClick={() =>
                (d.status === "live" ? pause : resume).mutate(undefined, {
                  onSuccess: () => flash(d.status === "live" ? "Paused - not bookable." : "Taking bookings again.", "#8C97A8"),
                  onError: fail,
                })
              }
            >
              {d.status === "live" ? "Pause bookings" : "Take bookings again"}
            </Button>
          )}
          <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={() => setSheet("remove")}>
            Remove driver
          </Button>
        </div>
        {blockers.length > 0 && (
          <p className="m-vh__muted" role="status">
            To send for review, add {blockers.join(", ")}.
          </p>
        )}
      </header>

      {d.reviewer_note && (d.status === "action" || d.status === "rejected") && (
        <section className="m-vh-note" role="alert">
          <span className="m-vh-card__label">Note from the reviewer</span>
          <p>{d.reviewer_note}</p>
          <span className="m-vh__muted">Replace the document the note is about to send them back for review. Saving details alone doesn't.</span>
        </section>
      )}

      <div className="m-vh-body">
        <div className="m-vh-body__main">
          <section className="m-vh-card">
            <div className="m-vh-card__head">
              <h2 className="m-vh-card__title">Documents</h2>
              <span className="m-vh__muted">{d.doc_count} of 3</span>
            </div>
            {DRIVER_DOC_ORDER.map((kind) => (
              <DriverDocRow
                // Re-seeds the licence date after an edit changes it.
                key={`${kind}:${d.licence_expiry}`}
                kind={kind}
                driver={d}
                uploading={uploadingKind === kind}
                onUpload={(file, expiresAt) => {
                  setUploadingKind(kind);
                  upload.mutate(
                    { kind, file, expiresAt },
                    {
                      onSuccess: () => flash(`${DRIVER_DOC_LABELS[kind]} uploaded.`, "#6FC8F0"),
                      onError: fail,
                      onSettled: () => setUploadingKind(null),
                    },
                  );
                }}
              />
            ))}
            <p className="m-vh__muted">
              {licenceWords(d)}. Photos from your phone are fine, as long as every corner is readable.
            </p>
          </section>
        </div>

        {/* The photo: not a document, no review, and changing it never changes the driver's status. */}
        <aside className="m-vh-body__side">
          <section className="m-vh-card m-dr-photo">
            <h2 className="m-vh-card__title">Photo</h2>
            <PhotoTile
              name={d.full_name}
              preview={d.photo_id ? photoSrc : undefined}
              hasPhoto={!!d.photo_id}
              busy={setPhoto.isPending || removePhoto.isPending}
              onPick={(file) => setPhoto.mutate(file, { onSuccess: () => flash("Photo saved.", "#57D69E"), onError: fail })}
              onRemove={() => removePhoto.mutate(undefined, { onSuccess: () => flash("Photo removed.", "#8C97A8"), onError: fail })}
            />
            <p className="m-vh__muted">Optional. Hirers see it on the driver's card. A clear, recent photo of their face works best.</p>
          </section>
        </aside>
      </div>

      {sheet === "edit" && <EditDriverSheet d={d} onClose={() => setSheet(null)} />}
      {sheet === "remove" && <RemoveDriverSheet d={d} onClose={() => setSheet(null)} onRemoved={() => navigate("/drivers")} />}
    </div>
  );
}
