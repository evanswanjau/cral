/**
 * This device's onboarding buffers in localStorage: the draft
 * (`onboarding-draft.ts`, `cral-merchant-onboarding-v3`) and the offers
 * picked at step 1 (`onboarding-offer.ts`, `cral-merchant-offers-v1`),
 * each keyed per user (`<prefix>:<userId>`) or bare. Phase 7 M10b1: an
 * assist session clears both when it starts and when it ends, so one
 * owner's details never stay on an agent's machine or reach the next
 * owner. Prefixes mirror those two files (a test saves through them and
 * checks these clear them). No imports: `lib/assist.ts` uses this, and
 * `onboarding-draft.ts` imports `lib/assist.ts`.
 */
const PREFIXES = ["cral-merchant-onboarding-v3", "cral-merchant-offers-v1"];

export function clearOnboardingBuffers(): void {
  try {
    const store = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && PREFIXES.some((p) => k === p || k.startsWith(`${p}:`))) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
