import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { getMe, logout } from "../lib/auth-api.js";
import { ApiClientError } from "../lib/api.js";
import { fetchAssistInfo, isAssistSession } from "../lib/assist.js";
import { leaveAssist } from "../lib/assist-exit.js";
import { setSession } from "../lib/auth.js";
import {
  loadDraftFromServer,
  saveDraft,
  submitDraft,
  syncDraftToServer,
  type OnboardingDraft,
} from "../lib/onboarding-draft.js";
import {
  afterTyping,
  canJumpTo,
  errorWords,
  loadFailure,
  ownerName,
  stepsFor,
  stepTitle,
  type DraftPatch,
  type SaveState,
} from "../lib/onboarding-view.js";
import { AssistBanner } from "../components/onboarding/AssistBanner.js";
import { OnboardingFrame } from "../components/onboarding/OnboardingFrame.js";
import { WhatYouOffer } from "../components/onboarding/steps/WhatYouOffer.js";
import { Drivers } from "../components/onboarding/steps/Drivers.js";
import { Premises } from "../components/onboarding/steps/Premises.js";
import { Selling } from "../components/onboarding/steps/Selling.js";
import { YourDetails } from "../components/onboarding/steps/YourDetails.js";
import { Vehicles } from "../components/onboarding/steps/Vehicles.js";
import { Documents } from "../components/onboarding/steps/Documents.js";
import { Review } from "../components/onboarding/steps/Review.js";
import { Done } from "../components/onboarding/steps/Done.js";
import {
  defaultCategory,
  fleetKind,
  initialOffers,
  isDriversOnlyChoice,
  isGarageOnlyChoice,
  isSellsOnlyChoice,
  lockedOffers,
  rememberPickedOffers,
  type Offer,
} from "../lib/onboarding-offer.js";
import { useLaunchState } from "../lib/launch.js";

/**
 * Merchant onboarding wizard. The frame (top bar, stepper, assist banner,
 * footer), step 1 and the three short step-3 screens are on v2 since
 * Phase 7 M10b1, Your details since M10b2, the vehicle step since M10c1,
 * Documents, Review and Done since M10c2.
 *
 * Progress lives server-side (apps/api/src/modules/merchant) so it resumes
 * on any device - GET /merchant/onboarding on mount, a PATCH at each
 * commit point (a step change, pagehide or a hidden tab, submit), and real
 * endpoints for vehicles/documents called directly from their step
 * components. localStorage is still written on every change as a
 * same-device offline-typing buffer only - see lib/onboarding-draft.ts's
 * file header. No new calls in M10b: under assist every call here is on
 * the assist allowlist (`apps/api/src/lib/assist.ts`).
 *
 * States: skeleton (and the slow bar) while the draft loads; an error with
 * Try again when it fails (v1 stayed blank); under assist a 401 or 409
 * `onboarding_submitted` on the load or a commit means the session is
 * over: "This assist session has ended" stays until Close, which leaves
 * for `/assist?ended=1`. Offline, a neutral line; Log out and Exit stay
 * enabled.
 */
export function Onboarding(): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const assist = isAssistSession();
  const online = useOnline();
  const {
    data: initialDraft,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["onboarding"],
    queryFn: loadDraftFromServer,
  });
  const [draft, setDraft] = useState<OnboardingDraft | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [leaving, setLeaving] = useState(false);
  // An assist session the server ended mid-way (401 or 409 on a commit).
  const [ended, setEnded] = useState(false);
  // Only the latest commit, with no typing after it, may say "Saved".
  const commitSeq = useRef(0);
  // What the merchant offers: derived from the draft, never stored
  // server-side (only Driving alone becomes `drivers_only`, and Garage
  // services alone `garage_only`).
  const [offers, setOffers] = useState<Offer[]>([]);
  // Garage and parts aren't offered while the launch switch has them off (R2).
  const { services: launch, ready: launchReady } = useLaunchState();
  const closed = useMemo(
    () => new Set<Offer>([...(launch.garage ? [] : ["garage" as const]), ...(launch.parts ? [] : ["parts" as const])]),
    [launch.garage, launch.parts],
  );
  const fleet = draft ? fleetKind(draft, offers) : "vehicles";
  usePageTitle(stepTitle(draft, fleet));
  const slow = useSlow(!draft && !isError);
  const resuming = useRef(false);
  const emailFetched = useRef(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);

  useEffect(() => {
    // Wait for the switch too, or a valid `?offer=garage` would be dropped
    // as closed before `GET /launch` answers.
    if (initialDraft && !draft && launchReady) {
      resuming.current = initialDraft.step > 1 || initialDraft.vehicles.length > 0;
      setOffers(initialOffers(initialDraft, closed));
      setDraft(initialDraft);
    }
  }, [initialDraft, draft, closed, launchReady]);

  // Fetch the account email once...
  useEffect(() => {
    if (emailFetched.current) return;
    emailFetched.current = true;
    // An assist token (PR AG3) can't call /me; the onboarding state carries
    // the email for it instead.
    const lookup = assist ? fetchAssistInfo().then((i) => i.account_email) : getMe().then((me) => me.email);
    lookup
      .then((email) => setAccountEmail(email ?? null))
      .catch(() => {
        // Onboarding still works without it - the email field just stays
        // "Loading" rather than blocking the whole wizard on a /me failure.
      });
  }, [assist]);

  // ...and stamp it onto the draft whenever both are ready. Kept separate
  // because /me usually resolves before `draft` exists, and re-applied if a
  // draft reload from the server (which carries no email) wipes it.
  useEffect(() => {
    if (accountEmail && draft && draft.email !== accountEmail) {
      setDraft((d) => (d ? { ...d, email: accountEmail } : d));
    }
  }, [accountEmail, draft]);

  /**
   * Local-only: merges into the in-memory draft (and, via the effect below,
   * the localStorage offline-typing buffer) so typing feels instant. Does
   * NOT talk to the server - that only happens at a deliberate commit point
   * (moving to another step, or submitting), via `commitAndSync` below, so
   * a field never depends on a debounce window firing before the merchant
   * navigates away.
   */
  function patch(p: DraftPatch) {
    // Typing makes any commit in flight stale: it never says "Saved".
    commitSeq.current++;
    setSave(afterTyping);
    // The updater form reads the latest draft, so a patch built after an
    // await (an upload finishing) never rebuilds from a stale one.
    setDraft((d) => (d ? { ...d, ...(typeof p === "function" ? p(d) : p) } : d));
  }

  useEffect(() => {
    if (!draft) return;
    saveDraft(draft);
    // Keep the shared query cache mirroring the live draft. Without this,
    // ["onboarding"] stays frozen at whatever `initialDraft` looked like on
    // this component's first mount - so RequireOnboarding (which shares the
    // same cache key) sees a stale, pre-submission snapshot the instant it
    // mounts, redirects back to /onboarding, and a fresh Onboarding mount
    // then rehydrates its own `draft` from that same stale entry, making
    // real progress (submission, uploaded documents) look "lost".
    queryClient.setQueryData(["onboarding"], draft);
  }, [draft, queryClient]);

  // Progress commits when the merchant moves between steps. That leaves one
  // gap: filling in a step and then closing the tab or reloading without
  // pressing Continue. Committing on pagehide/hidden closes it, and unlike
  // beforeunload these actually fire on mobile and on tab-close. `draftRef`
  // keeps the listener reading current state without re-subscribing on
  // every keystroke.
  const draftRef = useRef<OnboardingDraft | null>(null);
  draftRef.current = draft;

  useEffect(() => {
    function commitInFlight() {
      const current = draftRef.current;
      if (current) void syncDraftToServer(current).catch(() => {});
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") commitInFlight();
    }
    window.addEventListener("pagehide", commitInFlight);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", commitInFlight);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  /** Merges `p` into the draft and sends the *whole* resulting draft to the server in one shot. */
  function commitAndSync(p: Partial<OnboardingDraft>) {
    if (!draft) return;
    const merged = { ...draft, ...p };
    const seq = ++commitSeq.current;
    setSave("saving");
    setDraft(merged);
    void syncDraftToServer(merged)
      .then(() => {
        if (seq === commitSeq.current) setSave("saved");
      })
      .catch((err: unknown) => {
        // Under assist a 401 (the hour is up) or 409 `onboarding_submitted`
        // means the session is over: show the ended state.
        if (loadFailure(err, assist) === "assist-ended") {
          setEnded(true);
          return;
        }
        // The local/offline buffer already has this change - the next
        // commit point (another step change, or submit) tries again with
        // whatever's current at that time. A newer commit that saved
        // already holds this one's change.
        setSave((s) => (s === "saved" ? s : "failed"));
      });
  }

  function goStep(n: number, extra: Partial<OnboardingDraft> = {}) {
    commitAndSync({ ...extra, step: n, maxStepReached: Math.max(draft?.maxStepReached ?? n, n) });
    window.scrollTo({ top: 0 });
  }

  function pickOffers(next: Offer[]) {
    setOffers(next);
    rememberPickedOffers(next);
  }

  /** Leaving step 1: Driving alone or Garage services alone (and no vehicle yet) are the choices the server hears about. */
  function continueFromOffer() {
    if (!draft) return;
    const driversOnly = isDriversOnlyChoice(offers) && draft.vehicles.length === 0;
    const garageOnly = isGarageOnlyChoice(offers) && draft.vehicles.length === 0;
    const sellsOnly = isSellsOnlyChoice(offers) && draft.vehicles.length === 0;
    goStep(2, { driversOnly, garageOnly, sellsOnly });
  }

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!draft) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Review's terms-accepted toggle (and anything else touched on this
      // last step) has no later "continue" to piggyback a sync onto - this
      // is the final commit point before the real submit endpoint reads
      // the merchant row, so send it first.
      await syncDraftToServer(draft);
      const next = await submitDraft();
      setDraft(next);
      if (next.driversOnly && next.vehicles.length === 0) {
        // Nothing to list but drivers: straight on to adding the first one.
        // The cache is set first so RequireOnboarding sees "submitted".
        queryClient.setQueryData(["onboarding"], next);
        navigate("/drivers/new", { replace: true });
        return;
      }
      if (next.sellsOnly && !next.garageOnly && next.vehicles.length === 0) {
        // Selling cars only: straight on to listing the first car (Phase 6 CS1).
        queryClient.setQueryData(["onboarding"], next);
        navigate("/sales/new", { replace: true });
        return;
      }
      if (next.garageOnly && next.vehicles.length === 0) {
        // Garage services or spare parts only: straight on to adding the premises.
        queryClient.setQueryData(["onboarding"], next);
        const partsOnly = offers.includes("parts") && !offers.includes("garage");
        navigate(partsOnly ? "/premises/new?kind=parts" : "/premises/new", { replace: true });
        return;
      }
      window.scrollTo({ top: 0 });
    } catch (err) {
      // The wizard's own client-side gates should normally prevent this -
      // this is the honest backstop when the server disagrees.
      if (err instanceof ApiClientError && err.code === "email_not_verified") {
        // PR H6: Review's "Verify your email" card is the step, not a banner.
        setDraft((d) => (d ? { ...d, emailVerified: false } : d));
        // The card comes back; the alert says why the submit stopped.
        setSubmitError("Verify your email first.");
        window.scrollTo({ top: 0 });
        return;
      }
      // The API's words for an explained 4xx (the 422 says what is missing), else a friendly line.
      setSubmitError(errorWords(err, "Couldn't submit. Check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  function handleAddAnother() {
    commitAndSync({ submitted: false, step: 3, screen: "fleet", editingVehicleId: null });
  }

  /** An agent's assist ends (server, this device's draft, the tab's token) and lands on `/assist?ended=1`. */
  async function exitAssist(end: boolean) {
    await leaveAssist({ end });
    navigate("/assist?ended=1", { replace: true });
  }

  async function handleLeave() {
    setLeaving(true);
    if (assist) {
      await exitAssist(true);
      return;
    }
    try {
      await logout();
    } catch {
      // The progress is already server-side - a failed revoke call still
      // shouldn't trap someone on this screen, so sign them out locally
      // regardless.
    }
    setSession(null);
    navigate("/sign-in", { replace: true });
  }

  const offline = !online ? (
    <p className="m-ob__offline" role="status">
      You&rsquo;re offline.
    </p>
  ) : null;

  // The server ended this assist (on load or on a commit). The message
  // stays until the agent presses Close, which leaves for /assist?ended=1.
  if (ended || (!draft && isError && loadFailure(error, assist) === "assist-ended")) {
    return (
      <OnboardingFrame
        save="idle"
        assist={assist}
        leaving={leaving}
        onLeave={() => void handleLeave()}
        steps={null}
        current={0}
        reached={0}
        onStep={() => {}}
      >
        <EmptyState
          title="This assist session has ended"
          action={
            <Button variant="secondary" onClick={() => void exitAssist(false)}>
              Close
            </Button>
          }
        >
          The owner has sent it for review, the owner ended your access, or the hour is up.
        </EmptyState>
      </OnboardingFrame>
    );
  }

  if (!draft) {
    let body: JSX.Element;
    if (isError && !online) {
      body = <OfflineState onRetry={() => void refetch()} />;
    } else if (isError) {
      body = <ErrorState title="Your onboarding didn't load" onRetry={() => void refetch()} />;
    } else {
      body = (
        <div className="m-ob__loading" aria-busy="true">
          {slow && <SlowBar />}
          <Skeleton w="40%" h={14} />
          <Skeleton w="70%" h={34} />
          <Skeleton h={18} />
          <Skeleton h={120} r={12} />
          <Skeleton h={120} r={12} />
        </div>
      );
    }
    return (
      <OnboardingFrame
        save="idle"
        assist={assist}
        leaving={leaving}
        onLeave={() => void handleLeave()}
        steps={null}
        current={0}
        reached={0}
        onStep={() => {}}
        notices={isError && !online ? null : offline}
      >
        {body}
      </OnboardingFrame>
    );
  }

  return (
    <OnboardingFrame
      save={save}
      assist={assist}
      leaving={leaving}
      onLeave={() => void handleLeave()}
      steps={draft.submitted ? null : stepsFor(fleet)}
      current={draft.step - 1}
      reached={Math.max(draft.maxStepReached, draft.step) - 1}
      onStep={(i) => {
        if (canJumpTo(i + 1, draft)) goStep(i + 1);
      }}
      notices={
        <>
          {offline}
          {!draft.submitted && <AssistBanner ownerName={ownerName(draft)} assist={assist} onExit={() => exitAssist(true)} />}
        </>
      }
    >
      {draft.submitted ? (
        <Done draft={draft} offers={offers} onAddAnother={handleAddAnother} />
      ) : draft.step === 1 ? (
        <WhatYouOffer
          offers={offers}
          locked={lockedOffers(draft)}
          closed={closed}
          resuming={resuming.current}
          onChange={pickOffers}
          onContinue={continueFromOffer}
        />
      ) : draft.step === 2 ? (
        <YourDetails
          draft={draft}
          fleet={fleet}
          assist={assist}
          online={online}
          onChange={patch}
          onBack={() => goStep(1)}
          onContinue={() => goStep(3)}
        />
      ) : draft.step === 3 && fleet === "drivers" ? (
        <Drivers onBack={() => goStep(2)} onContinue={() => goStep(4)} />
      ) : draft.step === 3 && fleet === "sales" ? (
        <Selling onBack={() => goStep(2)} onContinue={() => goStep(4)} />
      ) : draft.step === 3 && fleet === "premises" ? (
        <Premises onBack={() => goStep(2)} onContinue={() => goStep(4)} />
      ) : draft.step === 3 ? (
        <Vehicles
          draft={draft}
          fleet={fleet}
          newVehicleType={defaultCategory(offers)}
          assist={assist}
          online={online}
          onChange={patch}
          onBack={() => goStep(2)}
          onContinue={() => goStep(4)}
        />
      ) : draft.step === 4 ? (
        <Documents
          draft={draft}
          fleet={fleet}
          assist={assist}
          online={online}
          onChange={patch}
          onBack={() => goStep(3)}
          onContinue={() => goStep(5)}
        />
      ) : (
        <Review
          draft={draft}
          fleet={fleet}
          assist={assist}
          online={online}
          submitting={submitting}
          submitError={submitError}
          onChange={patch}
          onEditStep={goStep}
          onBack={() => goStep(4)}
          onSubmit={() => void handleSubmit()}
        />
      )}
    </OnboardingFrame>
  );
}
