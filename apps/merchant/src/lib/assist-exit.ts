import { endAssist } from "./assist.js";
import { setSession } from "./auth.js";
import { clearOnboardingBuffers } from "./onboarding-buffers.js";

/**
 * Leaving an assist session (Phase 7 M10b1): end it on the server when it
 * may still be live (a failure is fine: ended or expired already), then
 * drop this device's copy of the owner's draft and picked offers (the
 * localStorage buffers, which outlive the tab on an agent's machine) and
 * the tab's assist token. The caller then goes to `/assist?ended=1`.
 * Kept apart from `lib/assist.ts`, which `onboarding-draft.ts` imports.
 */
export async function leaveAssist({ end }: { end: boolean }): Promise<void> {
  if (end) {
    try {
      await endAssist();
    } catch {
      // Ended or expired already: leaving is still right.
    }
  }
  clearOnboardingBuffers();
  setSession(null);
}
