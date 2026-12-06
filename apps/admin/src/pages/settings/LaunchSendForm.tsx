import { useState, type CSSProperties } from "react";
import { useMutation } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { sendLaunchMessage, type LaunchServices } from "../../lib/launch-api.js";

/**
 * The one "Notify me" launch message for a live service (Phase 7 R3).
 * Phones get it by SMS, emails by email; the API adds each person's
 * opt-out link, so 230 characters keeps an SMS within 2 messages (plain
 * letters; an emoji or accent shortens it). One Idempotency-Key per open
 * form, so a double click can't send twice.
 */
export function LaunchSendForm({
  service,
  label,
  waiting,
  onClose,
  onSent,
}: {
  service: keyof LaunchServices;
  label: string;
  waiting: number;
  onClose: () => void;
  /** The form closes; the parent shows this line. */
  onSent: (text: string) => void;
}): JSX.Element {
  const [key] = useState(() => `adm-${crypto.randomUUID()}`);
  const [subject, setSubject] = useState(`${label} is live on CRAL`);
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () => sendLaunchMessage(service, { ...(subject.trim() ? { subject: subject.trim() } : {}), body: body.trim() }, key),
    onSuccess: (res) => {
      const total = res.data.reduce((n, r) => n + r.recipient_count, 0);
      onSent(`${label}: sending to ${total}. It's in Communications, Logs.`);
    },
    onError: (e) => {
      // Saved and claimed, but the queue didn't take it: a retry would find nobody, so close and say so.
      if (e instanceof ApiClientError && e.code === "send_not_started") return onSent(`${label}: ${e.message}`);
      setMsg(e instanceof ApiClientError ? e.message : "Couldn't send. Try again.");
    },
  });

  function submit() {
    if (body.trim().length === 0) return setMsg("Write the message first.");
    if (!window.confirm(`Send this to ${waiting} ${waiting === 1 ? "person" : "people"}? Each one gets it once.`)) return;
    setMsg(null);
    send.mutate();
  }

  return (
    <div style={S.box}>
      <label style={S.label}>
        Email subject
        <input style={S.input} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label style={S.label}>
        Message
        <textarea style={{ ...S.input, height: 96, padding: 10, resize: "vertical" }} value={body} maxLength={230} onChange={(e) => setBody(e.target.value)} />
        <span style={S.hint}>{230 - body.length} characters left. A stop link is added to each message.</span>
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={submit} disabled={send.isPending} style={S.primary}>
          {send.isPending ? "Sending…" : `Send to ${waiting}`}
        </button>
        <button type="button" onClick={onClose} disabled={send.isPending} style={S.secondary}>
          Cancel
        </button>
      </div>
      {msg && (
        <p role="alert" style={{ ...S.hint, color: "#A50E22" }}>
          {msg}
        </p>
      )}
    </div>
  );
}

const S = {
  box: { display: "grid", gap: 10, padding: "14px", border: "1px solid #E4E7EC", borderRadius: 10, background: "#F8F9FB" },
  label: { display: "grid", gap: 6, font: "600 13px/1.3 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  input: {
    height: 40,
    padding: "0 10px",
    border: "1px solid #CDD2DA",
    borderRadius: 8,
    font: "400 14px/1.4 'Instrument Sans',sans-serif",
    color: "#1A1F2B",
    background: "#FFFFFF",
  },
  hint: { margin: 0, font: "400 12px/1.45 'Instrument Sans',sans-serif", color: "#5A6373" },
  primary: {
    minHeight: 44,
    padding: "0 16px",
    border: "none",
    borderRadius: "var(--r)",
    background: "#0F23A8",
    color: "#FFFFFF",
    font: "600 13px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  secondary: {
    minHeight: 44,
    padding: "0 16px",
    border: "1px solid #CDD2DA",
    borderRadius: "var(--r)",
    background: "#FFFFFF",
    color: "#1A1F2B",
    font: "600 13px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
} satisfies Record<string, CSSProperties>;
