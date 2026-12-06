/**
 * Money is `{ amount: <integer cents>, currency: "KES" }` everywhere
 * (CLAUDE.md). This is the one place v2 turns cents into text: whole
 * shillings when there are no cents, two decimals when there are.
 */
const whole = new Intl.NumberFormat("en-KE", { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatKes(cents: number): string {
  const c = Math.round(cents);
  const sign = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  const body = abs % 100 === 0 ? whole.format(abs / 100) : exact.format(abs / 100);
  return `${sign}KES ${body}`;
}
