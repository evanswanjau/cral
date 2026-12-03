import type { CSSProperties } from "react";
import { color, font } from "@cral/ui";

/**
 * The "Sample listing" mark (owner's call, 2026-12-03,
 * `docs/decisions/admin-ops.md` "Sample listings on production"). A sample
 * merchant's car, driver or part is shown so the store isn't empty, and is
 * always labelled as one: the API refuses to book or sell it whatever this
 * component does. Neutral greys from `tokens.ts`, not a status colour - it
 * is not a state a real listing moves through. Not from a design canvas.
 */
export function SampleTag({ style }: { style?: CSSProperties }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "4px 10px",
        background: color.neutral[900],
        borderRadius: 999,
        font: `600 11px/1.4 ${font.sans}`,
        color: "#FFFFFF",
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      Sample listing
    </span>
  );
}

/** The line a detail page shows in place of its book or buy button. */
export function SampleNotice({ what }: { what: "car" | "driver" | "part" }) {
  const verb = what === "part" ? "bought" : "booked";
  return (
    <div
      role="note"
      style={{
        padding: "12px 14px",
        background: color.neutral[100],
        border: `1px solid ${color.neutral[200]}`,
        borderRadius: 10,
        font: `400 14px/1.5 ${font.sans}`,
        color: color.neutral[700],
      }}
    >
      <strong style={{ fontWeight: 600, color: color.neutral[900] }}>Sample listing.</strong> This {what} shows what CRAL
      offers and can't be {verb}.
    </div>
  );
}
