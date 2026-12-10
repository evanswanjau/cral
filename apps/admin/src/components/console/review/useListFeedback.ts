import { useEffect, useRef, useState } from "react";

/**
 * Feedback for a review list with row actions (parts Reports and Reviews,
 * Phase 7 O2c2): the toast and its one timer (cleared on a new toast and
 * on leaving); the page's one alert brought into view when a failure
 * lands, wherever the reviewer has scrolled; and focus moved to the page
 * heading after a row action succeeds, since the row's own buttons are
 * gone (the note closed, or the row left the filter).
 */
export function useListFeedback(actionError: string | null) {
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const alertRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!actionError) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    alertRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [actionError]);

  const flash = (text: string, dot: string) => {
    window.clearTimeout(timer.current);
    setToast({ text, dot });
    timer.current = window.setTimeout(() => setToast(null), 3600);
  };
  const focusHeading = () => {
    window.setTimeout(() => headingRef.current?.focus(), 0);
  };

  return { toast, flash, alertRef, headingRef, focusHeading };
}
