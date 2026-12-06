/** Human file size, e.g. 1.4MB or 480KB. */
export function formatFileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)}MB` : `${Math.round(bytes / 1024)}KB`;
}

/**
 * A month's take-home for the chart label: shillings under 1,000, then
 * "1.2k", "45k". It used to round everything to thousands, so any month
 * under KES 500 read "0k" (review finding #20).
 */
export function compactKes(cents: number): string {
  const kes = Math.round(cents / 100);
  if (Math.abs(kes) < 1000) return String(kes);
  const k = kes / 1000;
  return `${Math.abs(k) < 10 ? (Math.round(k * 10) / 10).toString() : Math.round(k).toString()}k`;
}
