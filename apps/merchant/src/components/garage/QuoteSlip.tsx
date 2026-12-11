import { PriceSlip, type SlipLine } from "@cral/ui/v2";
import { keepWords } from "../../lib/garage-view.js";
import "./garage.css";

/**
 * A quote on the v2 price slip (Phase 7 M6b), props only. The total is
 * always the API's (`total` or the preview's), passed as `totalCents`,
 * never summed here. What the merchant keeps is the API's `take_home` in
 * shillings, or null where it isn't shown. Not from a canvas file: v2 tokens.
 */
export function QuoteSlip({
  title,
  lines,
  totalCents,
  keepCents,
  facts,
  busy = false,
  totalLabel = "Customer pays",
  announce = true,
}: {
  title: string;
  lines: SlipLine[];
  totalCents: number;
  keepCents: number | null;
  facts?: string | undefined;
  busy?: boolean;
  /** "Customer pays" by default; a job's quotes say "Customer paid" or "Quoted" (M6c). */
  totalLabel?: string;
  /** Off on read-only slips (a job's quotes, past work); on for the live form. */
  announce?: boolean;
}): JSX.Element {
  const foot =
    facts || keepCents !== null ? (
      <>
        {facts && <span>{facts}. </span>}
        {keepCents !== null && <span>{keepWords(keepCents)}</span>}
      </>
    ) : undefined;
  return (
    <div className="m-gq-slip">
      <PriceSlip title={title} lines={lines} totalLabel={totalLabel} totalCents={totalCents} busy={busy} announce={announce} footnote={foot} />
    </div>
  );
}
