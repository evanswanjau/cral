import { Icon, type IconName } from "./icons.js";

export type StatusTone = "pending" | "review" | "verified" | "rejected" | "boosted";

const GLYPH: Record<StatusTone, IconName> = {
  pending: "clock",
  review: "eye",
  verified: "check",
  rejected: "x",
  boosted: "spark",
};

/**
 * The five brand states, glyph + word, never colour alone. Same tones and
 * meaning as v1; v2 adds the glyph. "boosted" is skewed -14°, the label
 * counter-skewed upright (paid, never trust).
 */
export function StatusBadge({ tone, label }: { tone: StatusTone; label: string }): JSX.Element {
  return (
    <span className={`cr-status cr-status--${tone}`} data-tone={tone}>
      <span className="cr-status__inner">
        <Icon name={GLYPH[tone]} size={14} />
        {label}
      </span>
    </span>
  );
}
