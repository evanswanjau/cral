import type { CSSProperties } from "react";
import { Icon, type IconName } from "./icons.js";

export const HIRE_STOPS = ["Asked", "Owner said yes", "Paid", "Handover", "Returned"] as const;

export interface BookingRoadProps {
  stops: readonly string[];
  /** Index of the stop the booking is at now. */
  current: number;
  /** e.g. "Booking progress". */
  label: string;
  /** The vehicle that drives along it. */
  vehicle?: IconName;
  /** Optional time or note under a stop, by index. */
  notes?: Partial<Record<number, string>>;
}

/**
 * Booking as a road: an asphalt line with a dashed centre line, real stops
 * along it, the travelled part painted Cruz blue and a small car that
 * drives to the current stop (up to 600 ms). It turns vertical when its own
 * box is narrow (container query), so phone labels never squash.
 */
export function BookingRoad({ stops, current, label, vehicle = "car", notes }: BookingRoadProps): JSX.Element {
  const n = Math.max(1, stops.length - 1);
  const at = Math.max(0, Math.min(stops.length - 1, current));
  const style = { "--cr-road-p": at / n, "--cr-road-n": stops.length } as CSSProperties;
  return (
    <div className="cr-road-wrap">
      <div className="cr-road" style={style}>
        <div className="cr-road__lane" aria-hidden="true">
          <span className="cr-road__done" />
          <span className="cr-road__car">
            <Icon name={vehicle} size={18} />
          </span>
        </div>
        <ol className="cr-road__stops" aria-label={label}>
          {stops.map((s, i) => {
            const state = i < at ? "done" : i === at ? "current" : "next";
            const note = notes?.[i];
            return (
              <li key={s} className={`cr-road__stop is-${state}`} aria-current={state === "current" ? "step" : undefined}>
                <span className="cr-road__pin" aria-hidden="true">
                  {state === "done" && <Icon name="check" size={12} />}
                </span>
                <span className="cr-road__name">
                  {s}
                  <span className="cr-visually-hidden">{state === "done" ? ", done" : state === "current" ? ", now" : ""}</span>
                </span>
                {note && <span className="cr-road__note">{note}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
