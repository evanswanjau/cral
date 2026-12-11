import { useId, useState } from "react";
import { Chip, formatKes } from "@cral/ui/v2";
import { grossFromNet, netFromGross, rateDigits, rateSplit } from "../../lib/rate-view.js";
import { FormRow, rowAria } from "./FormRow.js";
import "./form.css";

/**
 * The daily-rate input with a "which number am I typing?" switch (owner's
 * call, 2026-09-04):
 *
 *  - "list"  - the merchant types the price a hirer pays. Unchanged.
 *  - "net"   - the merchant types the amount they want to receive; we
 *              gross it up by CRAL's fee for the stored/list price and
 *              show what the hirer pays.
 *
 * `daily_rate_amount` on the server is always the gross (list) price -
 * `mode` is only remembered so this field opens the same way next time.
 *
 * On v2 since Phase 7 M10a2 (moved from `components/onboarding/`; the
 * re-export there went in M10c1). The sums are `lib/rate-view.ts#rateSplit`,
 * shillings only: the percentage never renders. Not from a canvas or
 * preview screen: v2 tokens.
 */

export { grossFromNet, netFromGross };

const MODES = [
  ["list", "List price"],
  ["net", "What I keep"],
] as const;

const kes = (n: number): string => (n > 0 ? formatKes(n * 100) : "-");

export function RateField({
  grossValue,
  mode,
  onChange,
  error,
  quietError = false,
}: {
  /** The stored/list price, as a plain shilling string ("8500"). */
  grossValue: string;
  mode: "list" | "net";
  onChange: (grossValue: string, mode: "list" | "net") => void;
  error?: boolean;
  /** The error isn't its own alert (the form's summary is); still linked. */
  quietError?: boolean;
}): JSX.Element {
  const id = useId();
  // In "net" mode the user's typed take-home is tracked locally so rounding
  // on the round-trip through gross doesn't make the field jump.
  const [netText, setNetText] = useState<string>(() =>
    mode === "net" && grossValue ? String(netFromGross(rateDigits(grossValue))) : "",
  );

  const gross = rateDigits(grossValue);
  const split = mode === "net" ? rateSplit(rateDigits(netText), "net") : rateSplit(gross, "list");

  function pick(next: "list" | "net"): void {
    if (next === mode) return;
    if (next === "net") setNetText(gross ? String(netFromGross(gross)) : "");
    // Gross value stays the same across the switch; only the view changes.
    onChange(grossValue, next);
  }

  const errorText = error ? "Required." : undefined;
  const hint =
    mode === "net"
      ? "CRAL's service fee is added on top for the price hirers see."
      : "What a hirer pays. You can change it later from your dashboard.";

  return (
    <div className="m-form__rate">
      <FormRow id={`${id}-mode`} label="Pricing" group>
        {MODES.map(([key, label]) => (
          <Chip key={key} selected={mode === key} onClick={() => pick(key)}>
            {label}
          </Chip>
        ))}
      </FormRow>

      <div className="m-form__rate-box">
        {/* Required mark from form.css (the input carries aria-required), so FormRow's own mark stays off. */}
        <FormRow id={id} label={mode === "net" ? "Amount you keep, per day" : "Daily rate, per day"} error={errorText} hint={hint} quietError={quietError}>
          <div className="cr-field__box">
            <span className="m-form__prefix">KES</span>
            <input
              className="cr-field__input"
              value={mode === "net" ? netText : grossValue}
              onChange={(e) => {
                const raw = e.target.value.replace(/\D/g, "");
                if (mode === "net") {
                  setNetText(raw);
                  onChange(String(grossFromNet(rateDigits(raw))), "net");
                } else {
                  onChange(raw, "list");
                }
              }}
              placeholder={mode === "net" ? "8,000" : "8,500"}
              inputMode="numeric"
              {...rowAria(id, { required: true, error: errorText, hint })}
            />
          </div>
        </FormRow>
      </div>

      {/* The live region stays mounted (empty until there is an amount), so changes are announced. */}
      <dl className="m-form__split" aria-live="polite">
        {(mode === "net" ? split.net > 0 : split.gross > 0) && (
          <>
          <div>
            <dt>Hirer pays</dt>
            <dd>
              <strong className="cr-money">{kes(split.gross)}</strong>
            </dd>
          </div>
          <div>
            <dt>CRAL's service fee</dt>
            <dd className="cr-money">{kes(split.fee)}</dd>
          </div>
          <div>
            <dt>You keep</dt>
            <dd>
              <strong className="cr-money">{kes(split.net)}</strong>
            </dd>
          </div>
          </>
        )}
      </dl>
    </div>
  );
}
