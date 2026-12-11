import { payGarageOrder, type GarageOrder } from "../../lib/garage-api.js";
import type { GaragePayView } from "../../lib/garage-status.js";
import { MpesaPay } from "../pay/MpesaPay.js";

/**
 * Paying CRAL for a garage job or a part order (Phase 7 C7a): the shared
 * `MpesaPay` panel, driven by the order the API sent (`garagePayView`).
 * The amount is always `order.amount_due`; a new extra due is a new
 * attempt. Nothing due, nothing shows (the page decides).
 */
export function OrderPay({
  order,
  view,
  ...rest
}: {
  order: GarageOrder;
  view: GaragePayView;
  online: boolean;
  onSent: () => Promise<unknown>;
  onRefresh: () => void;
  blocked: boolean;
  onBusy: (busy: boolean) => void;
}): JSX.Element {
  const part = order.kind === "part";
  return (
    <MpesaPay
      view={view}
      amountCents={order.amount_due?.amount ?? 0}
      reference={order.ref}
      attemptFor={order.due_quote_id ?? order.id}
      send={(phone, key) => payGarageOrder(order.id, phone, key)}
      holdLine={
        part
          ? "CRAL holds the money and pays the dealer only after you confirm it's the right part."
          : "CRAL holds the money and pays the garage only after you confirm the work is done."
      }
      failureReason={order.payment?.quote_id === order.due_quote_id ? (order.payment?.failure_reason ?? null) : null}
      {...rest}
    />
  );
}
