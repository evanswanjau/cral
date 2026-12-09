/**
 * Moved to `components/form/RateField.tsx` (v2) in Phase 7 M10a2. This
 * re-export keeps onboarding's Vehicles step and `rate.test.ts` importing
 * from here until M10c removes it. `COMMISSION_PCT` is gone: nothing
 * imported it, and no percentage reaches a view (`lib/rate-view.ts`).
 */
export { RateField, grossFromNet, netFromGross } from "../form/RateField.js";
