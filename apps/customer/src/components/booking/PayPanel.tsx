import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatKes, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { getMe } from "../../lib/auth-api.js";
import { bookingTitle, ownerName, type BookingDetail } from "../../lib/bookings-api.js";
import { getPaymentState, payForBooking, type PaymentState } from "../../lib/payments-api.js";
import { createKeyedAttempt, type KeyedAttempt } from "../../lib/keyed-attempt.js";
import { isTerminalFailure, paymentPollMs, payView, type PayView } from "../../lib/pay-state.js";
import { vehicleNoun } from "../../lib/vehicle-categories.js";
import { PAY_PHONE_ID, PayStage } from "./PayStage.js";

/**
 * The paying half of a booking (Phase 7 C3), replacing the trip page's
 * `PaymentCard`. Everything it shows comes from `GET /bookings/{id}/payment`
 * (polled while a prompt is live, and for a while after one ends so a late
 * callback still lands), so a reload mid-prompt picks up where it was
 * instead of offering a second charge.
 *
 * One attempt, one `Idempotency-Key` (`lib/keyed-attempt.ts`): a double
 * tap is one request. A prompt that times out, fails or is cancelled ends
 * the attempt, so "Try again" is a new one - on the same booking, never a
 * new booking. The amount is always `booking.total_due`.
 */
export function PayPanel({ booking }: { booking: BookingDetail }): JSX.Element {
  const qc = useQueryClient();
  const online = useOnline();
  const paymentKey = ["bookings", booking.id, "payment"] as const;

  const payment = useQuery({
    queryKey: paymentKey,
    queryFn: () => getPaymentState(booking.id),
    retry: false,
    refetchInterval: (query) => paymentPollMs(query.state.data, Date.now()),
    refetchOnWindowFocus: true,
  });
  // The prompt goes to the account's verified phone unless they change it.
  const me = useQuery({ queryKey: ["me"], queryFn: getMe, staleTime: 60_000, retry: false });

  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [phone, setPhone] = useState("");
  const [editing, setEditing] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);

  // Read inside the attempt's send, so a changed number is the one prompted.
  const phoneNow = useRef(phone);
  phoneNow.current = phone;
  const attempt = useRef<KeyedAttempt<unknown> | null>(null);
  attempt.current ??= createKeyedAttempt((key) => payForBooking(booking.id, phoneNow.current.trim(), key));

  const view: PayView = payView(payment.data, { sentAt, now, loadFailed: payment.isError });

  // Prefill once both reads are in: the number the last prompt went to,
  // else the account's verified phone. Neither: the field opens.
  const prefilled = useRef(false);
  const meSettled = me.isFetched || me.isError;
  useEffect(() => {
    if (prefilled.current || !payment.isFetched || !meSettled) return;
    prefilled.current = true;
    const known = payment.data?.phone ?? (me.data?.phone_verified ? me.data.phone : null) ?? "";
    if (known) setPhone(known);
    else setEditing(true);
  }, [payment.isFetched, payment.data?.phone, meSettled, me.data]);

  // "Sent" turns into "still waiting", and a live prompt flips to timed out
  // at its expiry, without waiting on a poll.
  useEffect(() => {
    if (view !== "sent" && view !== "waiting") return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [view]);

  // At the prompt's expiry, re-read once: the server decides timed out.
  const expiresAt = payment.data?.status === "pending" ? payment.data.expires_at : null;
  const askedAtExpiry = useRef<string | null>(null);
  useEffect(() => {
    if (!expiresAt || askedAtExpiry.current === expiresAt || now < Date.parse(expiresAt)) return;
    askedAtExpiry.current = expiresAt;
    void payment.refetch();
  }, [expiresAt, now, payment]);

  // Entering timed out, failed or cancelled ends the attempt (once), so the
  // next tap is a new prompt with a new key. Focus follows the status line
  // when the Pay button goes away.
  const prev = useRef<PayView>(view);
  useEffect(() => {
    const was = prev.current;
    prev.current = view;
    if (was === view) return;
    if (isTerminalFailure(view) && !isTerminalFailure(was)) attempt.current?.reset();
    // Only when the renter is in the panel (or nowhere): a poll landing
    // "paid" mustn't pull focus from a form elsewhere on the trip page.
    const el = statusRef.current;
    const active = document.activeElement;
    const inPanel = !active || active === document.body || !!el?.closest("section")?.contains(active);
    if ((view === "sent" || view === "paid") && was !== "loading" && inPanel) el?.focus();
  }, [view]);

  useEffect(() => {
    if (editing) document.getElementById(PAY_PHONE_ID)?.focus();
  }, [editing]);

  const refreshAll = () => void qc.invalidateQueries({ queryKey: ["bookings", booking.id] });

  const pay = async () => {
    setError(null);
    setPhoneError(null);
    if (!phone.trim()) {
      setEditing(true);
      setPhoneError("Enter the number the prompt should go to.");
      return;
    }
    setBusy(true);
    try {
      await attempt.current!.run();
      const t = Date.now();
      setSentAt(t);
      setNow(t);
      setEditing(false);
      // Show the prompt as live at once, so the old timed-out view can't
      // flash back under a second tap before the read lands.
      qc.setQueryData<PaymentState>(paymentKey, (p) => ({
        status: "pending",
        amount: p?.amount ?? booking.total_due,
        phone: phone.trim(),
        receipt: null,
        failure_reason: null,
        expires_at: null,
      }));
      void payment.refetch();
    } catch (e) {
      if (e instanceof ApiClientError) {
        if (e.code === "idempotency_in_progress") {
          // The first tap is still being sent: treat it as sent, unless
          // the read says no prompt went out.
          setSentAt(Date.now());
          const r = await payment.refetch();
          if (r.data?.status !== "pending" && r.data?.status !== "success") {
            setError("Couldn't confirm the prompt. Check your phone, then try again.");
          }
        } else if (e.code === "invalid_phone") {
          setPhoneError(e.message);
          setEditing(true);
        } else if (e.code === "already_paid" || e.code === "booking_not_payable" || e.code === "papers_not_cleared") {
          if (e.code !== "already_paid") setError(e.message);
          refreshAll();
        } else if (e.status >= 400 && e.status < 500 && e.status !== 429) {
          setError(e.message);
        } else {
          setError("Couldn't send the prompt. Nothing was charged. Try again.");
        }
      } else {
        setError("Couldn't send the prompt. Nothing was charged. Try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const v = booking.vehicle;
  const tips =
    booking.status === "requested"
      ? []
      : v
        ? [
            `Match the plate on the ${vehicleNoun(v.category)} to ${v.registration}.`,
            "Your pickup code comes by email.",
          ]
        : [
            `Your driver is ${booking.driver?.display_name ?? "named on this booking"}, from ${ownerName(booking)}.`,
            "Your driver reads you a 4-digit code. Enter it on this page to start.",
          ];

  return (
    <PayStage
      view={view}
      amountCents={booking.total_due.amount}
      bookingRef={booking.ref}
      summary={`${formatKes(booking.total_due.amount)} for ${bookingTitle(booking)}`}
      kicker={booking.status === "requested" ? "Paid. Waiting for the owner." : "Paid. You're booked."}
      receipt={payment.data?.receipt ?? null}
      tips={tips}
      phone={phone}
      editingPhone={editing}
      onPhone={setPhone}
      onEditPhone={() => setEditing(true)}
      phoneError={phoneError}
      onPay={() => void pay()}
      busy={busy}
      online={online}
      error={error}
      failureReason={payment.data?.failure_reason ?? null}
      onRetryLoad={() => void payment.refetch()}
      statusRef={statusRef}
    />
  );
}
