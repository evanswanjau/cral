import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BackButton, PrimaryButton } from "../components/onboarding/primitives.js";
import { P } from "../components/portal/styles.js";
import { useToast } from "../components/portal/Toast.js";
import { CSV_TEMPLATE, importProducts, type ImportResult } from "../lib/parts-products-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Import products from a CSV file (Phase 5 PT9). The browser reads the file
 * and sends its text; the API checks every row and shows what it would do.
 * Saving applies all of it or nothing. New rows become drafts (add photos,
 * then put each on sale); rows with a SKU you already have update its price
 * and stock. Not from a canvas; built from tokens.ts and the portal's list.
 */
export function ImportProducts(): JSX.Element {
  usePageTitle("Import products");
  const navigate = useNavigate();
  const flash = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function download() {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "cral-products-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function run(text: string, commit: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await importProducts(text, commit);
      setResult(r);
      if (r.committed) {
        void qc.invalidateQueries({ queryKey: ["parts-products"] });
        void qc.invalidateQueries({ queryKey: ["parts-overview"] });
        flash(`Saved: ${r.counts.create} new drafts, ${r.counts.update} updated.`, "#57D69E");
        navigate("/products");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <BackButton onClick={() => navigate("/products")}>← Products</BackButton>
      <h1 style={P.h1}>Import products</h1>
      <p style={{ ...P.lede, marginBottom: 16, maxWidth: 720 }}>
        One product per row. A row with a SKU you already have updates its price and stock; any other row becomes a
        draft you add photos to. Categories and cars must match CRAL's lists; fits is like{" "}
        <code>Toyota|Fielder|2007-2012; Toyota|Axio|2006-2012</code>, or <code>universal</code>. Up to 2,000 rows.
      </p>

      <div style={{ ...P.card, padding: 18, maxWidth: 820, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={download}>
          Download the template
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > 1_000_000) {
              setError("The file is over 1 MB. Split it into smaller files.");
              return;
            }
            setName(f.name);
            void f.text().then((t) => {
              setCsv(t);
              void run(t, false);
            });
          }}
        />
        <button type="button" style={{ ...P.actionBtn, minHeight: 44, color: "#0F23A8" }} disabled={busy} onClick={() => fileRef.current?.click()}>
          {name ? "Choose another file" : "Choose a CSV file"}
        </button>
        {name && <span style={{ ...P.lede, margin: 0 }}>{name}</span>}
      </div>

      {error && (
        <div style={{ marginTop: 16, padding: "12px 14px", background: "#FDE7EA", border: "1px solid #F7BDC5", borderRadius: 8, color: "#A50E22", font: "600 13px/1.4 'Instrument Sans',sans-serif", maxWidth: 820 }}>
          {error}
        </div>
      )}

      {result && !result.committed && (
        <>
          <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
            <div style={P.cardHead}>
              <span style={P.cardTitle}>What would happen</span>
              <span style={{ ...P.cardHeadTag, color: result.counts.error ? "#A50E22" : "#5A6373" }}>
                {result.counts.create} NEW · {result.counts.update} UPDATED · {result.counts.error} WITH ERRORS
              </span>
            </div>
            {result.rows.map((r) => (
              <div key={r.row} style={{ padding: "10px 18px", borderBottom: "1px solid #F1F3F6", font: "400 13px/1.45 'Instrument Sans',sans-serif" }}>
                <span style={{ fontFamily: "'IBM Plex Mono',monospace", color: "#838C9B" }}>Row {r.row}</span>{" "}
                <strong style={{ color: r.action === "error" ? "#A50E22" : "#0B0F1A" }}>
                  {r.action === "create" ? "New draft" : r.action === "update" ? "Update" : "Error"}
                </strong>{" "}
                {r.title || r.sku}
                {r.errors.length > 0 && <div style={{ color: "#A50E22" }}>{r.errors.join("; ")}</div>}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 16, flexWrap: "wrap" }}>
            <PrimaryButton onClick={() => csv && void run(csv, true)} disabled={busy || result.counts.error > 0 || result.counts.create + result.counts.update === 0}>
              {busy ? "Saving…" : "Save all"}
            </PrimaryButton>
            {result.counts.error > 0 && <span style={{ font: "600 13px/1.4 'Instrument Sans',sans-serif", color: "#A50E22" }}>Fix the rows with errors in your file and choose it again. Nothing is saved until every row is right.</span>}
          </div>
        </>
      )}
    </div>
  );
}
