import "../form/form.css";

/**
 * Kenyan phone entry - fixed +254 prefix, national part in the input.
 * Referenced by nothing; kept for a future account-settings need
 * (`identity-auth.md`). Moved out of the deleted v1 `primitives.tsx` in
 * Phase 7 M10d, same props and attributes, in the v2 field box.
 */
export function PhoneInput({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <div className="cr-field__box">
      <span className="m-form__prefix" aria-hidden="true">
        +254
      </span>
      <input
        id={id}
        className="cr-field__input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="712 345 678"
        inputMode="tel"
        autoComplete="tel-national"
      />
    </div>
  );
}
