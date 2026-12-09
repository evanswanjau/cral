import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Icon, SlowBar, useOnline } from "@cral/ui/v2";
import { ImportPreview } from "../components/products/ImportPreview.js";
import { useToast } from "../components/portal/Toast.js";
import { CSV_TEMPLATE, importProducts, type ImportResult } from "../lib/parts-products-api.js";
import {
  IMPORT_ACCEPT,
  canSaveImport,
  fileTooBig,
  importPreviewFailWords,
  importSaveFailWords,
  importSavedWords,
} from "../lib/product-import-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";
import "../components/products/products.css";

/**
 * Import products from a CSV file (Phase 5 PT9), on v2 (Phase 7 M7a2).
 * The browser reads the file and sends its text; the API checks every row
 * and shows what saving would do. Saving applies all of it or nothing.
 * New rows become drafts (add photos, then send each); rows with a SKU
 * you already have take their price and stock from the file. Same calls
 * as v1 (`POST /merchant/parts/products/import`, no Idempotency-Key: it
 * moves no money). Not from a canvas file: v2 tokens.
 */
export function ImportProducts(): JSX.Element {
  usePageTitle("Import products");
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"checking" | "saving" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // After a failed save: check the file again before another save.
  const [saveFailed, setSaveFailed] = useState(false);
  const slow = useSlow(busy !== null);

  function download() {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "cral-products-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function check(text: string) {
    setBusy("checking");
    setError(null);
    setSaveFailed(false);
    setResult(null);
    try {
      setResult(await importProducts(text, false));
    } catch (err) {
      setError(importPreviewFailWords(err));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!csv || !canSaveImport(result)) return;
    setBusy("saving");
    setError(null);
    try {
      const r = await importProducts(csv, true);
      // The nav, Today, the list and the overview read the products: refresh them.
      void qc.invalidateQueries({ queryKey: ["parts-products"] });
      void qc.invalidateQueries({ queryKey: ["parts-overview"] });
      flash(importSavedWords(r.counts), "#57D69E");
      navigate("/products");
    } catch (err) {
      const f = importSaveFailWords(err);
      if (f.unsure) {
        // It may have landed: refresh what the other screens show.
        void qc.invalidateQueries({ queryKey: ["parts-products"] });
        void qc.invalidateQueries({ queryKey: ["parts-overview"] });
      }
      setError(f.message);
      setSaveFailed(true);
      setResult(null);
    } finally {
      setBusy(null);
    }
  }

  function chosen(f: File | undefined) {
    if (!f) return;
    const big = fileTooBig(f.size);
    if (big) {
      setError(big);
      setResult(null);
      setCsv(null);
      setSaveFailed(false);
      setName("");
      return;
    }
    void f.text().then(
      (t) => {
        setName(f.name);
        setCsv(t);
        void check(t);
      },
      () => {
        setError("Couldn't read that file. Choose it again.");
        setCsv(null);
        setResult(null);
        setSaveFailed(false);
      },
    );
  }

  return (
    <div className="m-vh" aria-busy={busy !== null || undefined}>
      <Link to="/products" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> All products
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Import products</h1>
        <p className="m-vh__muted m-pd-import-lede">
          One product per row. A row with a SKU you already have updates its price and stock; any other row becomes a draft you
          add photos to. Categories and cars must match CRAL's lists; fits is like{" "}
          <code>Toyota|Fielder|2007-2012; Toyota|Axio|2006-2012</code>, or <code>universal</code>. Up to 2,000 rows and 1 MB.
        </p>
      </header>

      <section className="m-vh-card">
        <div className="m-pd-import-file">
          <Button variant="secondary" icon="doc" onClick={download}>
            Download the template
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept={IMPORT_ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              chosen(f);
            }}
          />
          <Button
            variant={result ? "secondary" : "primary"}
            loading={busy === "checking"}
            disabled={!online || busy !== null}
            onClick={() => fileRef.current?.click()}
          >
            {name ? "Choose another file" : "Choose a CSV file"}
          </Button>
          {name && <span className="m-pd-import-file__name">{name}</span>}
        </div>
        {!online && <p className="m-vh__muted" role="status">You're offline. You can check and save a file when you're back.</p>}
      </section>

      {slow && <SlowBar>{busy === "saving" ? "Still saving - your connection is slow." : "Still checking - your connection is slow."}</SlowBar>}

      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
      {saveFailed && csv && (
        <div className="m-vh__foot">
          <Link to="/products" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">Go to Products</span>
            </span>
          </Link>
          <Button disabled={!online || busy !== null} loading={busy === "checking"} onClick={() => void check(csv)}>
            Check the file again
          </Button>
        </div>
      )}

      {result && (
        <>
          <ImportPreview result={result} />
          <div className="m-vh__foot">
            {result.counts.error > 0 ? (
              <p className="m-vh__error">Fix the rows with errors in your file and choose it again. Nothing is saved until every row is right.</p>
            ) : (
              <p className="m-vh__muted">Saving applies every row at once, or none of them.</p>
            )}
            <Button loading={busy === "saving"} disabled={!online || busy !== null || !canSaveImport(result)} onClick={() => void save()}>
              Save all
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
