import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, StatusBadge, useOnline } from "@cral/ui/v2";
import { DOC_LABELS, DOC_ORDER, OWNER_DOC_ORDER } from "../components/portal/status.js";
import { useToast } from "../components/portal/Toast.js";
import { DocRow, OwnerDocRow, PhotoTile, type DocKind } from "../components/vehicles/VehicleParts.js";
import { DeleteSheet, DetailsSheet, MessageSheet, PriceSheet } from "../components/vehicles/VehicleSheets.js";
import { ApiClientError } from "../lib/api.js";
import { toE164 } from "../lib/device.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { formatPayload, machineTypeLabel, truckTypeLabel, vehicleTypeLabel } from "../lib/vehicle-categories.js";
import {
  MAX_PHOTOS,
  badgeCard,
  canEditDetails,
  canMessageReviewer,
  isApproved,
  isPriceLocked,
  plateWords,
  priceRows,
  submitBlockers,
  vehicleMeta,
  vehicleStatus,
} from "../lib/vehicle-view.js";
import {
  isPlaceholderRegistration,
  useDeleteVehicleDocument,
  useDeleteVehiclePhoto,
  useDuplicateVehicle,
  usePauseVehicle,
  useResumeVehicle,
  useSubmitVehicle,
  useUploadVehicleDocument,
  useUploadVehiclePhoto,
  useVehicleDetail,
  type VehicleDetail as VehicleDetailData,
} from "../lib/vehicles-api.js";
import "../components/vehicles/vehicles.css";

type SheetKind = "price" | "details" | "message" | "delete" | null;

const RED = "#FF8A8A";
const GREY = "#8C97A8";
const LOCKED = "This listing is with a reviewer. You can edit it again once they've had a first look.";
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The logbook rows for this kind of vehicle: payload for a truck, type and serial for a machine, seats only for a car. */
function specRows(v: VehicleDetailData): [string, string][] {
  const isTruck = v.type === "truck";
  const isMachine = v.type === "machinery";
  const rows: [string, string][] = [
    ["Make", v.make],
    ["Model", v.model],
    ["Type", vehicleTypeLabel(v.type)],
  ];
  if (isTruck) rows.push(["Truck type", truckTypeLabel(v.truck_type) || "-"], ["Carries up to", formatPayload(v.payload_kg) || "-"]);
  if (isMachine) rows.push(["Machine type", v.machine_type ? machineTypeLabel(v.machine_type) : "-"]);
  if (v.registration_kind === "serial") rows.push(["Serial number", isPlaceholderRegistration(v.registration) ? "No serial yet" : v.registration]);
  rows.push(["Year", v.year]);
  if (!isTruck && !isMachine) rows.push(["Seats", String(v.seats)]);
  if (!isMachine) rows.push(["Transmission", v.transmission]);
  rows.push(["Fuel", v.fuel], ["Colour", v.colour ?? "-"], ["County", v.county ?? "-"], ["Based in", v.pickup_address ?? "-"]);
  return rows;
}

/**
 * `/vehicles/:id` on v2 (Phase 7 M3b): photos, documents, logbook details,
 * price and availability, the reviewer's note, review history, the badge
 * when the API holds one, the payout account. Same calls and rules as
 * before. Not from a canvas file: v2 tokens.
 */
export function VehicleDetail(): JSX.Element {
  const { vehicleId } = useParams<{ vehicleId: string }>();
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const q = useVehicleDetail(vehicleId);
  const v = q.data;
  const slow = useSlow(!q.data && q.fetchStatus === "fetching");
  usePageTitle(v ? (isPlaceholderRegistration(v.registration) ? `${v.make} ${v.model}`.trim() || "New vehicle" : v.registration) : "Vehicle");

  const [sheet, setSheet] = useState<SheetKind>(null);
  const pause = usePauseVehicle(vehicleId ?? "");
  const resume = useResumeVehicle(vehicleId ?? "");
  const duplicate = useDuplicateVehicle(vehicleId ?? "");
  const submit = useSubmitVehicle(vehicleId ?? "");
  const uploadDoc = useUploadVehicleDocument(vehicleId ?? "");
  const removeDoc = useDeleteVehicleDocument(vehicleId ?? "");
  const uploadPhoto = useUploadVehiclePhoto(vehicleId ?? "");
  const removePhoto = useDeleteVehiclePhoto(vehicleId ?? "");
  const photoInput = useRef<HTMLInputElement>(null);
  // One mutation serves every row: these say which row is busy, so the others stay still.
  const [uploadingDoc, setUploadingDoc] = useState<DocKind | null>(null);
  const [removingDocId, setRemovingDocId] = useState<string | null>(null);
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [removingPhotoId, setRemovingPhotoId] = useState<string | null>(null);
  const [allEvents, setAllEvents] = useState(false);

  const back = (
    <Link to="/vehicles" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All vehicles
    </Link>
  );

  if (!v) {
    let state: JSX.Element;
    // A retry from the error screen is fetching too: show the skeleton, not the stale error.
    const loading = (q.isPending || q.isFetching) && q.fetchStatus !== "paused" && online;
    if (loading) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={200} r={16} />
          <Skeleton h={160} r={16} />
        </>
      );
    } else if (q.error instanceof ApiClientError && q.error.status === 404) {
      state = <EmptyState title="Vehicle not found">It may have been deleted, or the link is wrong.</EmptyState>;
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

  const s = vehicleStatus(v.status);
  const placeholder = isPlaceholderRegistration(v.registration);
  const approved = isApproved(v.status);
  const priceLocked = isPriceLocked(v.status);
  const isDraft = v.status === "draft";
  const blockers = isDraft ? submitBlockers(v) : [];
  const badge = badgeCard(v);
  const events = allEvents ? v.events : v.events.slice(0, 3);
  const payoutNumber = v.payout.method === "mpesa" ? (v.payout.detail ? toE164(v.payout.detail) : null) : v.payout.detail;

  // Both edit buttons are disabled while the price is locked; the LOCKED line says why.
  const openPrice = () => setSheet("price");

  function addPhoto() {
    if (v && v.photos.length >= MAX_PHOTOS) return;
    // Busy only once a file is picked: a cancelled dialog fires no change event.
    photoInput.current?.click();
  }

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
          <span className={`m-vh-mast__plate${placeholder ? " is-empty" : ""}`}>{placeholder ? (v.registration_kind === "serial" ? "No serial yet" : "No plate yet") : plateWords(v)}</span>
          <StatusBadge tone={s.tone} label={s.label} />
          {v.listing_ref && <span className="m-vh-mast__ref">{v.listing_ref}</span>}
        </div>
        <h1 className="cr-title m-vh__h">
          {v.make} {v.model}
        </h1>
        <p className="m-vh__muted">{vehicleMeta(v)}</p>
        <div className="m-vh-mast__acts">
          {isDraft && (
            <Button
              loading={submit.isPending}
              disabled={blockers.length > 0}
              onClick={() =>
                submit.mutate(undefined, {
                  onSuccess: () => flash("Submitted for review."),
                  onError: (err) => flash(err instanceof ApiClientError ? err.message : "Couldn't submit. Try again.", RED),
                })
              }
            >
              Submit for review
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={priceLocked} onClick={openPrice}>
            Edit price and availability
          </Button>
          {approved && (
            <Button
              variant="secondary"
              size="sm"
              loading={pause.isPending || resume.isPending}
              onClick={() =>
                v.status === "paused"
                  ? resume.mutate(undefined, {
                      onSuccess: () => flash(`${plateWords(v)} is live again.`, "#57D69E"),
                      onError: () => flash("Couldn't put it back. Try again.", RED),
                    })
                  : pause.mutate(undefined, {
                      onSuccess: () => flash(`${plateWords(v)} is hidden from search.`, GREY),
                      onError: () => flash("Couldn't take it down. Try again.", RED),
                    })
              }
            >
              {v.status === "paused" ? "Put back on the market" : "Take listing down"}
            </Button>
          )}
          {canMessageReviewer(v.status) && (
            <Button variant="secondary" size="sm" onClick={() => setSheet("message")}>
              Message the reviewer
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            loading={duplicate.isPending}
            onClick={() =>
              duplicate.mutate(undefined, {
                onSuccess: (copy) => {
                  flash("Draft copied. Set its registration and details, then add its own documents.", "#6FC8F0");
                  navigate(`/vehicles/${copy.id}`);
                },
                onError: () => flash("Couldn't copy it. Try again.", RED),
              })
            }
          >
            Duplicate
          </Button>
          <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={() => setSheet("delete")}>
            Delete
          </Button>
        </div>
        {priceLocked && <p className="m-vh__muted">{LOCKED}</p>}
        {blockers.length > 0 && (
          <p className="m-vh__muted" role="status">
            To submit, add {blockers.join(", ")}.
          </p>
        )}
      </header>

      <div className="m-vh-body">
        <div className="m-vh-body__main">
          {v.reviewer_note && (
            <section className={`m-vh-note${v.reviewer_note_resolved ? " is-done" : ""}`} role={v.reviewer_note_resolved ? undefined : "alert"}>
              <span className="m-vh-card__label">{v.reviewer_note_resolved ? "Earlier note - answered" : "Note from the reviewer"}</span>
              <p>{v.reviewer_note}</p>
              {v.reviewer_note_meta && <span className="m-vh__muted">{v.reviewer_note_meta}</span>}
            </section>
          )}

          <section className="m-vh-card">
            <div className="m-vh-card__head">
              <h2 className="m-vh-card__title">Photos</h2>
              <span className="m-vh__muted">
                {v.photos.length} of {MAX_PHOTOS} - three needed
              </span>
            </div>
            <input
              ref={photoInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setAddingPhoto(true);
                  uploadPhoto.mutate(file, {
                    onError: (err) => flash(err instanceof ApiClientError ? err.message : "Couldn't upload that photo. Try again.", RED),
                    onSettled: () => setAddingPhoto(false),
                  });
                }
                e.target.value = "";
              }}
            />
            <div className="m-vh-photos">
              {v.photos.map((p) => (
                <PhotoTile
                  key={p.document_id}
                  photo={p}
                  canRemove={isDraft}
                  removing={removingPhotoId === p.document_id}
                  onRemove={() => {
                    setRemovingPhotoId(p.document_id);
                    removePhoto.mutate(p.document_id, {
                      onError: () => flash("Couldn't remove that photo. Try again.", RED),
                      onSettled: () => setRemovingPhotoId(null),
                    });
                  }}
                />
              ))}
              {v.photos.length < MAX_PHOTOS && (
                <button type="button" className="m-vh-photo m-vh-photo--add" onClick={addPhoto} disabled={addingPhoto}>
                  <Icon name="camera" size={20} />
                  <span>{addingPhoto ? "Uploading" : "Add a photo"}</span>
                </button>
              )}
            </div>
            <p className="m-vh__muted">Front three-quarter, interior and rear work best.</p>
          </section>

          <section className="m-vh-card">
            <div className="m-vh-card__head">
              <h2 className="m-vh-card__title">Documents</h2>
              <span className="m-vh__muted">{v.doc_count} of 3 uploaded</span>
            </div>
            {v.merchant_approved ? (
              <p className="m-vh-card__strip">Your business documents are on file. Each vehicle needs only these three.</p>
            ) : (
              OWNER_DOC_ORDER.map((kind) => <OwnerDocRow key={kind} kind={kind} info={v.owner_documents[kind]} />)
            )}
            {DOC_ORDER.map((kind) => (
              <DocRow
                key={kind}
                kind={kind}
                info={v.documents[kind]}
                vehicleStatus={v.status}
                uploading={uploadingDoc === kind}
                removing={removingDocId === v.documents[kind]?.document_id}
                onUpload={(file, expiresAt) => {
                  setUploadingDoc(kind);
                  uploadDoc.mutate(
                    { kind, file, expiresAt },
                    {
                      onSuccess: () =>
                        flash(isDraft ? `${DOC_LABELS[kind][0]} attached.` : `${DOC_LABELS[kind][0]} uploaded - waiting for review.`, "#6FC8F0"),
                      onError: (err) => flash(err instanceof ApiClientError ? err.message : "Couldn't upload that. Try again.", RED),
                      onSettled: () => setUploadingDoc(null),
                    },
                  );
                }}
                onRemove={(documentId) => {
                  setRemovingDocId(documentId);
                  removeDoc.mutate(documentId, {
                    onSuccess: () => flash(`${DOC_LABELS[kind][0]} removed.`, GREY),
                    onError: () => flash("Couldn't remove it. Try again.", RED),
                    onSettled: () => setRemovingDocId(null),
                  });
                }}
              />
            ))}
            <p className="m-vh__muted">Photos from your phone are fine, as long as every corner is readable.</p>
          </section>

          <section className="m-vh-card">
            <div className="m-vh-card__head">
              <h2 className="m-vh-card__title">Vehicle details</h2>
              {canEditDetails(v.status) ? (
                <Button variant="ghost" size="sm" onClick={() => setSheet("details")}>
                  Edit
                </Button>
              ) : (
                <span className="m-vh__muted">From the logbook</span>
              )}
            </div>
            <dl className="m-vh-spec">
              {specRows(v).map(([k, val]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{val}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <aside className="m-vh-body__side">
          <section className="m-vh-card">
            <div className="m-vh-card__head">
              <h2 className="m-vh-card__title">Price and availability</h2>
              <Button variant="ghost" size="sm" disabled={priceLocked} onClick={openPrice}>
                Edit
              </Button>
            </div>
            <dl className="m-vh-spec m-vh-spec--rows">
              {priceRows(v).map(([k, val]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd className="cr-money">{val}</dd>
                </div>
              ))}
            </dl>
          </section>

          {badge && (
            <section className="m-vh-card">
              <div className="m-vh-card__head">
                <h2 className="m-vh-card__title">{badge.title}</h2>
                {v.verification_badge === "active" && <StatusBadge tone="verified" label="Verified" />}
              </div>
              <p className="m-vh__muted">{badge.body}</p>
            </section>
          )}

          <section className="m-vh-card">
            <h2 className="m-vh-card__title">Review history</h2>
            {v.events.length === 0 ? (
              <p className="m-vh__muted">Nothing yet.</p>
            ) : (
              <ol className="m-vh-events">
                {events.map((e, i) => (
                  <li key={i}>
                    <span className="m-vh-events__label">{e.label}</span>
                    {e.body && <span className="m-vh__muted">{e.body}</span>}
                    <span className="m-vh-events__when">{when(e.occurred_at)}</span>
                  </li>
                ))}
              </ol>
            )}
            {v.events.length > 3 && (
              <Button variant="ghost" size="sm" onClick={() => setAllEvents((a) => !a)}>
                {allEvents ? "Show fewer" : `View all ${v.events.length}`}
              </Button>
            )}
          </section>

          <section className="m-vh-card">
            <h2 className="m-vh-card__title">Payouts go to</h2>
            <p className="m-vh-card__strong">
              {v.payout.method === "mpesa" ? "M-Pesa" : "Bank"} {payoutNumber ?? "-"}
            </p>
            <p className="m-vh__muted">{v.payout.account_name ?? "-"}</p>
          </section>
        </aside>
      </div>

      {sheet === "price" && <PriceSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === "details" && <DetailsSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === "message" && <MessageSheet v={v} onClose={() => setSheet(null)} />}
      {sheet === "delete" && <DeleteSheet v={v} onClose={() => setSheet(null)} onDeleted={() => navigate("/vehicles")} />}
    </div>
  );
}
