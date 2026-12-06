import { useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { getAdminClaims } from "../../lib/auth.js";
import { fetchLaunch, fetchLaunchInterest, saveLaunch, type LaunchServices } from "../../lib/launch-api.js";
import { LaunchSendForm } from "./LaunchSendForm.js";

/**
 * Settings -> Services: the launch switch (Phase 7 R2,
 * docs/decisions/services.md). Garage, parts and towing are each "Live" or
 * "Coming soon" on the customer site. Off closes only new customer
 * browsing and requests; existing jobs, orders and Ops queues carry on.
 *
 * Every Ops role sees the state; only the owner (`admin_super`) can flip
 * it, and the API audits each change.
 *
 * "Notify me" (R3): each row shows how many people are waiting to hear
 * (staff only, never public). Once a service is live the owner sends them
 * the one launch message from here; it lands in Comms' log. Not from a canvas; built from
 * tokens.ts in the other Settings tabs' card style.
 */

const ROWS: Array<{ key: keyof LaunchServices; label: string; note: string }> = [
  { key: "garage", label: "Garage", note: "Service and repair quotes from garages." },
  { key: "parts", label: "Parts", note: "The parts store and part requests." },
  { key: "towing", label: "Towing", note: "New tow requests." },
];

export function ServicesTab(): JSX.Element {
  const qc = useQueryClient();
  const isOwner = getAdminClaims()?.role === "admin_super";
  const q = useQuery({ queryKey: ["admin", "launch"], queryFn: fetchLaunch });
  const interest = useQuery({ queryKey: ["admin", "launch-interest"], queryFn: fetchLaunchInterest });
  const [sending, setSending] = useState<keyof LaunchServices | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const save = useMutation({
    mutationFn: saveLaunch,
    onSuccess: (res) => {
      qc.setQueryData(["admin", "launch"], res);
      setMsg({ text: "Saved. Customers see the change within a minute.", ok: true });
    },
    onError: (e) => setMsg({ text: e instanceof ApiClientError ? e.message : "Couldn't save. Try again.", ok: false }),
  });

  if (q.isLoading) return <div style={S.card}>Loading…</div>;
  if (q.error || !q.data) return <div style={S.card}>Couldn't load the services. Try again.</div>;
  const services = q.data.services;

  function flip(key: keyof LaunchServices, label: string) {
    const next = !services[key];
    const question = next
      ? `Take ${label.toLowerCase()} live? Customers can start using it.`
      : `Close ${label.toLowerCase()} to new customers? Existing jobs and orders carry on.`;
    if (!window.confirm(question)) return;
    setMsg(null);
    save.mutate({ ...services, [key]: next });
  }

  return (
    <div style={S.card}>
      <h2 style={S.h2}>Services</h2>
      <p style={S.lede}>
        Which services customers can use. Coming soon closes new browsing and requests only. Existing jobs, orders and
        Ops queues carry on.
      </p>
      {!isOwner && <p style={{ ...S.lede, marginTop: 8 }}>Only the owner can change this.</p>}

      <div style={{ display: "grid", gap: 10, marginTop: 16 }}>
        {ROWS.map((r) => {
          const live = services[r.key];
          const waiting = interest.data?.data.find((d) => d.service === r.key)?.waiting;
          return (
            <div key={r.key} style={{ display: "grid", gap: 10 }}>
            <div style={S.row}>
              <div style={{ minWidth: 0 }}>
                <div style={S.label}>{r.label}</div>
                <div style={S.note}>{r.note}</div>
                {waiting !== undefined && (
                  <div style={S.note}>
                    {waiting === 1 ? "1 person waiting to hear" : `${waiting} people waiting to hear`}
                  </div>
                )}
              </div>
              <span style={{ ...S.state, color: live ? "#076945" : "#5A6373" }}>
                <span aria-hidden="true">{live ? "●" : "○"}</span> {live ? "Live" : "Coming soon"}
              </span>
              {isOwner && (
                <button
                  type="button"
                  aria-label={live ? `Close ${r.label.toLowerCase()}` : `Take ${r.label.toLowerCase()} live`}
                  disabled={save.isPending}
                  onClick={() => flip(r.key, r.label)}
                  style={S.button}
                >
                  {live ? "Close" : "Go live"}
                </button>
              )}
              {isOwner && live && (waiting ?? 0) > 0 && sending !== r.key && (
                <button type="button" onClick={() => setSending(r.key)} style={S.button}>
                  Send launch message
                </button>
              )}
            </div>
            {sending === r.key && (
              <LaunchSendForm
                service={r.key}
                label={r.label}
                waiting={waiting ?? 0}
                onClose={() => setSending(null)}
                onSent={(text) => {
                  setSending(null);
                  setMsg({ text, ok: true });
                  void interest.refetch();
                }}
              />
            )}
            </div>
          );
        })}
      </div>

      {msg && (
        <p role={msg.ok ? "status" : "alert"} style={{ ...S.lede, marginTop: 12, color: msg.ok ? "#076945" : "#A50E22" }}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

const S = {
  card: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, padding: "20px 22px" },
  h2: { margin: "0 0 6px", font: "600 18px/1.25 Archivo,sans-serif", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373", maxWidth: 680 },
  row: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    flexWrap: "wrap",
    padding: "12px 14px",
    border: "1px solid #E4E7EC",
    borderRadius: 10,
  },
  label: { font: "600 15px/1.3 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  note: { font: "400 13px/1.45 'Instrument Sans',sans-serif", color: "#5A6373" },
  state: { marginLeft: "auto", font: "600 13px/1 'Instrument Sans',sans-serif", whiteSpace: "nowrap" },
  button: {
    minHeight: 44,
    padding: "0 16px",
    border: "1px solid #0F23A8",
    borderRadius: "var(--r)",
    background: "#FFFFFF",
    color: "#0F23A8",
    font: "600 13px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
} satisfies Record<string, CSSProperties>;
