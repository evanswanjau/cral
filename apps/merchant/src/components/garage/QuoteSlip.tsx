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
}: {
  title: string;
  lines: SlipLine[];
  totalCents: number;
  keepCents: number | null;
  facts?: string | undefined;
  busy?: boolean;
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
      <PriceSlip title={title} lines={lines} totalLabel="Customer pays" totalCents={totalCents} busy={busy} footnote={foot} />
    </div>
  );
}
