import { Button, EmptyState, ErrorState, Skeleton, formatKes } from "@cral/ui/v2";
import type { StatementMonth } from "../../lib/settings-api.js";
import { STATEMENTS_EMPTY } from "../../lib/settings-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * Monthly statements on v2 (Phase 7 M9a), props only: the API's months
 * (`listStatements`, up to six with a run in them) and each month's net
 * across its runs, `formatKes` with cents, nothing summed here. A CSV
 * download per month. Not from a canvas file: v2 tokens.
 */
export function Statements({
  months,
  loading,
  failed,
  online,
  downloading,
  onRetry,
  onDownload,
}: {
  months: StatementMonth[] | undefined;
  loading: boolean;
  failed: boolean;
  online: boolean;
  /** The month being downloaded, if any. */
  downloading: string | null;
  onRetry: () => void;
  onDownload: (month: string) => void;
}): JSX.Element {
  let body: JSX.Element;
  if (!months) {
    if (loading) {
      body = (
        <>
          <Skeleton h={44} r={10} />
          <Skeleton h={44} r={10} />
        </>
      );
    } else if (failed && online) {
      body = <ErrorState title="Statements didn't load" onRetry={onRetry} />;
    } else {
      body = <p className="m-vh__muted">You're offline. Statements load when you're back.</p>;
    }
  } else if (months.length === 0) {
    body = <EmptyState title={STATEMENTS_EMPTY.title}>{STATEMENTS_EMPTY.body}</EmptyState>;
  } else {
    body = (
      <ul className="m-set-rows">
        {months.map((m) => (
          <li key={m.month} className="m-set-row">
            <span className="m-set-row__name">{m.label}</span>
            <span className="m-set-row__amount">{formatKes(m.net.amount)} net</span>
            <Button size="sm" variant="secondary" loading={downloading === m.month} disabled={!online || (downloading !== null && downloading !== m.month)} onClick={() => onDownload(m.month)}>
              Download
            </Button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section className="m-vh-card" aria-labelledby="m-set-statements" aria-busy={loading || undefined}>
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title" id="m-set-statements">
          Statements
        </h2>
        <span className="m-set-tag">CSV</span>
      </div>
      {body}
    </section>
  );
}
