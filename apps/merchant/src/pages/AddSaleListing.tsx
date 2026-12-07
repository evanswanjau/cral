import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Icon } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { EMPTY_SALE, SaleFields, saleFormErrors, toInput, type SaleFormValue } from "../components/sale/SaleFields.js";
import { ApiClientError } from "../lib/api.js";
import { OverdueLine } from "../components/sales/OverdueLine.js";
import { hasOverdueFee } from "../lib/sale-view.js";
import { createSaleListing, MIN_SALE_PHOTOS, useSaleFees } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import "../components/vehicles/vehicles.css";

/**
 * List a car for sale (Phase 6 CS1). Saves a draft; photos, the logbook
 * and "Send to CRAL" happen on the listing screen next. The frame is on v2
 * (Phase 7 M5a); the fields stay the shared `SaleFields` (v1 look) until
 * M5b. Not from a canvas file.
 */
export function AddSaleListing(): JSX.Element {
  usePageTitle("List a car for sale");
  const navigate = useNavigate();
  const flash = useToast();
  const [value, setValue] = useState<SaleFormValue>(EMPTY_SALE);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = Object.keys(saleFormErrors(value)).length > 0;
  const fees = useSaleFees();

  async function save() {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createSaleListing(toInput(value));
      flash(`Saved. Add at least ${MIN_SALE_PHOTOS} photos and the logbook next.`, "#6FC8F0");
      navigate(`/sales/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't save this listing. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="m-vh">
      <Link to="/sales" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> Cars for sale
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">List a car for sale</h1>
        <p className="m-vh__muted">
          The car as buyers will see it. After you save, add photos and the logbook and send it to CRAL. We check the listing against the logbook before it goes up.
        </p>
      </header>
      {hasOverdueFee(fees.data?.data) && <OverdueLine />}
      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>

      <section className="m-vh-card">
        <SaleFields value={value} onChange={setValue} showErrors={showErrors} />
      </section>

      <div className="m-vh__foot">
        <Link to="/sales" className="cr-btn cr-btn--ghost cr-btn--md">
          <span className="cr-btn__face">
            <span className="cr-btn__label">Cancel</span>
          </span>
        </Link>
        {/* An overdue sale fee: the API refuses a new listing until it is paid. */}
        <Button loading={saving} disabled={hasOverdueFee(fees.data?.data)} onClick={() => void save()}>
          Save listing
        </Button>
      </div>
      {showErrors && invalid && (
        <p className="m-vh__error" role="status">
          Check the highlighted fields.
        </p>
      )}
    </div>
  );
}
