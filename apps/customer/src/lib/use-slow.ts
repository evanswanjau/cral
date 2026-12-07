import { useEffect, useState } from "react";

/** True once a load has run past 3 s (spec 7: a slow-network state). Shared by `/hire` (C1) and the detail page (C2). */
export function useSlow(loading: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(t);
  }, [loading]);
  return slow;
}
