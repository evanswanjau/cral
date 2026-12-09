import { useMemo, useState } from "react";
import { useOnline } from "@cral/ui/v2";
import { useQueryClient } from "@tanstack/react-query";
import { PayoutMethod } from "../../components/settings/PayoutMethod.js";
import { SaveBarV2 } from "../../components/settings/SaveBarV2.js";
import { Statements } from "../../components/settings/Statements.js";
import { useToast } from "../../components/portal/Toast.js";
import { apiWords } from "../../lib/parts-orders-view.js";
import { monthWords } from "../../lib/payout-view.js";
import { downloadStatement } from "../../lib/payouts-api.js";
import { useStatements, useUpdatePayoutSettings, type MerchantProfile } from "../../lib/settings-api.js";
import { bankGaps, payoutBody, payoutDirty, payoutDraft, type PayoutDraft } from "../../lib/settings-view.js";
import "../../components/vehicles/vehicles.css";
import "../../components/settings/settings.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Settings -> Payouts on v2 (Phase 7 M9a). `PUT /merchant/payout-settings`
 * with v1's body (`payoutBody`: bank always monthly). The M-Pesa number
 * is always the account phone; companies are bank only (422
 * `mpesa_not_allowed_for_company`). Statements are CSV per month. No
 * payout timing, fee or commission terms here (the v1 Fees card and "On
 * completion, every time" are gone: every payout waits for its run and
 * Finance sends it from Ops). Not from a canvas file: v2 tokens.
 */
export function PayoutsTab({ profile }: { profile: MerchantProfile }): JSX.Element {
  const toast = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const save = useUpdatePayoutSettings();
  const statements = useStatements();
  const base = useMemo(() => payoutDraft(profile), [profile]);
  const [draft, setDraft] = useState<PayoutDraft | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const current = draft ?? base;
  const dirty = payoutDirty(base, current);

  function set<K extends keyof PayoutDraft>(k: K, v: PayoutDraft[K]): void {
    setDraft({ ...current, [k]: v });
  }

  async function onSave(): Promise<void> {
    try {
      await save.mutateAsync(payoutBody(current));
      setDraft(null);
      toast("Payout settings saved.", GREEN);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      toast(apiWords(e, "That didn't save. Try again."), RED);
    }
  }

  async function onDownload(month: string): Promise<void> {
    setDownloading(month);
    try {
      const { empty } = await downloadStatement(month);
      toast(empty ? `No payouts in ${monthWords(month)}. The statement is downloaded.` : `Statement for ${monthWords(month)} downloaded.`, GREEN);
    } catch {
      toast("That statement couldn't be prepared. Try again in a moment.", RED);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <>
      <div className="m-vh-body__main">
        <PayoutMethod profile={profile} draft={current} onChange={set} />
        <Statements
          months={statements.data?.data}
          loading={!statements.data && statements.fetchStatus === "fetching"}
          failed={statements.isError}
          online={online}
          downloading={downloading}
          onRetry={() => void statements.refetch()}
          onDownload={(m) => void onDownload(m)}
        />
      </div>
      {dirty && (
        <SaveBarV2
          message="Unsaved changes on this page"
          hint={bankGaps(current)}
          saving={save.isPending}
          online={online}
          onSave={() => void onSave()}
          onDiscard={() => setDraft(null)}
        />
      )}
    </>
  );
}
