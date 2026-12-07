import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CodeInput } from "@cral/ui";
import { usePageTitle } from "../lib/use-page-title.js";
import {
  acceptQuote,
  bookingTitle,
  cancelMyBooking,
  enterDriverCode,
  getMyBooking,
  ownerName,
  type BookingDetail,
  type HandoverStatus,
} from "../lib/bookings-api.js";
import { getPaymentState } from "../lib/payments-api.js";
import { ErrorState, EmptyState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useSlow } from "../lib/use-slow.js";
import { detailState } from "../lib/listing-detail.js";
import { PayPanel } from "../components/booking/PayPanel.js";
import { TripRoad } from "../components/booking/TripRoad.js";
import { formatMoney, photoSrc } from "../lib/catalog-api.js";
import {
  VEHICLE_CATEGORY_LABEL,
  crewNote,
  formatPayload,
  isCarCategory,
  listingBase,
  vehicleNoun,
} from "../lib/vehicle-categories.js";
import { ApiClientError } from "../lib/api.js";
import { PapersBeingChecked } from "../components/hire/RenterPapers.js";

/**
 * `/bookings/:id` - **the home of a booking once it exists**, and the whole
 * reason a renter can now close the tab, come back from an SMS, or just
 * hit refresh without losing their place (2026-09-19).
 *
 * Every stage after the request lives here and is derived from server
 * state on each load, never from React state a reload would discard:
 * `requested` waits on the owner with a live countdown, `confirmed` is
 * where the M-Pesa prompt is sent and re-sent, and a paid booking shows
 * its receipt. The notification a renter gets when an owner accepts links
 * straight here, so "your booking was approved" lands somewhere they can
 * actually act.
 *
 * Still true from C8: the handover section shows a code's *state*, never
 * the code (only its hash exists server-side; the real one goes out by
 * email), and there is no deposit line anywhere - there is no deposit
 * (owner's call 2026-09-11).
 */

const HANDOVER_STATE_COPY: Record<HandoverStatus["state"], string> = {
  otp_sent: "sent to your email",
  otp_verified: "code confirmed",
  condition_logged: "condition logged",
  confirmed: "confirmed",
  completed: "done",
  expired: "expired - ask the owner to send a new one",
  failed: "too many wrong attempts - ask the owner to send a new one",
};

function HandoverCard({ handovers }: { handovers: HandoverStatus[] }): JSX.Element | null {
  if (handovers.length === 0) return null;
  // Newest first, per booking - at most one pickup and one return in this
  // reduced handover protocol (see CLAUDE.md's own note on that).
  const latestByKind = new Map<HandoverStatus["kind"], HandoverStatus>();
  for (const h of handovers) if (!latestByKind.has(h.kind)) latestByKind.set(h.kind, h);

  return (
    <div
      style={{
        background: "#FFFFFF",
        border: "1px solid #E4E7EC",
        borderRadius: 12,
        padding: "clamp(18px,2.4vw,24px)",
        marginBottom: 16,
        display: "grid",
        gap: 10,
      }}
    >
      <div style={{ font: "600 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
        Handover
      </div>
      {(["pickup", "return"] as const).map((kind) => {
        const h = latestByKind.get(kind);
        if (!h) return null;
        const isOpen = h.state === "otp_sent";
        // A driver-only job's code went to the driver (DR4): they read it
        // to the renter, who enters it in DriverCodeCard above.
        const fromDriver = h.code_holder === "driver";
        const copy = fromDriver
          ? h.state === "otp_sent"
            ? "your driver has it - enter it above when you meet"
            : h.state === "failed"
              ? "too many wrong attempts - ask the owner to start the handover"
              : HANDOVER_STATE_COPY[h.state]
          : isOpen && h.masked_destination
            ? `Sent to ${h.masked_destination} - read it to the merchant`
            : HANDOVER_STATE_COPY[h.state];
        return (
          <div key={kind} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <span style={{ font: "400 13.5px/1.4 'Instrument Sans',sans-serif", color: "#5A6373" }}>
              {kind === "pickup" ? "Pickup code" : "Return code"}
            </span>
            <span style={{ font: "500 13.5px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A", textAlign: "right" }}>
              {copy}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const CARD = {
  background: "#FFFFFF",
  border: "1px solid #E4E7EC",
  borderRadius: 12,
  padding: "clamp(18px,2.4vw,24px)",
  marginBottom: 16,
} as const;

function Pill({ tone, children }: { tone: "amber" | "green" | "blue" | "red"; children: string }): JSX.Element {
  const tones = {
    amber: { bg: "#FFF3D6", border: "#F0D089", fg: "#8A5200" },
    green: { bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
    blue: { bg: "#EDEFFC", border: "#DCE1FA", fg: "#0F23A8" },
    red: { bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  }[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 9,
        padding: "6px 13px",
        background: tones.bg,
        border: "1px solid " + tones.border,
        borderRadius: 999,
        font: "600 12px/1.4 'Instrument Sans',sans-serif",
        color: tones.fg,
        marginBottom: 14,
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: 999, background: tones.fg }} />
      {children}
    </span>
  );
}

function Countdown({ dueAt }: { dueAt: string }): JSX.Element {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(dueAt).getTime() - now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <span style={{ fontVariantNumeric: "tabular-nums" }}>
      {pad(Math.floor(left / 3_600_000))}:{pad(Math.floor((left % 3_600_000) / 60_000))}:
      {pad(Math.floor((left % 60_000) / 1000))}
    </span>
  );
}

/** Waiting on the owner - the stage a request sits in for up to twelve hours. */
function WaitingCard({ booking }: { booking: BookingDetail }): JSX.Element {
  const ownerFirst = ownerName(booking).split(" ")[0] ?? "the owner";
  return (
    <div style={CARD}>
      <Pill tone="amber">{"Waiting for " + ownerFirst}</Pill>
      <div
        style={{
          font: "700 19px/1.25 Archivo,sans-serif",
          fontVariationSettings: "'wdth' 108",
          color: "#0B0F1A",
          marginBottom: 6,
        }}
      >
        Request sent. The clock is on the owner now.
      </div>
      <p style={{ margin: "0 0 16px", font: "400 14px/1.6 'Instrument Sans',sans-serif", color: "#5A6373" }}>
        {/*
         * True again since 2026-09-21: the owner answers before any money
         * moves, so a waiting renter has paid nothing.
         */}
        This page moves on by itself the moment {ownerFirst} answers - and we&apos;ll text and
        email you too. Nothing has been charged, and nothing will be until they accept.
      </p>
      {booking.response_due_at && (
        <div style={{ padding: "14px 16px", background: "#F8F9FB", borderRadius: 8 }}>
          <div
            style={{
              font: "500 10px/1 'IBM Plex Mono',monospace",
              letterSpacing: ".1em",
              color: "#9AA2B0",
              marginBottom: 7,
            }}
          >
            REQUEST LAPSES IN
          </div>
          <div style={{ font: "600 22px/1 'IBM Plex Mono',monospace", color: "#0B0F1A" }}>
            <Countdown dueAt={booking.response_due_at} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A quoted booking before it is confirmed (PR T3). `quote_requested`:
 * the owner has the route and load and owes a price. `quoted`: the price
 * is in, held until `expires_at`, and accepting it is what confirms the
 * booking - the payment card takes over from there. "No thanks" is the
 * ordinary withdraw below. Not from a canvas file (none has a quote
 * screen); built in `WaitingCard`'s own idiom.
 */
function QuoteCard({ booking, onAccepted }: { booking: BookingDetail; onAccepted: () => Promise<void> }): JSX.Element {
  const ownerFirst = ownerName(booking).split(" ")[0] ?? "the owner";
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (booking.status === "quote_requested" || !booking.quote) {
    return (
      <div style={CARD}>
        <Pill tone="amber">{"Waiting for " + ownerFirst + "'s price"}</Pill>
        <div style={{ font: "700 19px/1.25 Archivo,sans-serif", fontVariationSettings: "'wdth' 108", color: "#0B0F1A", marginBottom: 6 }}>
          Request sent. {ownerFirst} is pricing it.
        </div>
        <p style={{ margin: "0 0 16px", font: "400 14px/1.6 'Instrument Sans',sans-serif", color: "#5A6373" }}>
          They can see your route and load, and they&apos;ll send you one price for the job. We&apos;ll text and email you
          when it&apos;s in. Nothing is charged unless you accept it.
        </p>
        {booking.response_due_at && (
          <div style={{ padding: "14px 16px", background: "#F8F9FB", borderRadius: 8 }}>
            <div style={{ font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".1em", color: "#9AA2B0", marginBottom: 7 }}>
              REQUEST LAPSES IN
            </div>
            <div style={{ font: "600 22px/1 'IBM Plex Mono',monospace", color: "#0B0F1A" }}>
              <Countdown dueAt={booking.response_due_at} />
            </div>
          </div>
        )}
      </div>
    );
  }

  const accept = async () => {
    setError(null);
    setAccepting(true);
    try {
      await acceptQuote(booking.id);
      await onAccepted();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Couldn't accept that. Try again.");
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div style={CARD}>
      <Pill tone="amber">{ownerFirst + "'s price"}</Pill>
      <div style={{ font: "700 26px/1.15 Archivo,sans-serif", fontVariationSettings: "'wdth' 108", color: "#0B0F1A", marginBottom: 6 }}>
        {formatMoney(booking.quote.amount)}
      </div>
      <p style={{ margin: "0 0 14px", font: "400 14px/1.6 'Instrument Sans',sans-serif", color: "#5A6373" }}>
        {booking.quote.note ? `"${booking.quote.note}" ` : ""}
        Accept it to book, then pay by M-Pesa to lock it in.
      </p>
      {booking.quote.expires_at && (
        <div style={{ padding: "14px 16px", background: "#F8F9FB", borderRadius: 8, marginBottom: 14 }}>
          <div style={{ font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".1em", color: "#9AA2B0", marginBottom: 7 }}>
            PRICE HELD FOR
          </div>
          <div style={{ font: "600 22px/1 'IBM Plex Mono',monospace", color: "#0B0F1A" }}>
            <Countdown dueAt={booking.quote.expires_at} />
          </div>
        </div>
      )}
      {error && (
        <p style={{ margin: "0 0 12px", font: "500 13px/1.5 'Instrument Sans',sans-serif", color: "#A50E22" }}>{error}</p>
      )}
      <button
        type="button"
        onClick={accept}
        disabled={accepting}
        style={{
          width: "100%",
          height: 48,
          background: "#0F23A8",
          color: "#FFFFFF",
          border: "none",
          borderRadius: 8,
          font: "600 15px/1 'Instrument Sans',sans-serif",
          cursor: accepting ? "default" : "pointer",
          opacity: accepting ? 0.7 : 1,
        }}
      >
        {accepting ? "Accepting…" : "Accept and pay"}
      </button>
    </div>
  );
}

/**
 * A driver-only job starts from the renter's side (DR4). Once it is paid,
 * the driver is texted a 4-digit code; when they meet, the driver reads it
 * out and the renter types it here. That proves the driver is the one
 * CRAL booked, and the owner's login isn't needed at the roadside. The
 * code itself never reaches this page - only whether one is waiting.
 */
function DriverCodeCard({ booking, onStarted }: { booking: BookingDetail; onStarted: () => Promise<void> }): JSX.Element | null {
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickup = booking.handovers.find((h) => h.kind === "pickup");
  if (!pickup || pickup.code_holder !== "driver") return null;
  if (pickup.state !== "otp_sent" && pickup.state !== "failed") return null;
  const driverFirst = booking.driver?.display_name.split(" ")[0] ?? "your driver";

  if (pickup.state === "failed") {
    return (
      <div style={CARD}>
        <Pill tone="red">Code locked</Pill>
        <div style={{ font: "700 19px/1.25 Archivo,sans-serif", fontVariationSettings: "'wdth' 108", color: "#0B0F1A", marginBottom: 6 }}>
          Too many wrong codes.
        </div>
        <p style={{ margin: 0, font: "400 14px/1.6 'Instrument Sans',sans-serif", color: "#5A6373" }}>
          For your safety the code no longer works. Ask {ownerName(booking)} to start the handover from their CRAL
          account - they&apos;ll email you a new code to read to them.
        </p>
      </div>
    );
  }

  const send = async (value: string) => {
    setError(null);
    if (!/^\d{4}$/.test(value)) {
      setError(`Enter the 4-digit code ${driverFirst} reads out.`);
      return;
    }
    setSending(true);
    try {
      await enterDriverCode(booking.id, value);
      await onStarted();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Couldn't check that code. Try again.");
      setCode("");
      // A wrong code may have spent the last try - show where it stands.
      await onStarted();
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={CARD}>
      <Pill tone="blue">Start the job</Pill>
      <div style={{ font: "700 19px/1.25 Archivo,sans-serif", fontVariationSettings: "'wdth' 108", color: "#0B0F1A", marginBottom: 6 }}>
        Meet {driverFirst}, then enter their code.
      </div>
      <p style={{ margin: "0 0 16px", font: "400 14px/1.6 'Instrument Sans',sans-serif", color: "#5A6373" }}>
        We texted {driverFirst} a 4-digit code. Ask them to read it to you, and type it here. A right code shows
        they&apos;re the driver CRAL booked, and the job starts.
      </p>
      <label htmlFor="driver-code" style={{ display: "block", font: "500 13px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 8 }}>
        {driverFirst}&apos;s code
      </label>
      <div style={{ marginBottom: 14 }}>
        <CodeInput
          id="driver-code"
          label={`${driverFirst}'s code`}
          length={4}
          value={code}
          onChange={setCode}
          onComplete={(value) => void send(value)}
          disabled={sending}
          invalid={!!error}
        />
      </div>
      {error && (
        <p role="alert" style={{ margin: "0 0 12px", font: "500 13px/1.5 'Instrument Sans',sans-serif", color: "#A50E22" }}>
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void send(code)}
        disabled={sending}
        style={{
          width: "100%",
          height: 48,
          background: "#0F23A8",
          color: "#FFFFFF",
          border: "none",
          borderRadius: 8,
          font: "600 15px/1 'Instrument Sans',sans-serif",
          cursor: sending ? "default" : "pointer",
          opacity: sending ? 0.7 : 1,
        }}
      >
        {sending ? "Checking…" : "Start the job"}
      </button>
    </div>
  );
}

export function TripDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  /**
   * Polled while the booking is waiting on the owner, so the renter never
   * has to leave or reload this page to find out they were accepted - the
   * screen advances to the next step on its own the moment the owner
   * answers. Polling stops as soon as there is nothing left to wait for.
   */
  const online = useOnline();
  const bq = useQuery({
    queryKey: ["bookings", id],
    queryFn: () => getMyBooking(id!),
    enabled: !!id,
    retry: false,
    // Quote requests and sent quotes wait on someone too (PR T3).
    // So does an accepted booking whose papers CRAL is still reading (H5):
    // the M-Pesa prompt opens on its own once they're cleared.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (["requested", "quote_requested", "quoted"].includes(data?.status ?? "")) return 8000;
      if (data?.status === "confirmed" && !data.documents.cleared) return 30000;
      // A paid driver-only job: the driver's code is texted from a queue,
      // so the "Start the job" card appears a few seconds after payment.
      if (
        data?.status === "confirmed" &&
        !data.vehicle &&
        data.driver &&
        !data.handovers.some((h) => h.code_holder === "driver")
      ) {
        return 10000;
      }
      return false;
    },
    // An answer that lands while the tab was in the background should be
    // on screen the moment they look at it again.
    refetchOnWindowFocus: true,
  });

  /**
   * Read at page level, not only inside `PayPanel`: the road and the
   * choice between "pay" and "wait" both turn on whether the money has
   * landed. Same query key the panel polls, so it is one request.
   */
  const { data: pagePayment } = useQuery({
    queryKey: ["bookings", id, "payment"],
    queryFn: () => getPaymentState(id!),
    enabled: !!id,
    retry: false,
  });

  const booking = bq.data;
  usePageTitle(booking ? booking.ref : "Trip");
  // Loading, offline, not found and error, the detail page's rules (C2).
  const screen = detailState({ hasData: !!booking, isPending: bq.isPending, fetchStatus: bq.fetchStatus, error: bq.error, online });
  const slow = useSlow(screen === "loading");

  if (screen !== "ready" || !booking) {
    const retry = () => void bq.refetch();
    return (
      <div style={{ maxWidth: 640, margin: "0 auto", padding: "40px 20px 60px" }} aria-busy={screen === "loading" || undefined}>
        {screen === "loading" ? (
          <>
            {slow && <SlowBar />}
            <Skeleton w="60%" h={30} />
            <Skeleton h={90} style={{ margin: "20px 0" }} />
            <Skeleton h={220} r={16} />
          </>
        ) : screen === "offline" ? (
          <OfflineState onRetry={retry} />
        ) : screen === "not-found" ? (
          <EmptyState
            title="That booking isn't here"
            action={
              <Link to="/bookings" className="cr-btn cr-btn--secondary cr-btn--md">
                <span className="cr-btn__face">
                  <span className="cr-btn__label">My bookings</span>
                </span>
              </Link>
            }
          />
        ) : (
          <ErrorState onRetry={retry} />
        )}
      </div>
    );
  }

  const paid = pagePayment?.status === "success";
  // Anything still waiting on an answer is a withdrawal; "no thanks" to a quote is one too (PR T3).
  const open = booking.status === "requested" || booking.status === "quote_requested" || booking.status === "quoted";
  const canCancel = open || booking.status === "confirmed";

  const cancel = async () => {
    setError(null);
    setCancelling(true);
    try {
      await cancelMyBooking(booking.id);
      await queryClient.invalidateQueries({ queryKey: ["bookings", id] });
      setConfirmingCancel(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Couldn't cancel that. Try again.");
    } finally {
      setCancelling(false);
    }
  };

  const card = {
    background: "#FFFFFF",
    border: "1px solid #E4E7EC",
    borderRadius: 12,
    padding: "clamp(18px,2.4vw,24px)",
  } as const;

  const dayLabel = (iso: string) =>
    new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "clamp(28px,4vw,44px) 20px clamp(50px,7vw,80px)" }}>
      <button
        type="button"
        onClick={() => navigate("/bookings")}
        style={{
          height: 34,
          padding: "0 12px 0 8px",
          background: "none",
          border: "none",
          font: "600 13px/1 'Instrument Sans',sans-serif",
          color: "#5A6373",
          cursor: "pointer",
          marginBottom: 14,
        }}
      >
        ← My bookings
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, flexWrap: "wrap", gap: 10 }}>
        <h1
          style={{
            margin: 0,
            font: "700 clamp(24px,3vw,30px)/1.15 Archivo,sans-serif",
            fontVariationSettings: "'wdth' 108",
            color: "#0B0F1A",
          }}
        >
          {bookingTitle(booking)}
        </h1>
        <span style={{ font: "500 13px/1 'IBM Plex Mono',monospace", color: "#838C9B" }}>{booking.ref}</span>
      </div>
      <p style={{ margin: "0 0 22px", font: "400 14px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" }}>
        {ownerName(booking)}
      </p>

      {booking.linked_booking && (
        <Link
          to={`/bookings/${booking.linked_booking.id}`}
          style={{
            display: "block",
            margin: "-10px 0 20px",
            padding: "12px 14px",
            background: "#F4F6FE",
            border: "1px solid #DCE1FA",
            borderRadius: 10,
            textDecoration: "none",
            font: "400 13.5px/1.5 'Instrument Sans',sans-serif",
            color: "#333B4A",
          }}
        >
          Booked together with {booking.linked_booking.ref} ({booking.vehicle ? "your driver" : "the car"}) - that
          one is accepted and paid on its own. <span style={{ color: "#0F23A8", fontWeight: 600 }}>Open it →</span>
        </Link>
      )}

      {/*
       * The booking as a road (Phase 7 C3): the same journey the request
       * started, now at its own URL so a reload cannot lose it.
       */}
      <TripRoad booking={booking} paid={paid} />

      {/*
       * Two columns, the same shape as `/book/:vehicleId`: what to do now
       * on the left, the car and its figures alongside. Continuing that
       * card is what makes this read as the next step of one journey
       * rather than a summary table bolted under the payment box.
       */}
      <div style={{ display: "flex", gap: "clamp(16px,2.4vw,26px)", alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 400px", minWidth: 300 }}>

      {/*
       * The owner answers first, then the renter pays (2026-09-21,
       * reversing 2026-09-20). So a `requested` booking only ever waits -
       * the API refuses to charge one - and the payment card appears when
       * the request is accepted. It stays on `active` because a prompt
       * that failed can still be retried after pickup.
       *
       * `requested && paid` is not reachable under this flow; it is still
       * handled because bookings paid under the old one exist.
       */}
      {booking.status === "requested" &&
        (paid ? <PayPanel booking={booking} /> : <WaitingCard booking={booking} />)}
      {/* While the owner decides, say early which papers are still being
          read - the renter can't pay until they're cleared (H5). */}
      {open && !booking.documents.cleared && (
        <PapersBeingChecked
          items={booking.documents.items}
          accepted={false}
          ownerName={ownerName(booking)}
          here={`/bookings/${booking.id}`}
        />
      )}
      {(booking.status === "quote_requested" || booking.status === "quoted") && (
        <QuoteCard
          booking={booking}
          onAccepted={async () => {
            await queryClient.invalidateQueries({ queryKey: ["bookings", id] });
          }}
        />
      )}
      {/* No Pay button until CRAL has cleared the papers this hire needs
          (H5) - the API refuses with `papers_not_cleared` anyway. A booking
          already paid still shows its receipt. */}
      {(booking.status === "confirmed" || booking.status === "active") &&
        (paid || booking.documents.cleared ? (
          <PayPanel booking={booking} />
        ) : (
          <PapersBeingChecked
            items={booking.documents.items}
            accepted
            ownerName={ownerName(booking)}
            here={`/bookings/${booking.id}`}
          />
        ))}

      {booking.status === "confirmed" && (
        <DriverCodeCard
          booking={booking}
          onStarted={async () => {
            await queryClient.invalidateQueries({ queryKey: ["bookings", id] });
          }}
        />
      )}

      <HandoverCard handovers={booking.handovers} />

      {booking.status === "declined" && booking.decline_reason_code && (
        <div style={{ ...card, marginBottom: 16 }}>
          <div style={{ font: "600 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 4 }}>
            The owner declined
          </div>
          <p style={{ margin: 0, font: "400 13.5px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" }}>
            {booking.decline_reason_code.replace(/_/g, " ")}
          </p>
        </div>
      )}

      {booking.cancel_reason && (
        <div style={{ ...card, marginBottom: 16 }}>
          <div style={{ font: "600 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 4 }}>
            Cancelled
          </div>
          <p style={{ margin: 0, font: "400 13.5px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" }}>
            {booking.cancel_reason}
          </p>
        </div>
      )}

      {error && (
        <div
          style={{
            marginBottom: 16,
            padding: "12px 14px",
            background: "#FDE7EA",
            border: "1px solid #F7BDC5",
            borderRadius: 8,
            font: "500 13px/1.5 'Instrument Sans',sans-serif",
            color: "#A50E22",
          }}
        >
          {error}
        </div>
      )}

      {!confirmingCancel && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {paid && (
            <>
              <Link
                to="/bookings"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  height: 44,
                  padding: "0 18px",
                  background: "#0F23A8",
                  color: "#FFFFFF",
                  borderRadius: 8,
                  font: "600 14px/1 'Instrument Sans',sans-serif",
                  textDecoration: "none",
                }}
              >
                All my bookings
              </Link>
              <Link
                to="/"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  height: 44,
                  padding: "0 18px",
                  background: "#FFFFFF",
                  color: "#333B4A",
                  border: "1px solid #E4E7EC",
                  borderRadius: 8,
                  font: "600 14px/1 'Instrument Sans',sans-serif",
                  textDecoration: "none",
                }}
              >
                Back to CRAL
              </Link>
            </>
          )}
          {canCancel && (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              style={{
                height: 44,
                padding: "0 18px",
                background: "#FFFFFF",
                color: "#A50E22",
                border: "1px solid #F7BDC5",
                borderRadius: 8,
                font: "600 14px/1 'Instrument Sans',sans-serif",
                cursor: "pointer",
              }}
            >
              {booking.status === "quoted" ? "No thanks" : open ? "Withdraw request" : "Cancel booking"}
            </button>
          )}
          {!paid && !canCancel && (
            <Link to={booking.vehicle ? listingBase(booking.vehicle.category) : "/drivers"} style={{ font: "600 14px/1.4 'Instrument Sans',sans-serif", color: "#0F23A8" }}>
              {booking.vehicle ? `Find another ${vehicleNoun(booking.vehicle.category)}` : "Find another driver"} →
            </Link>
          )}
        </div>
      )}

      {canCancel && confirmingCancel && (
        <div
          style={{
            ...card,
            borderColor: "#F7BDC5",
            background: "#FFFBFB",
          }}
        >
          <div style={{ font: "600 15px/1.35 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 6 }}>
            {booking.status === "quoted" ? "Turn down this price?" : open ? "Withdraw this request?" : "Cancel this booking?"}
          </div>
          <p style={{ margin: "0 0 16px", font: "400 13.5px/1.55 'Instrument Sans',sans-serif", color: "#5A6373" }}>
            {open
              ? "Nothing has been charged, so there's nothing to refund. The owner will no longer see this request."
              : paid
                ? `You'll be refunded in full - ${formatMoney(booking.total_due)} back to the number you paid with. The dates go back on offer for someone else.`
                : "Nothing has been charged, so there's nothing to refund. The dates go back on offer for someone else."}
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={cancel}
              disabled={cancelling}
              style={{
                height: 44,
                padding: "0 18px",
                background: "#A50E22",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 8,
                font: "600 14px/1 'Instrument Sans',sans-serif",
                cursor: cancelling ? "default" : "pointer",
                opacity: cancelling ? 0.7 : 1,
              }}
            >
              {cancelling
                ? "Cancelling…"
                : open
                  ? "Yes, withdraw it"
                  : "Yes, cancel it"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingCancel(false)}
              disabled={cancelling}
              style={{
                height: 44,
                padding: "0 18px",
                background: "#FFFFFF",
                color: "#5A6373",
                border: "1px solid #CDD2DA",
                borderRadius: 8,
                font: "600 14px/1 'Instrument Sans',sans-serif",
                cursor: cancelling ? "default" : "pointer",
              }}
            >
              No, keep it
            </button>
          </div>
        </div>
      )}
        </div>

        {/* ---- the car, alongside - continued from the booking page ---- */}
        <aside
          style={{
            flex: "0 0 300px",
            minWidth: 260,
            background: "#FFFFFF",
            border: "1px solid #E4E7EC",
            borderRadius: 12,
            padding: "clamp(18px,2.4vw,22px)",
            position: "sticky",
            top: 82,
          }}
        >
          <div
            style={{
              aspectRatio: "16 / 10",
              borderRadius: 10,
              background: "#F1F3F6",
              position: "relative",
              overflow: "hidden",
              marginBottom: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {booking.vehicle?.primary_photo_url ? (
              <img
                src={photoSrc(booking.vehicle.primary_photo_url)}
                alt={`${booking.vehicle.make} ${booking.vehicle.model}`}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center 75%",
                }}
              />
            ) : (
              <span
                style={{
                  font: "500 10px/1.5 'IBM Plex Mono',monospace",
                  letterSpacing: ".1em",
                  color: "#9AA2B0",
                }}
              >
                NO PHOTO YET
              </span>
            )}
          </div>
          <div style={{ font: "600 15px/1.35 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 4 }}>
            {bookingTitle(booking)}
          </div>
          {booking.vehicle ? (
            <>
              <div style={{ font: "500 12px/1.4 'IBM Plex Mono',monospace", color: "#838C9B", marginBottom: 8 }}>
                {booking.vehicle.registration} · {booking.vehicle.county ?? "Location on request"}
              </div>
              <div style={{ font: "400 12.5px/1.5 'Instrument Sans',sans-serif", color: "#5A6373", marginBottom: 16 }}>
                {/* Seats and gearbox describe a car only; a truck or machine
                    never shows them, and a machine comes "With operator" (PR H6). */}
                {[
                  VEHICLE_CATEGORY_LABEL[booking.vehicle.category] ?? booking.vehicle.category,
                  ...(isCarCategory(booking.vehicle.category)
                    ? [`${booking.vehicle.seats} seats`, booking.vehicle.transmission === "manual" ? "Manual" : "Auto"]
                    : []),
                  crewNote({
                    category: booking.vehicle.category,
                    chauffeured: Boolean(booking.driver) || booking.vehicle.chauffeured,
                  }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </>
          ) : (
            <div style={{ font: "400 12.5px/1.5 'Instrument Sans',sans-serif", color: "#5A6373", marginBottom: 16 }}>
              Driving your car{booking.hire_car_details ? `: ${booking.hire_car_details}` : ""} · drives for {ownerName(booking)}
            </div>
          )}

          <div style={{ display: "grid", gap: 9, paddingTop: 14, borderTop: "1px solid #F1F3F6" }}>
            <Row label="Status" value={booking.status.replace(/_/g, " ")} />
            <Row label="Pickup" value={dayLabel(booking.pickup_at)} />
            <Row label="Return" value={dayLabel(booking.dropoff_at)} />
            {booking.route ? (
              <>
                <Row label="From" value={`${booking.route.from}, ${booking.route.from_county}`} />
                <Row label="To" value={`${booking.route.to}, ${booking.route.to_county}`} />
              </>
            ) : (
              <Row label="Where" value={booking.pickup_location} />
            )}
            {booking.cargo && (
              <Row
                label="Load"
                value={booking.cargo.kg ? `${booking.cargo.description} · ${formatPayload(booking.cargo.kg)}` : booking.cargo.description}
              />
            )}
            {booking.note_from_hirer && <Row label="Your note" value={booking.note_from_hirer} />}
            {booking.driver_amount && <Row label="Driver" value={formatMoney(booking.driver_amount)} />}
            <div style={{ borderTop: "1px solid #F1F3F6", paddingTop: 9 }}>
              <Row
                bold
                label="Total"
                value={booking.status === "quote_requested" ? "Price on its way" : formatMoney(booking.total_due)}
              />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }): JSX.Element {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
      <span
        style={{
          font: bold ? "600 14px/1.4 'Instrument Sans',sans-serif" : "400 13.5px/1.4 'Instrument Sans',sans-serif",
          color: bold ? "#0B0F1A" : "#5A6373",
        }}
      >
        {label}
      </span>
      <span
        style={{
          font: bold ? "700 15px/1.4 Archivo,sans-serif" : "500 13.5px/1.4 'Instrument Sans',sans-serif",
          color: "#0B0F1A",
          textAlign: "right",
          maxWidth: "60%",
        }}
      >
        {value}
      </span>
    </div>
  );
}
