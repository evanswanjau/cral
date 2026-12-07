import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatKes } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { getMe } from "../../lib/auth-api.js";
import { payGarageOrder, type GarageOrder } from "../../lib/garage-api.js";
import { createKeyedAttempt, type KeyedAttempt } from "../../lib/keyed-attempt.js";
import { isTerminalFailure } from "../../lib/pay-state.js";
import type { GaragePayView } from "../../lib/garage-status.js";
import { PAY_PHONE_ID, PayStage } from "../booking/PayStage.js";
import "./garage.css";

/**
 * Paying CRAL for a garage job or a part order (Phase 7 C7a): the C3
 * `PayStage` money moment, driven by the order the API sent
 * (`garagePayView`). The amount is always `order.amount_due`. One attempt,
 * one Idempotency-Key (`lib/keyed-attempt.ts`): a double tap is one
 * prompt; a prompt that ends without money ends the attempt, so "Try
 * again" is a new one on the same order. The page owns `sentAt` and the
 * polling; nothing is due, nothing shows.
 */
export function OrderPay({
  order,
  view,
  online,
  onSent,
  onRefresh,
  blocked,
  onBusy,
}: {
  order: GarageOrder;
  view: GaragePayView;
  online: boolean;
  /** The prompt went out: the page marks the send time and re-reads (awaited). */
  onSent: () => Promise<unknown>;
  onRefresh: () => void;
  /** Another action on the order is in flight: no Pay meanwhile. */
  blocked: boolean;
  /** Tells the page a pay request is in flight, so Cancel and "changed my mind" wait. */
  onBusy: (busy: boolean) => void;
}): JSX.Element {
  const me = useQuery({ queryKey: ["me"], queryFn: getMe, staleTime: 60_000, retry: false });
  const [phone, setPhone] = useState("");
  const [editing, setEditing] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  // Focus the phone field only after the customer asked to change it,
  // never on load (it would skip the heading and scroll on a phone).
  const askedToEdit = useRef(false);
  const editPhone = () => {
    askedToEdit.current = true;
    setEditing(true);
  };

  const phoneNow = useRef(phone);
  phoneNow.current = phone;
  const attempt = useRef<KeyedAttempt<unknown> | null>(null);
  attempt.current ??= createKeyedAttempt((key) => payGarageOrder(order.id, phoneNow.current.trim(), key));

  // The prompt goes to the account's verified phone unless they change it.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !(me.isFetched || me.isError)) return;
    prefilled.current = true;
    const known = me.data?.phone_verified ? me.data.phone : null;
    if (known) setPhone(known);
    else setEditing(true);
  }, [me.isFetched, me.isError, me.data]);

  // A prompt that ended without money ends the attempt (once); focus
  // follows the status line when the Pay button goes away.
  const prev = useRef<GaragePayView>(view);
  useEffect(() => {
    const was = prev.current;
    prev.current = view;
    if (was === view) return;
    if (isTerminalFailure(view) && !isTerminalFailure(was)) attempt.current?.reset();
    const active = document.activeElement;
    const el = statusRef.current;
    const inPanel = !active || active === document.body || !!el?.closest("section")?.contains(active);
    if (view === "sent" && inPanel) el?.focus();
  }, [view]);

  useEffect(() => {
    if (editing && askedToEdit.current) document.getElementById(PAY_PHONE_ID)?.focus();
  }, [editing]);

  // A new extra to pay is a new attempt.
  const dueQuote = useRef(order.due_quote_id);
  useEffect(() => {
    if (dueQuote.current === order.due_quote_id) return;
    dueQuote.current = order.due_quote_id;
    attempt.current?.reset();
  }, [order.due_quote_id]);

  const pay = async () => {
    setError(null);
    setPhoneError(null);
    if (blocked) return;
    if (!phone.trim()) {
      editPhone();
      setPhoneError("Enter the number the prompt should go to.");
      return;
    }
    setBusy(true);
    onBusy(true);
    try {
      await attempt.current!.run();
      setEditing(false);
      // Keep Pay busy until the read shows the live prompt.
      await onSent();
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "invalid_phone") {
        setPhoneError(e.message);
        editPhone();
      } else if (e instanceof ApiClientError && e.status === 409) {
        // Already paid, or a prompt is already live (`payment_in_flight`):
        // read where it stands; the panel follows.
        onRefresh();
        if (e.code !== "already_paid" && e.code !== "payment_in_flight" && e.code !== "idempotency_in_progress") setError(e.message);
      } else if (e instanceof ApiClientError && e.status >= 400 && e.status < 500 && e.status !== 429) {
        setError(e.message);
      } else {
        // The prompt may have gone out before the answer was lost.
        onRefresh();
        setError("Couldn't confirm the prompt went out. Check your phone before trying again.");
      }
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  const amount = order.amount_due?.amount ?? 0;
  const part = order.kind === "part";
  return (
    <div className="cral-trip__main" style={{ gap: 8 }}>
      <PayStage
        view={view}
        amountCents={amount}
        bookingRef={order.ref}
        summary={formatKes(amount)}
        kicker=""
        receipt={null}
        tips={[]}
        phone={phone}
        editingPhone={editing}
        onPhone={setPhone}
        onEditPhone={editPhone}
        phoneError={phoneError}
        onPay={() => void pay()}
        busy={busy || blocked}
        online={online}
        error={error}
        failureReason={order.payment?.quote_id === order.due_quote_id ? (order.payment?.failure_reason ?? null) : null}
        onRetryLoad={onRefresh}
        statusRef={statusRef}
      />
      <p className="cral-quote__valid">
        {part
          ? "CRAL holds the money and pays the dealer only after you confirm it's the right part."
          : "CRAL holds the money and pays the garage only after you confirm the work is done."}
      </p>
    </div>
  );
}
