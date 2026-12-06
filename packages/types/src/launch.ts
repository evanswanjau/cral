/**
 * The consent line the "Notify me" form shows (Phase 7 R3) and the
 * version stored with each sign-up. Change the text, change the version:
 * the stored version must always name the words the visitor saw.
 */
export const LAUNCH_CONSENT = {
  version: "2026-12-06",
  text: "We'll message you once when it launches",
} as const;
