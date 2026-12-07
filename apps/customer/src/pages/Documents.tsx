import { useRef, useState, type ChangeEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, DateField, ErrorState, Icon, OfflineState, Skeleton, SlowBar, StatusBadge, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { safeNext } from "../lib/safe-next.js";
import { detailState } from "../lib/listing-detail.js";
import { getRenterDocuments, uploadRenterDocument, type RenterDocKind, type RenterVerification } from "../lib/documents-api.js";
import { PAPER_STATE } from "../components/hire/RenterPapers.js";
import "../components/account/account.css";

/**
 * `/documents` - the two papers a hire can need: the national ID always,
 * the driving licence only to drive yourself (H5). On v2 in Phase 7 C6;
 * not from a canvas file. Every state is the server's: "Being checked"
 * until a person at CRAL decides, never a made-up "cleared".
 *
 * Arriving mid-booking, `next` is the page that sent them here (followed
 * as a same-site path only, `safeNext`) and `needs` which papers that hire
 * wants.
 */

const LABELS: Record<RenterDocKind, { label: string; note: string }> = {
  national_id: { label: "National ID", note: "Both sides in one photo, or the clearer side." },
  driving_licence: { label: "Driving licence", note: "Only to drive yourself. The card, not a learner's permit." },
};
const KINDS: RenterDocKind[] = ["national_id", "driving_licence"];
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

const todayNairobi = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });

function DocRow({ kind, verification }: { kind: RenterDocKind; verification: RenterVerification }): JSX.Element {
  const meta = LABELS[kind];
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A licence upload carries its expiry; the API refuses one without it.
  const needsExpiry = kind === "driving_licence";
  const [expiry, setExpiry] = useState("");

  const doc = verification.documents.find((d) => d.kind === kind);
  const state = doc?.state ?? "missing";
  const badge = PAPER_STATE[state];

  const onPick = () => {
    if (needsExpiry && !expiry) {
      setError("Enter the expiry date on your licence first.");
      return;
    }
    setError(null);
    inputRef.current?.click();
  };
  const onChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      await uploadRenterDocument(kind, file, needsExpiry ? expiry : undefined);
      await queryClient.invalidateQueries({ queryKey: ["me", "documents"] });
    } catch {
      setError("That upload didn't go through. Try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <li className="cral-row">
      <div className="cral-row__top">
        <div className="cral-row__main">
          <h2 className="cral-row__title">{meta.label}</h2>
          <p className="cral-row__meta">{meta.note}</p>
        </div>
        <StatusBadge tone={badge.tone} label={badge.label} />
      </div>
      {state === "rejected" && doc?.review_note && <p className="cral-acct__error">{doc.review_note}</p>}
      {needsExpiry && <DateField label="Licence expiry date" min={todayNairobi()} value={expiry} onChange={(e) => setExpiry(e.target.value)} />}
      {error && (
        <p className="cral-acct__error" role="alert">
          {error}
        </p>
      )}
      <div className="cral-row__actions">
        <Button variant={state === "missing" ? "primary" : "secondary"} icon="camera" loading={uploading} disabled={uploading} onClick={onPick}>
          {state === "missing" ? "Upload" : "Replace"}
        </Button>
      </div>
      <input ref={inputRef} type="file" accept={ACCEPT} onChange={(e) => void onChange(e)} hidden />
    </li>
  );
}

export function Documents(): JSX.Element {
  usePageTitle("Your documents");
  const online = useOnline();
  const [params] = useSearchParams();
  const q = useQuery({ queryKey: ["me", "documents"], queryFn: getRenterDocuments });
  const verification = q.data?.verification;
  const screen = detailState({ hasData: !!verification, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");

  const next = safeNext(params.get("next"));
  // Which papers the booking that sent them here needs (H5); without `needs`, both.
  const needs = (params.get("needs") ?? "").split(",").filter((k): k is RenterDocKind => (KINDS as string[]).includes(k));
  const needed = needs.length > 0 ? needs : KINDS;
  // On file is enough to send the request; CRAL clearing them is what paying waits for.
  const onFile = (kind: RenterDocKind) => {
    const state = verification?.documents.find((d) => d.kind === kind)?.state ?? "missing";
    return state === "pending" || state === "ok";
  };
  const canResume = !!next && !!verification && needed.every(onFile);

  return (
    <div className="cral-acct">
      {next && (
        <div className="cral-acct__note">
          <span style={{ flex: "1 1 240px" }}>
            {canResume
              ? "That's everything this hire needs. Your booking is where you left it."
              : needed.length === 1
                ? "Add your ID, then go back to your booking. Nothing you typed is lost."
                : "Add these two, then go back to your booking. Nothing you typed is lost."}
          </span>
          <Link to={next} className={`cr-btn ${canResume ? "cr-btn--primary" : "cr-btn--secondary"} cr-btn--sm`}>
            <span className="cr-btn__face">
              <span className="cr-btn__label">{canResume ? "Continue your booking" : "Back to your booking"}</span>
              {canResume && <Icon name="arrow-right" size={18} />}
            </span>
          </Link>
        </div>
      )}

      <div>
        <h1 className="cr-title cral-acct__h">Your documents</h1>
        <p className="cral-acct__lede">
          Add them once. CRAL reads them, and every request after this one uses them. You pay for a hire once they're cleared.
        </p>
      </div>

      {screen === "ready" && verification ? (
        <ul className="cral-acct__list">
          {KINDS.map((k) => (
            <DocRow key={k} kind={k} verification={verification} />
          ))}
        </ul>
      ) : screen === "loading" ? (
        <div className="cral-acct__list" aria-busy="true">
          {slow && <SlowBar />}
          <Skeleton h={120} r={12} />
          <Skeleton h={160} r={12} />
        </div>
      ) : screen === "offline" ? (
        <OfflineState onRetry={() => void q.refetch()} />
      ) : (
        <ErrorState onRetry={() => void q.refetch()} />
      )}
    </div>
  );
}
