import { useEffect, useRef } from "react";
import { Button, Field, IconButton, Select } from "@cral/ui/v2";
import { LINE_KINDS, LINE_LABELS, type LineKind } from "../../lib/garage-api.js";
import { MAX_LINES, MAX_LINE_TEXT, blankLine, type LineDraft } from "../../lib/garage-view.js";
import "./garage.css";

const KIND_OPTIONS = LINE_KINDS.map((k) => ({ value: k, label: LINE_LABELS[k] }));

/**
 * A quote's lines (Phase 7 M6b), props only: type, what it is and the
 * amount in whole shillings (sent as integer cents). Shared by the first
 * quote and, later, extra work on a job. A failing line is marked invalid
 * and pointed at the form's error. After a remove, focus moves to the next
 * remove button, or "Add a line". Not from a canvas file: v2 tokens.
 */
export function QuoteLinesEditor({
  lines,
  onChange,
  invalid,
  errorId,
}: {
  lines: LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  /** Per line: true where the line stops a send. */
  invalid?: boolean[] | undefined;
  /** The form's error message, for `aria-describedby`. */
  errorId?: string | undefined;
}): JSX.Element {
  const listRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<number | null>(null);
  useEffect(() => {
    const i = focusAfter.current;
    if (i === null) return;
    focusAfter.current = null;
    const removes = listRef.current?.querySelectorAll<HTMLButtonElement>(".m-gq-line > button");
    (removes?.[i] ?? addRef.current?.querySelector("button"))?.focus();
  }, [lines.length]);

  const set = (i: number, patch: Partial<LineDraft>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const remove = (i: number) => {
    focusAfter.current = i;
    onChange(lines.filter((_, j) => j !== i));
  };
  return (
    <>
      <ul className="m-gq-lines" ref={listRef}>
        {lines.map((l, i) => {
          const bad = invalid?.[i] ?? false;
          const aria = { "aria-invalid": bad || undefined, "aria-describedby": bad ? errorId : undefined };
          return (
            <li key={i} className="m-gq-line">
              <div className="m-gq-line__fields">
                <Select label="Type" value={l.kind} options={KIND_OPTIONS} onChange={(e) => set(i, { kind: e.target.value as LineKind })} />
                <Field
                  label="What it is"
                  value={l.description}
                  maxLength={MAX_LINE_TEXT}
                  placeholder="Oil filter"
                  {...aria}
                  onChange={(e) => set(i, { description: e.target.value })}
                />
                <Field
                  label="Amount, KES"
                  inputMode="numeric"
                  maxLength={9}
                  value={l.shillings}
                  {...aria}
                  onChange={(e) => set(i, { shillings: e.target.value.replace(/\D/g, "") })}
                />
              </div>
              <IconButton icon="x" label={`Remove line ${i + 1}`} onClick={() => remove(i)} />
            </li>
          );
        })}
      </ul>
      <div ref={addRef}>
        <Button variant="secondary" size="sm" disabled={lines.length >= MAX_LINES} onClick={() => onChange([...lines, blankLine()])}>
          Add a line
        </Button>
        {lines.length >= MAX_LINES && <p className="m-vh__muted">Up to {MAX_LINES} lines.</p>}
      </div>
    </>
  );
}
