import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import "./form.css";

/**
 * Free-text input with suggestions.
 *
 * Deliberately *not* a select: the typed value is always what gets stored,
 * and the list only offers shortcuts. A merchant whose vehicle isn't in the
 * catalogue just keeps typing - the logbook is the authority, not our list.
 *
 * On v2 since Phase 7 M10a2 (moved from `components/onboarding/`, which
 * re-exports it until M10c): the input sits in a `cr-field__box`, takes
 * its id and ARIA from the `FormRow` around it (`aria` = `rowAria(...)`),
 * points `aria-activedescendant` at the highlighted option (none until an
 * arrow key picks one, so Enter keeps what was typed), scrolls it into
 * view, and closes on blur and on Escape. While the list is open, Escape
 * in this input is caught on `window` in the capture phase (before a v2
 * `Sheet`'s document listener), so it closes the list, not the sheet.
 * Options are 44 px rows; "no match" is a status line outside the list.
 * Without a row (onboarding until M10c), `label` names the input and list.
 * Not from a canvas or preview screen: v2 tokens.
 */
export function Combobox({
  value,
  onChange,
  options,
  defaultOptions,
  placeholder,
  error,
  emptyHint,
  aria,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  /**
   * Shown before anything is typed, instead of the first 8 of `options`.
   * Falls back to `options` itself when not given.
   */
  defaultOptions?: string[];
  placeholder?: string;
  error?: boolean;
  /** Shown when nothing matches, to make clear free text is accepted. */
  emptyHint?: string;
  /** The input's id and ARIA from the row around it, so its label and message are linked. */
  aria?: { id: string; "aria-required"?: true; "aria-invalid"?: true; "aria-describedby"?: string };
  /** The field's name when there is no row to link (`aria` absent): names the input and the list. */
  label?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  // -1: nothing highlighted, so Enter keeps the typed text.
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (i: number) => `${listId}-opt-${i}`;

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) {
      // Nothing typed yet: the curated list, alphabetical, not a slice of
      // whatever happens to sort first in the full catalogue.
      return [...(defaultOptions ?? options)].sort((a, b) => a.localeCompare(b)).slice(0, 8);
    }
    const pool = options.filter((o) => o.toLowerCase().includes(q));
    // Prefix matches first - typing "co" should surface Corolla before Probox.
    return [...pool]
      .sort((a, b) => {
        const ap = a.toLowerCase().startsWith(q) ? 0 : 1;
        const bp = b.toLowerCase().startsWith(q) ? 0 : 1;
        return ap - bp || a.localeCompare(b);
      })
      .slice(0, 8);
  }, [value, options, defaultOptions]);

  // Escape while open: close the list only. Window capture runs before useDialog's document capture.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && e.target === inputRef.current) {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  // Keep the highlighted option in view as the arrows move through a scrolled list.
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function commit(v: string) {
    onChange(v);
    setOpen(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) {
        setOpen(true);
        return;
      }
      e.preventDefault();
      setActive((i) => {
        const n = matches.length;
        if (n === 0) return -1;
        if (e.key === "ArrowDown") return (i + 1) % n;
        return i <= 0 ? n - 1 : i - 1;
      });
    } else if (e.key === "Enter") {
      // Only steal Enter when a suggestion is genuinely highlighted, so
      // typing a custom value and pressing Enter doesn't overwrite it.
      if (open && active >= 0 && matches[active]) {
        e.preventDefault();
        commit(matches[active]);
      }
    } else if (e.key === "Escape") {
      // Normally caught by the window listener above; kept for safety.
      setOpen(false);
    }
  }

  const activeId = open && active >= 0 && matches[active] ? optionId(active) : undefined;
  const invalid = error || aria?.["aria-invalid"];
  const showHint = open && matches.length === 0;
  const named = aria ? {} : label ? { "aria-label": label } : {};

  return (
    <div className="m-form__combo">
      <div className="cr-field__box">
        <input
          ref={inputRef}
          className="cr-field__input"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => {
            setActive(-1);
            setOpen(true);
          }}
          // A click after Escape reopens the list (focus alone wouldn't).
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          {...named}
          {...(aria ?? {})}
          aria-invalid={invalid ? true : undefined}
        />
      </div>
      {open && matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="m-form__combo-list"
          {...(aria ? { "aria-labelledby": `${aria.id}-label` } : named)}
          // Keeps focus in the input while the list is used with a pointer.
          onMouseDown={(e) => e.preventDefault()}
        >
          {matches.map((o, i) => (
              <li
                key={o}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={i === active ? "m-form__combo-opt is-active" : "m-form__combo-opt"}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  // mousedown, not click - the input's blur would close the
                  // list before a click ever lands.
                  e.preventDefault();
                  commit(o);
                }}
              >
                {o}
              </li>
            ))}
        </ul>
      )}
      {/* Always mounted so the words are announced when they appear. */}
      <p role="status" className={showHint ? "m-form__combo-list m-form__combo-empty" : "cr-visually-hidden"}>
        {showHint ? (emptyHint ?? "No match - your typed value is kept.") : ""}
      </p>
    </div>
  );
}
