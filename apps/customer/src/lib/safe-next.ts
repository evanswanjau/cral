/**
 * A `?next=` to follow back: a same-site path only. An absolute URL, a
 * protocol-relative `//host` or a `/\host` (browsers read it as `//host`)
 * in a query string is an open redirect, not a resume.
 */
export function safeNext(raw: string | null | undefined): string {
  const next = raw ?? "";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "";
  return next;
}
