import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "../../lib/api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { S as Q } from "./Queue.js";

/**
 * Parts reviews (Phase 5 PT10, docs/decisions/parts.md, "Reviews"):
 * newest first. Every review is from a completed purchase; Ops removes
 * abuse with a note (audited). Nothing else hides a review. Not from a
 * canvas; built in the console's list idiom.
 */

interface AdminReview {
  id: string;
  rating: number;
  body: string | null;
  status: "visible" | "removed";
  removed_note: string | null;
  product: { id: string; title: string };
  created_at: string;
}

export function ReviewsAdmin(): JSX.Element {
  usePageTitle("Parts reviews");
  const qc = useQueryClient();
  const [status, setStatus] = useState<"visible" | "removed">("visible");
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "parts", "reviews", status],
    queryFn: () => apiGet<{ data: AdminReview[] }>(`/admin/parts/reviews?status=${status}&limit=100`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiPost(`/admin/parts/reviews/${id}/remove`, { note }),
    onSuccess: () => {
      setRemoving(null);
      setNote("");
      void qc.invalidateQueries({ queryKey: ["admin", "parts", "reviews"] });
    },
  });
  return (
    <div>
      <Link to="/parts" style={{ ...Q.link, display: "inline-block", marginBottom: 14 }}>← Parts</Link>
      <h1 style={Q.h1}>Parts reviews</h1>
      <p style={{ ...Q.lede, marginBottom: 16 }}>Reviews from customers who bought and kept the part. Remove only abuse, with a note.</p>
      <div style={{ display: "flex", gap: 7, marginBottom: 16 }}>
        {(["visible", "removed"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            style={{ ...Q.filterBtn, background: status === s ? "#1A1F2B" : "#FFFFFF", color: status === s ? "#FFFFFF" : "#333B4A", borderColor: status === s ? "#1A1F2B" : "#E4E7EC" }}
          >
            {s === "visible" ? "Showing" : "Removed"}
          </button>
        ))}
      </div>
      <div style={Q.tableWrap}>
        {isLoading && <div style={Q.empty}>Loading…</div>}
        {data && data.data.length === 0 && <div style={Q.empty}>Nothing here.</div>}
        {data?.data.map((r) => (
          <div key={r.id} style={{ padding: "14px 18px", borderBottom: "1px solid #F1F3F6" }}>
            <Link to={`/parts/${r.product.id}`} style={{ font: "600 14px/1.3 Archivo,sans-serif", color: "#1A1F2B", textDecoration: "none" }}>
              {r.product.title}
            </Link>
            <div style={Q.sub}>
              {r.rating} of 5 · {new Date(r.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </div>
            {r.body && <div style={{ ...Q.lede, fontSize: 13, marginTop: 4 }}>{r.body}</div>}
            {r.removed_note && <div style={{ ...Q.sub, marginTop: 4 }}>Removed: {r.removed_note}</div>}
            {r.status === "visible" &&
              (removing === r.id ? (
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (required)" style={{ height: 32, padding: "0 10px", border: "1px solid #E4E7EC", borderRadius: 6, minWidth: 220 }} />
                  <button type="button" disabled={note.trim().length < 3 || remove.isPending} onClick={() => remove.mutate(r.id)} style={btn("#D81E32")}>
                    Remove
                  </button>
                  <button type="button" onClick={() => setRemoving(null)} style={btn("#0F23A8")}>
                    Cancel
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setRemoving(r.id)} style={{ ...btn("#D81E32"), marginTop: 8 }}>
                  Remove as abuse
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const btn = (c: string) =>
  ({
    height: 32,
    padding: "0 12px",
    background: "#FFFFFF",
    color: c,
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r-sm)",
    font: "600 12px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  }) as const;
