import { Button, Sheet, useOnline } from "@cral/ui/v2";
import "../vehicles/vehicles.css";

/**
 * A garage confirm sheet on v2 (Phase 7 M6b): withdraw a quote, or say no
 * to a request. It stays open while its call runs, so the error or the
 * toast lands; the error shows in the sheet. Offline, the confirm is off.
 * Not from a canvas file: v2 tokens.
 */
export function ConfirmSheet({
  title,
  description,
  confirm,
  danger = false,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirm: string;
  danger?: boolean;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  const close = () => {
    if (!pending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title={title}
      description={description}
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={pending} onClick={close} data-autofocus>
            Back
          </Button>
          <Button variant={danger ? "danger" : "primary"} loading={pending} disabled={!online} onClick={onConfirm}>
            {confirm}
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        {!online && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
      </div>
    </Sheet>
  );
}
