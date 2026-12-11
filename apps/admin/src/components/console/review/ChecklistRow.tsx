import { useEffect, useId, useState } from "react";
import { Button, Icon } from "@cral/ui/v2";
import type { ChecklistItem, CheckResult } from "../../../lib/vehicles-api.js";

export type SetCheck = (itemId: string, result: CheckResult, note?: string) => void;

/**
 * One checklist line: the question, what to look for, and a Pass / Flag
 * switch. Every line needs an answer - there is no "must pass" tier any
 * more. Flagging opens a note that drops into the request-changes note;
 * clicking the active answer again clears it.
 *
 * Phase 7 O2a: on `@cral/ui/v2`, not from a canvas or preview screen (the
 * review UI is a deliberate departure, `design.md`). `locked` turns every
 * answer off (offline, or another action on the page is on its way).
 */
export function ChecklistRow({
  item,
  index,
  saving,
  locked = false,
  onSet,
}: {
  item: ChecklistItem;
  index: number;
  saving: boolean;
  locked?: boolean;
  onSet: SetCheck;
}): JSX.Element {
  const [note, setNote] = useState(item.note ?? "");
  const [noteOpen, setNoteOpen] = useState(false);
  const noteId = useId();
  useEffect(() => setNote(item.note ?? ""), [item.note]);
  const num = String(index + 1).padStart(2, "0");

  if (item.skipped) {
    return (
      <div className="ops-check is-skipped">
        <span className="ops-check__num" aria-hidden="true">
          {num}
        </span>
        <div className="ops-check__text">
          <p className="ops-check__label">{item.label}</p>
          <p className="ops-check__help">Skipped - a new upload was requested, check it again when it arrives.</p>
        </div>
      </div>
    );
  }

  const pass = item.result === "pass";
  const flag = item.result === "flag";
  const off = saving || locked;
  const set = (r: CheckResult, n?: string) => onSet(item.id, r, n);

  return (
    <div className={flag ? "ops-check is-flagged" : "ops-check"}>
      <span className={`ops-check__num${pass ? " is-pass" : flag ? " is-flag" : ""}`} aria-hidden="true">
        {pass ? <Icon name="check" size={16} /> : flag ? <Icon name="alert" size={16} /> : num}
      </span>
      <div className="ops-check__text">
        <p className="ops-check__label">{item.label}</p>
        {item.help && <p className="ops-check__help">{item.help}</p>}
        {flag && !noteOpen && (
          <button type="button" className="ops-check__noteline" onClick={() => setNoteOpen(true)} disabled={locked}>
            {item.note ? `Note: ${item.note}` : "+ Add a note for the merchant"}
          </button>
        )}
        {flag && noteOpen && (
          <div className="ops-check__note">
            <label className="cr-visually-hidden" htmlFor={noteId}>
              Note for the merchant: {item.label}
            </label>
            <textarea
              id={noteId}
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What's wrong - added to the request-changes note."
              className="ops-textarea ops-textarea--short"
            />
            <div className="ops-check__noteacts">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNote(item.note ?? "");
                  setNoteOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={off}
                onClick={() => {
                  set("flag", note.trim() || undefined);
                  setNoteOpen(false);
                }}
              >
                Save note
              </Button>
            </div>
          </div>
        )}
      </div>
      <div role="group" aria-label={`Answer: ${item.label}`} className="ops-seg">
        <button
          type="button"
          aria-pressed={pass}
          disabled={off}
          onClick={() => set(pass ? "pending" : "pass")}
          className={pass ? "ops-seg__btn is-pass" : "ops-seg__btn"}
        >
          <Icon name="check" size={16} /> Pass
        </button>
        <button
          type="button"
          aria-pressed={flag}
          disabled={off}
          onClick={() => {
            if (flag) set("pending");
            else {
              set("flag", note.trim() || undefined);
              setNoteOpen(true);
            }
          }}
          className={flag ? "ops-seg__btn is-flag" : "ops-seg__btn"}
        >
          <Icon name="alert" size={16} /> Flag
        </button>
      </div>
    </div>
  );
}
