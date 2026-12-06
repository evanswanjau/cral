export interface PlateProps {
  /** A human ref: `CB-261206-014` (booking), `H-…` (listing), `S-…` (sale). */
  value: string;
  /** Plays the stamp on mount (and whenever `stampKey` changes). */
  stamp?: boolean;
  stampKey?: string | number;
  size?: "md" | "lg";
  /** Spoken prefix, e.g. "Booking". */
  kind?: string;
}

/**
 * The booking/listing/sale ref drawn as a number plate: white face, ink
 * border and inner rule, Plex Mono caps, two rivets. No flag, band or crest,
 * so it never passes for an official mark - it is a styled ref, not a trust
 * claim. Long refs shrink to fit by container query.
 *
 * `stamp`: drops in from above, lands with a little overshoot and an ink
 * ring pulses once (about 560 ms). Reduced motion: it is simply there.
 */
export function Plate({ value, stamp = false, stampKey, size = "md", kind = "Reference" }: PlateProps): JSX.Element {
  return (
    <span className={`cr-plate-wrap cr-plate-wrap--${size}`}>
      <span
        key={stamp ? (stampKey ?? value) : undefined}
        className={stamp ? "cr-plate is-stamped" : "cr-plate"}
        role="img"
        aria-label={`${kind} ${value.split("").join(" ")}`}
      >
        <span className="cr-plate__rivet" aria-hidden="true" />
        <span className="cr-plate__text" aria-hidden="true">
          {value}
        </span>
        <span className="cr-plate__rivet" aria-hidden="true" />
      </span>
    </span>
  );
}
