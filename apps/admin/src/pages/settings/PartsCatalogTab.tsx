import { useState, type CSSProperties, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import {
  createCategory,
  createMake,
  createModel,
  fetchCategories,
  fetchMakes,
  updateCategory,
  updateMake,
  updateModel,
  type AdminCategory,
  type AdminMake,
  type AdminModel,
  type ListStatus,
} from "../../lib/parts-catalog-api.js";

/**
 * Settings -> Parts catalogue (Phase 5 PT3, `docs/decisions/parts.md`). CRAL
 * owns two lists the parts store is built on: the category tree merchants
 * file products under, and the make/model list that fitment and "fits my
 * car" use. `admin_super` only, like Team. Nothing is deleted: a row is
 * hidden, so products and cars that point at it keep working.
 *
 * Not from a canvas (none covers this tab): built from tokens.ts and the
 * Team tab's idiom, flagged for a swap if a Settings canvas turns up.
 */

type Modal =
  | { kind: "category"; parent: AdminCategory | null }
  | { kind: "rename-category"; category: AdminCategory }
  | { kind: "make" }
  | { kind: "rename-make"; make: AdminMake }
  | { kind: "model"; make: AdminMake }
  | { kind: "rename-model"; model: AdminModel }
  | null;

const errText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

export function PartsCatalogTab(): JSX.Element {
  const qc = useQueryClient();
  const [section, setSection] = useState<"categories" | "makes">("categories");
  const [modal, setModal] = useState<Modal>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  const flash = (text: string, dot = "#0B8A5B") => {
    setToast({ text, dot });
    window.setTimeout(() => setToast(null), 3600);
  };

  const cats = useQuery({ queryKey: ["admin", "part-categories"], queryFn: fetchCategories });
  const makes = useQuery({ queryKey: ["admin", "vehicle-makes"], queryFn: fetchMakes });
  const refreshCats = () => qc.invalidateQueries({ queryKey: ["admin", "part-categories"] });
  const refreshMakes = () => qc.invalidateQueries({ queryKey: ["admin", "vehicle-makes"] });

  const catMut = useMutation({
    mutationFn: (v: { id: string; patch: Parameters<typeof updateCategory>[1] }) => updateCategory(v.id, v.patch),
    onSuccess: () => {
      void refreshCats();
      setModal(null);
      flash("Saved.");
    },
    onError: (e) => flash(errText(e, "That didn't save."), "#D81E32"),
  });
  const makeMut = useMutation({
    mutationFn: (v: { id: string; patch: { name?: string; status?: ListStatus } }) => updateMake(v.id, v.patch),
    onSuccess: () => {
      void refreshMakes();
      setModal(null);
      flash("Saved.");
    },
    onError: (e) => flash(errText(e, "That didn't save."), "#D81E32"),
  });
  const modelMut = useMutation({
    mutationFn: (v: { id: string; patch: { name?: string; status?: ListStatus } }) => updateModel(v.id, v.patch),
    onSuccess: () => {
      void refreshMakes();
      setModal(null);
      flash("Saved.");
    },
    onError: (e) => flash(errText(e, "That didn't save."), "#D81E32"),
  });
  const createMut = useMutation({
    mutationFn: async (v: { modal: NonNullable<Modal>; name: string }) => {
      const m = v.modal;
      if (m.kind === "category") return createCategory({ name: v.name, parent_id: m.parent?.id ?? null });
      if (m.kind === "make") return createMake(v.name);
      if (m.kind === "model") return createModel(m.make.id, v.name);
      throw new Error("unreachable");
    },
    onSuccess: (_r, v) => {
      if (v.modal.kind === "category") void refreshCats();
      else void refreshMakes();
      setModal(null);
      flash("Added.");
    },
  });

  function submitName(name: string) {
    if (!modal) return;
    if (modal.kind === "rename-category") return catMut.mutate({ id: modal.category.id, patch: { name } });
    if (modal.kind === "rename-make") return makeMut.mutate({ id: modal.make.id, patch: { name } });
    if (modal.kind === "rename-model") return modelMut.mutate({ id: modal.model.id, patch: { name } });
    createMut.mutate({ modal, name });
  }

  const flip = (s: ListStatus): ListStatus => (s === "active" ? "hidden" : "active");

  return (
    <div>
      <div style={S.headRow}>
        <p style={S.lede}>
          The lists the parts store is built on. Merchants file products under these categories, and customers match
          parts to their car by make and model. Hide a row instead of removing it: products and cars that use it keep
          working.
        </p>
        <button
          type="button"
          style={S.primaryBtn}
          onClick={() => setModal(section === "categories" ? { kind: "category", parent: null } : { kind: "make" })}
        >
          {section === "categories" ? "Add category" : "Add make"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14 }} role="tablist" aria-label="Lists">
        {(
          [
            ["categories", "Categories"],
            ["makes", "Makes and models"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => setSection(key)}
            style={{
              ...S.chip,
              background: section === key ? "#0F23A8" : "#FFFFFF",
              color: section === key ? "#FFFFFF" : "#333B4A",
              borderColor: section === key ? "#0F23A8" : "#E4E7EC",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {toast && (
        <div style={S.toast}>
          <span style={{ ...S.toastDot, background: toast.dot }} />
          {toast.text}
        </div>
      )}

      {section === "categories" && (
        <div style={S.tableWrap}>
          {cats.isLoading && <div style={S.empty}>Loading categories…</div>}
          {cats.error && <div style={S.empty}>Couldn't load the categories. Try again.</div>}
          {cats.data && cats.data.data.length === 0 && <div style={S.empty}>No categories yet.</div>}
          {cats.data?.data.map((top) => (
            <div key={top.id} style={{ borderBottom: "1px solid #E4E7EC" }}>
              <CategoryRow
                c={top}
                top
                onRename={() => setModal({ kind: "rename-category", category: top })}
                onToggleStatus={() => catMut.mutate({ id: top.id, patch: { status: flip(top.status) } })}
                onToggleUsed={() => catMut.mutate({ id: top.id, patch: { used_allowed: !top.used_allowed } })}
                onAddChild={() => setModal({ kind: "category", parent: top })}
              />
              {top.children.map((c) => (
                <CategoryRow
                  key={c.id}
                  c={c}
                  hiddenByParent={top.status === "hidden"}
                  onRename={() => setModal({ kind: "rename-category", category: c })}
                  onToggleStatus={() => catMut.mutate({ id: c.id, patch: { status: flip(c.status) } })}
                  onToggleUsed={() => catMut.mutate({ id: c.id, patch: { used_allowed: !c.used_allowed } })}
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {section === "makes" && (
        <div style={S.tableWrap}>
          {makes.isLoading && <div style={S.empty}>Loading makes…</div>}
          {makes.error && <div style={S.empty}>Couldn't load the makes. Try again.</div>}
          {makes.data && makes.data.data.length === 0 && <div style={S.empty}>No makes yet.</div>}
          {makes.data?.data.map((m) => (
            <div key={m.id} style={{ borderBottom: "1px solid #E4E7EC", padding: "12px 18px" }}>
              <div style={S.lineRow}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flexWrap: "wrap" }}>
                  <span style={{ ...S.name, opacity: m.status === "hidden" ? 0.55 : 1 }}>{m.name}</span>
                  <StatusBadge status={m.status} />
                  <span style={S.sub}>{m.models.length} models</span>
                </div>
                <div style={S.actions}>
                  <button type="button" style={S.smallBtn} onClick={() => setModal({ kind: "model", make: m })}>
                    Add model
                  </button>
                  <button type="button" style={S.smallBtn} onClick={() => setModal({ kind: "rename-make", make: m })}>
                    Rename
                  </button>
                  <button type="button" style={S.smallBtn} onClick={() => makeMut.mutate({ id: m.id, patch: { status: flip(m.status) } })}>
                    {m.status === "active" ? "Hide" : "Show"}
                  </button>
                </div>
              </div>
              {m.models.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                  {m.models.map((md) => (
                    <span key={md.id} style={{ ...S.modelChip, opacity: md.status === "hidden" || m.status === "hidden" ? 0.55 : 1 }}>
                      <span>{md.name}</span>
                      {md.status === "hidden" && <span style={S.hiddenMark}>HIDDEN</span>}
                      <button type="button" style={S.chipAction} onClick={() => setModal({ kind: "rename-model", model: md })}>
                        Rename
                      </button>
                      <button
                        type="button"
                        style={S.chipAction}
                        onClick={() => modelMut.mutate({ id: md.id, patch: { status: flip(md.status) } })}
                      >
                        {md.status === "active" ? "Hide" : "Show"}
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modal && (
        <NameModal
          title={titleOf(modal)}
          initial={initialOf(modal)}
          pending={createMut.isPending || catMut.isPending || makeMut.isPending || modelMut.isPending}
          error={createMut.error ? errText(createMut.error, "That didn't save.") : null}
          onClose={() => {
            createMut.reset();
            setModal(null);
          }}
          onSubmit={submitName}
        />
      )}
    </div>
  );
}

function titleOf(m: NonNullable<Modal>): string {
  switch (m.kind) {
    case "category":
      return m.parent ? `Add a category under ${m.parent.name}` : "Add a top-level category";
    case "rename-category":
      return `Rename ${m.category.name}`;
    case "make":
      return "Add a make";
    case "rename-make":
      return `Rename ${m.make.name}`;
    case "model":
      return `Add a ${m.make.name} model`;
    case "rename-model":
      return `Rename ${m.model.name}`;
  }
}

function initialOf(m: NonNullable<Modal>): string {
  if (m.kind === "rename-category") return m.category.name;
  if (m.kind === "rename-make") return m.make.name;
  if (m.kind === "rename-model") return m.model.name;
  return "";
}

function CategoryRow({
  c,
  top = false,
  hiddenByParent = false,
  onRename,
  onToggleStatus,
  onToggleUsed,
  onAddChild,
}: {
  c: AdminCategory;
  top?: boolean;
  hiddenByParent?: boolean;
  onRename: () => void;
  onToggleStatus: () => void;
  onToggleUsed: () => void;
  onAddChild?: () => void;
}): JSX.Element {
  const dim = c.status === "hidden" || hiddenByParent;
  return (
    <div style={{ ...S.lineRow, padding: top ? "12px 18px" : "9px 18px 9px 40px", background: top ? "#FFFFFF" : "#FAFBFC" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flexWrap: "wrap", opacity: dim ? 0.55 : 1 }}>
        <span style={top ? S.name : S.childName}>{c.name}</span>
        <span style={S.slug}>{c.slug}</span>
        <StatusBadge status={c.status} />
        {!c.used_allowed && <span style={S.newOnly}>NEW ONLY</span>}
      </div>
      <div style={S.actions}>
        {onAddChild && (
          <button type="button" style={S.smallBtn} onClick={onAddChild}>
            Add sub-category
          </button>
        )}
        <button type="button" style={S.smallBtn} onClick={onToggleUsed}>
          {c.used_allowed ? "Stop used parts" : "Allow used parts"}
        </button>
        <button type="button" style={S.smallBtn} onClick={onRename}>
          Rename
        </button>
        <button type="button" style={S.smallBtn} onClick={onToggleStatus}>
          {c.status === "active" ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: ListStatus }): JSX.Element {
  const hidden = status === "hidden";
  return (
    <span
      style={{
        ...S.badge,
        background: hidden ? "#F1F3F6" : "#DDF3E9",
        borderColor: hidden ? "#E4E7EC" : "#A8DEC7",
        color: hidden ? "#5A6373" : "#076945",
      }}
    >
      {hidden ? "HIDDEN" : "ACTIVE"}
    </span>
  );
}

function NameModal({
  title,
  initial,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  title: string;
  initial: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}): JSX.Element {
  const [name, setName] = useState(initial);
  const ok = name.trim().length >= 1;
  return (
    <Overlay onClose={onClose}>
      <h2 style={S.modalTitle}>{title}</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !pending) onSubmit(name.trim());
        }}
      >
        <label style={{ display: "grid", gap: 5 }}>
          <span style={S.fieldLabel}>Name</span>
          <input style={S.input} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} />
        </label>
        {error && <p style={S.errorText}>{error}</p>}
        <div style={S.modalActions}>
          <button type="button" style={S.secondaryBtn} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" style={S.primaryBtn} disabled={!ok || pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function Overlay({ onClose, children }: { onClose: () => void; children: ReactNode }): JSX.Element {
  return (
    <div style={S.overlay} onClick={onClose}>
      <div style={S.modal} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

const S = {
  headRow: { display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 16 },
  lede: { margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373", maxWidth: 620 },
  primaryBtn: {
    height: 44,
    padding: "0 18px",
    background: "#0F23A8",
    color: "#FFFFFF",
    border: "none",
    borderRadius: "var(--r)",
    font: "600 14px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  secondaryBtn: {
    height: 44,
    padding: "0 16px",
    background: "#FFFFFF",
    color: "#1A1F2B",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r)",
    font: "600 14px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  smallBtn: {
    height: 32,
    padding: "0 10px",
    background: "#FFFFFF",
    color: "#333B4A",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r-sm)",
    font: "600 11px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  chip: {
    height: 34,
    padding: "0 14px",
    border: "1px solid",
    borderRadius: 999,
    font: "600 12px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  toast: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 14px",
    marginBottom: 14,
    background: "#FFFFFF",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r)",
    font: "500 13px/1.4 'Instrument Sans',sans-serif",
    color: "#1A1F2B",
  },
  toastDot: { width: 8, height: 8, borderRadius: 999, flex: "none" },
  tableWrap: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: "var(--r-lg)", overflow: "hidden" },
  lineRow: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" },
  actions: { display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" },
  name: { font: "600 14px/1.3 Archivo,sans-serif", color: "#1A1F2B" },
  childName: { font: "500 13px/1.3 'Instrument Sans',sans-serif", color: "#333B4A" },
  slug: { font: "400 11px/1.3 'IBM Plex Mono',monospace", color: "#9AA2B0" },
  sub: { font: "400 12px/1.4 'Instrument Sans',sans-serif", color: "#838C9B" },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 9px",
    border: "1px solid",
    borderRadius: 999,
    font: "600 10px/1.5 'IBM Plex Mono',monospace",
    letterSpacing: ".05em",
  },
  newOnly: {
    padding: "2px 8px",
    background: "#F1F3F6",
    borderRadius: 999,
    font: "600 10px/1.5 'IBM Plex Mono',monospace",
    letterSpacing: ".05em",
    color: "#333B4A",
  },
  modelChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 6px 4px 10px",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r-sm)",
    font: "500 12px/1.4 'Instrument Sans',sans-serif",
    color: "#1A1F2B",
  },
  hiddenMark: { font: "600 9px/1 'IBM Plex Mono',monospace", letterSpacing: ".05em", color: "#5A6373" },
  chipAction: {
    padding: "2px 4px",
    background: "none",
    border: "none",
    font: "600 11px/1 'Instrument Sans',sans-serif",
    color: "#0F23A8",
    cursor: "pointer",
  },
  empty: { padding: "28px 18px", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#838C9B" },
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(11,15,26,.44)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    zIndex: 80,
  },
  modal: {
    width: "100%",
    maxWidth: 440,
    background: "#FFFFFF",
    borderRadius: "var(--r-lg)",
    padding: 22,
    boxShadow: "0 24px 60px -18px rgba(11,15,26,.35)",
  },
  modalTitle: { margin: "0 0 14px", font: "600 18px/1.3 Archivo,sans-serif", color: "#1A1F2B" },
  modalActions: { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 },
  fieldLabel: { font: "600 11px/1 'IBM Plex Mono',monospace", letterSpacing: ".04em", color: "#5A6373" },
  input: {
    height: 42,
    padding: "0 12px",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r)",
    font: "400 14px/1 'Instrument Sans',sans-serif",
    color: "#1A1F2B",
    width: "100%",
    boxSizing: "border-box",
  },
  errorText: { margin: "10px 0 0", font: "500 13px/1.4 'Instrument Sans',sans-serif", color: "#D81E32" },
} satisfies Record<string, CSSProperties>;
