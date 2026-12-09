import { Button } from "@cral/ui/v2";
import "./settings.css";

/**
 * The sticky "unsaved changes" bar for the v2 Settings tabs (Phase 7
 * M9a), props only. A tab owns its dirty state and drops this in when
 * dirty; only one tab is mounted at a time. The v1 Security and
 * Notifications tabs keep `components/portal/SaveBar.tsx` until M9b.
 * Save is off offline; a hint (what a payout still needs) sits beside it.
 */
export function SaveBarV2({
  message,
  label = "Save changes",
  hint,
  saving,
  online,
  onSave,
  onDiscard,
}: {
  message: string;
  label?: string;
  hint?: string | null;
  saving: boolean;
  online: boolean;
  onSave: () => void;
  onDiscard: () => void;
}): JSX.Element {
  return (
    <div className="m-set-save m-above-tabs" role="region" aria-label="Unsaved changes">
      <div className="m-set-save__words">
        <span className="m-set-save__msg">{message}</span>
        {hint && <span className="m-set-hint">{hint}</span>}
        {!online && <span className="m-vh__muted">You're offline. Save when you're back.</span>}
      </div>
      <div className="m-set-save__acts">
        <Button variant="secondary" disabled={saving} onClick={onDiscard}>
          Discard
        </Button>
        <Button loading={saving} disabled={!online} onClick={onSave}>
          {label}
        </Button>
      </div>
    </div>
  );
}
