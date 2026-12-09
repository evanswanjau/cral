import { useRef, useState } from "react";
import { Button, Chip, StatusBadge } from "@cral/ui/v2";
import type { AccountDocKind, ProfileDocument } from "../../lib/settings-api.js";
import { docStatus } from "../../lib/vehicle-view.js";
import { docAction, docLine, docState, docsFoot } from "../../lib/settings-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * The account's documents on v2 (Phase 7 M9a), props only. A company
 * switches between its company documents and the contact person's own. A
 * rejected or expiring file can always be replaced (straight back to a
 * reviewer); others only while the fields are editable. Not from a canvas
 * file: v2 tokens.
 */
export function AccountDocs({
  documents,
  isCompany,
  canEdit,
  pending = false,
  online,
  uploading,
  opening,
  onUpload,
  onView,
}: {
  documents: ProfileDocument[];
  isCompany: boolean;
  canEdit: boolean;
  /** A profile change waits for review: no "Request a change" button above. */
  pending?: boolean;
  online: boolean;
  /** The kind being uploaded, if any. */
  uploading: AccountDocKind | null;
  /** The document being opened, if any. */
  opening: string | null;
  onUpload: (kind: AccountDocKind, file: File) => void;
  onView: (documentId: string) => void;
}): JSX.Element {
  const [group, setGroup] = useState<"business" | "personal">(isCompany ? "business" : "personal");
  const shown = isCompany ? documents.filter((d) => d.group === group) : documents;
  return (
    <section className="m-vh-card" aria-labelledby="m-set-docs">
      <div>
        <h2 className="m-vh-card__title" id="m-set-docs">
          Account documents
        </h2>
        <p className="m-vh__muted">Checked once for the account, apart from each vehicle's papers.</p>
      </div>
      {isCompany && (
        <div className="m-set-pick" role="group" aria-label="Which documents">
          <div className="m-set-pick__chips">
            <Chip selected={group === "business"} onClick={() => setGroup("business")}>
              Company documents
            </Chip>
            <Chip selected={group === "personal"} onClick={() => setGroup("personal")}>
              My documents
            </Chip>
          </div>
        </div>
      )}
      <div>
        {shown.map((d) => (
          <DocRow
            key={d.kind}
            doc={d}
            canEdit={canEdit}
            online={online}
            uploading={uploading === d.kind}
            busy={uploading !== null}
            opening={opening === d.document_id}
            onUpload={onUpload}
            onView={onView}
          />
        ))}
      </div>
      <p className="m-vh__muted">{docsFoot(canEdit || shown.some((d) => docAction(d, false) !== null), pending)}</p>
    </section>
  );
}

function DocRow({
  doc,
  canEdit,
  online,
  uploading,
  busy,
  opening,
  onUpload,
  onView,
}: {
  doc: ProfileDocument;
  canEdit: boolean;
  online: boolean;
  uploading: boolean;
  busy: boolean;
  opening: boolean;
  onUpload: (kind: AccountDocKind, file: File) => void;
  onView: (documentId: string) => void;
}): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const state = docState(doc);
  const action = docAction(doc, canEdit);
  return (
    <div className="m-vh-doc">
      <div className="m-vh-doc__main">
        <span className="m-vh-doc__title">{doc.label}</span>
        <span className={`m-vh-doc__sub${state === "rejected" ? " is-bad" : state === "expiring" ? " is-warn" : ""}`}>{docLine(doc)}</span>
      </div>
      <StatusBadge {...docStatus(state)} />
      {(doc.document_id || action) && (
        <div className="m-vh-doc__acts">
          {doc.document_id && (
            <Button size="sm" variant="secondary" loading={opening} disabled={!online} onClick={() => onView(doc.document_id!)}>
              View
            </Button>
          )}
          {action && (
            <>
              <input
                ref={inputRef}
                type="file"
                accept="image/*,application/pdf"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) onUpload(doc.kind, file);
                }}
              />
              <Button
                size="sm"
                variant={action === "Upload a new one" || state === "missing" ? "primary" : "secondary"}
                loading={uploading}
                disabled={!online || (busy && !uploading)}
                onClick={() => inputRef.current?.click()}
              >
                {action}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
