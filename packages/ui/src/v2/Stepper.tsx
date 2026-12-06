import { Icon } from "./icons.js";

export interface StepperProps {
  steps: string[];
  /** Index of the step the person is on. */
  current: number;
  label: string;
  /** Lets a person go back to a step they have done. */
  onStep?: (index: number) => void;
}

/**
 * Carvana-style numbered steps: done steps show a check and can be
 * revisited, the current one is filled, later ones are quiet. A thin bar
 * under the row fills as steps are done.
 */
export function Stepper({ steps, current, label, onStep }: StepperProps): JSX.Element {
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 100;
  return (
    <nav className="cr-stepper" aria-label={label}>
      <ol className="cr-stepper__list">
        {steps.map((s, i) => {
          const state = i < current ? "done" : i === current ? "current" : "next";
          const body = (
            <>
              <span className="cr-stepper__dot" aria-hidden="true">
                {state === "done" ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <span className="cr-stepper__label">{s}</span>
            </>
          );
          return (
            <li key={s} className={`cr-stepper__step is-${state}`} aria-current={state === "current" ? "step" : undefined}>
              {state === "done" && onStep ? (
                <button type="button" className="cr-stepper__btn" onClick={() => onStep(i)}>
                  {body}
                  <span className="cr-visually-hidden">, done, go back</span>
                </button>
              ) : (
                <span className="cr-stepper__btn">{body}</span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="cr-stepper__caption" aria-hidden="true">
        Step {current + 1} of {steps.length}
        {current < steps.length - 1 ? ` - next: ${steps[current + 1]}` : ""}
      </p>
      <span className="cr-stepper__track" aria-hidden="true">
        <span className="cr-stepper__fill" style={{ width: `${pct}%` }} />
      </span>
    </nav>
  );
}
