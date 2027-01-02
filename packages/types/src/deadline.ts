const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000; // EAT is UTC+3, no DST
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * A deadline within the next day or so, in Nairobi time: "Thu 6:40 pm"
 * (hire safety HS3). Shared, so the text a renter gets and the screen they
 * open say it the same way. Built by hand: `Intl` puts different spaces
 * before "pm" on different engines.
 */
export function nairobiDeadline(instant: Date | string): string {
  const n = new Date(new Date(instant).getTime() + NAIROBI_OFFSET_MS);
  const h = n.getUTCHours();
  return `${WEEKDAYS[n.getUTCDay()]} ${h % 12 || 12}:${String(n.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
