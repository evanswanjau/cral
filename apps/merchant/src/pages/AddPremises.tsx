import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Icon } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { EMPTY_OUTLET, OutletFields, outletFormMissing, type OutletFormValue } from "../components/outlet/OutletFields.js";
import { ApiClientError } from "../lib/api.js";
import { createOutlet, MIN_PHOTOS } from "../lib/outlets-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import "../components/vehicles/vehicles.css";

/**
 * Add premises (Phase 4 GS1): a garage, or (PT1) a spare parts shop,
 * pre-picked by `?kind=parts` (Onboarding and Add a product link here).
 * Saves a draft (a parts shop with no services), then opens its page for
 * photos and "Send for a visit". The frame is on v2 (Phase 7 M6a); the
 * fields stay the shared `OutletFields` (v1 look) until the Onboarding PR.
 * Not from a canvas file.
 */
export function AddPremises(): JSX.Element {
  usePageTitle("Add premises");
  const navigate = useNavigate();
  const flash = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [value, setValue] = useState<OutletFormValue>({ ...EMPTY_OUTLET, kind: params.get("kind") === "parts" ? "parts" : "garage" });
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = outletFormMissing(value);

  async function save() {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // `createOutlet` sends no services for a parts shop.
      const created = await createOutlet(value);
      // The nav, Today and the list read the outlets: refresh them.
      void qc.invalidateQueries({ queryKey: ["outlets"] });
      flash(`Saved. Add at least ${MIN_PHOTOS} photos next.`, "#6FC8F0");
      navigate(`/premises/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't save those premises. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="m-vh">
      <Link to="/premises" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> All premises
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Add premises</h1>
        <p className="m-vh__muted">
          Your garage or parts shop as customers will find it. After you save, add photos and send it to CRAL. Someone from CRAL visits before it can take requests.
        </p>
      </header>
      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>

      <section className="m-vh-card">
        <OutletFields value={value} onChange={setValue} showErrors={showErrors} kindEditable />
      </section>

      <div className="m-vh__foot">
        <Link to="/premises" className="cr-btn cr-btn--ghost cr-btn--md">
          <span className="cr-btn__face">
            <span className="cr-btn__label">Cancel</span>
          </span>
        </Link>
        <Button loading={saving} onClick={() => void save()}>
          Save premises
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
