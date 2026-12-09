import type { ImportResult } from "../../lib/parts-products-api.js";
import { importCountsWords, importRowWords, importSummary } from "../../lib/product-import-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

type Row = ImportResult["rows"][number];

function PreviewRow({ r }: { r: Row }): JSX.Element {
  const w = importRowWords(r);
  return (
    <li className={w.error ? "m-pd-import__row is-error" : "m-pd-import__row"}>
      <span className="m-pd-import__head">
        <span className="m-pd-import__ref">Row {r.row}</span>
        <span className="m-pd-import__label">{w.label}</span>
        <span className="m-pd-import__name">{w.name}</span>
      </span>
      <span className="m-pd-import__body">{w.body}</span>
    </li>
  );
}

/**
 * What saving a CSV file would do (Phase 7 M7a2), props only, from the
 * API's preview (`commit: false`): the counts, every row with an error
 * first, then the ready rows (past 50 as a count, a file can have 2,000).
 * No money: the preview carries none. Not from a canvas file: v2 tokens.
 */
export function ImportPreview({ result }: { result: ImportResult }): JSX.Element {
  const s = importSummary(result);
  return (
    <section className="m-vh-card" aria-labelledby="m-pd-import-h">
      <div className="m-vh-card__head">
        <h2 id="m-pd-import-h" className="m-vh-card__title">
          What saving would do
        </h2>
        <span className={result.counts.error ? "m-vh-card__label" : "m-vh__muted"} role="status">{importCountsWords(result.counts)}</span>
      </div>
      <ul className="m-pd-import">
        {s.errors.map((r) => (
          <PreviewRow key={r.row} r={r} />
        ))}
        {s.ready.map((r) => (
          <PreviewRow key={r.row} r={r} />
        ))}
      </ul>
      {s.hidden > 0 && (
        <p className="m-vh__muted">
          And {s.hidden} more {s.hidden === 1 ? "row" : "rows"} ready to save.
        </p>
      )}
    </section>
  );
}
