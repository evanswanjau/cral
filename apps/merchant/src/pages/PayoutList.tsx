import { useState } from "react";
import { useOnline } from "@cral/ui/v2";
import { Download } from "lucide-react";
import { ListPage } from "@/components/list/ListPage";
import { Button } from "@/components/ui/button";
import { useToast } from "../components/portal/Toast.js";
import { PayoutRows, PayoutTiles } from "../components/payouts/PayoutRows.js";
import { downloadStatement, usePayoutPages } from "../lib/payouts-api.js";
import { PAYOUTS_EMPTY, PAYOUTS_LEDE, footerWords, monthWords, nairobiMonth, pageSummary } from "../lib/payout-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Payouts on v2 (Phase 7 M8, docs/decisions/bookings-payouts.md
 * "Payouts"): the three tiles and the all-time footer from page one's
 * `summary`, every run through the cursor (v1 read the first 25), and
 * this Nairobi month's statement. Display only: API figures through
 * `formatKes`, nothing summed here, never a rate or a deposit. The look is the admin
 * Portal's (`components/list`).
 */
export function PayoutList(): JSX.Element {
  usePageTitle("Payouts");
  const online = useOnline();
  const toast = useToast();
  const q = usePayoutPages();
  const [downloading, setDownloading] = useState(false);

  const summary = pageSummary(q.data?.pages);
  const runs = q.data?.pages.flatMap((p) => p.data) ?? [];

  async function onStatement(): Promise<void> {
    const month = nairobiMonth();
    setDownloading(true);
    try {
      const { empty } = await downloadStatement(month);
      toast(empty ? `No payouts in ${monthWords(month)}. The statement is downloaded.` : `Statement for ${monthWords(month)} downloaded.`, GREEN);
    } catch {
      toast("That statement couldn't be prepared. Try again in a moment.", RED);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <ListPage
      title="Payouts"
      lede={PAYOUTS_LEDE}
      actions={
        <Button variant="outline" className="h-9 px-4 max-[899px]:h-11" disabled={!online || downloading} aria-busy={downloading || undefined} onClick={() => void onStatement()}>
          <Download aria-hidden="true" />
          {downloading ? "Preparing" : "This month's statement"}
        </Button>
      }
      stats={summary && <PayoutTiles tiles={summary.tiles} />}
      cardTitle="Payout history"
      q={q}
      count={runs.length}
      noun="payouts"
      empty={PAYOUTS_EMPTY}
      foot={summary ? footerWords(summary) : undefined}
    >
      <PayoutRows runs={runs} />
    </ListPage>
  );
}
