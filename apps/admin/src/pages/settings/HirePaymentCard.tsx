import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { getAdminClaims } from "../../lib/auth.js";
import { fetchHireSettings, saveHireSettings } from "../../lib/hire-settings-api.js";
import { ApproveModal } from "../../components/console/review/modals.js";
import { S } from "./services-styles.js";

/**
 * Settings -> Services: whether a hire must be paid to keep its dates and
 * to start (hire safety HS5, docs/decisions/bookings-payouts.md). Every
 * Ops role sees it; only `admin_super` changes it, behind a confirm sheet,
 * and the API audits it. Not from a canvas: the launch switch's card.
 */
const COPY = {
  on: {
    title: "Require payment for hires?",
    cta: "Turn it on",
    points: [
      "Turn this on only after one real payment and one real refund have gone through.",
      "An accepted hire that isn't paid in time is released, and a pickup needs the full price paid.",
      "Every accepted, unpaid hire gets a fresh deadline within a few minutes.",
    ],
  },
  off: {
    title: "Stop requiring payment for hires?",
    cta: "Turn it off",
    points: ["Every running deadline is cleared, so unpaid hires keep their dates.", "An owner can hand over a car that hasn't been paid for."],
  },
} as const;

export function HirePaymentCard(): JSX.Element {
  const qc = useQueryClient();
  const isOwner = getAdminClaims()?.role === "admin_super";
  const q = useQuery({ queryKey: ["admin", "hire-settings"], queryFn: fetchHireSettings });
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const save = useMutation({
    mutationFn: saveHireSettings,
    onSuccess: (res) => {
      qc.setQueryData(["admin", "hire-settings"], res);
      setMsg({ text: res.payment_required ? "On. Unpaid hires get their deadline within a few minutes." : "Off. No hire has a deadline now.", ok: true });
    },
    onError: (e) => setMsg({ text: e instanceof ApiClientError ? e.message : "Couldn't save. Try again.", ok: false }),
    onSettled: () => setAsking(false),
  });

  if (q.isLoading) return <div style={S.card}>Loading...</div>;
  if (q.error || !q.data) return <div style={S.card}>Couldn't load the hire payment setting. Try again.</div>;
  const on = q.data.payment_required;
  const copy = on ? COPY.off : COPY.on;

  return (
    <div style={S.card}>
      <h2 style={S.h2}>Hire payments</h2>
      <div style={{ ...S.row, marginTop: 16 }}>
        <div style={{ minWidth: 0 }}>
          <div style={S.label}>Require payment to hold and start a hire</div>
          <div style={S.note}>Accepted hires have a deadline to pay, and a pickup needs the full price paid.</div>
          {!isOwner && <div style={S.note}>Only the owner can change this.</div>}
        </div>
        <span style={{ ...S.state, color: on ? "#076945" : "#5A6373" }}>
          <span aria-hidden="true">{on ? "●" : "○"}</span> {on ? "On" : "Off"}
        </span>
        {isOwner && (
          <button
            type="button"
            aria-label={on ? "Turn off required payment for hires" : "Turn on required payment for hires"}
            disabled={save.isPending}
            onClick={() => {
              setMsg(null);
              setAsking(true);
            }}
            style={S.button}
          >
            {on ? "Turn off" : "Turn on"}
          </button>
        )}
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} style={{ ...S.lede, marginTop: 12, color: msg.ok ? "#076945" : "#A50E22" }}>
          {msg.text}
        </p>
      )}
      {asking && (
        <ApproveModal
          title={copy.title}
          points={[...copy.points]}
          cta={copy.cta}
          warn
          busy={save.isPending}
          onConfirm={() => save.mutate(!on)}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  );
}
