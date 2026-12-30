import type { StatusTone } from "@cral/ui/v2";

/** A status tone as the table badge's colour (`components/ui/badge.tsx`). The word always goes with it. */
export function toneVariant(tone: StatusTone): "green" | "blue" | "amber" | "red" | "grey" {
  switch (tone) {
    case "verified":
      return "green";
    case "review":
      return "blue";
    case "pending":
      return "amber";
    case "rejected":
      return "red";
    default:
      return "grey";
  }
}
