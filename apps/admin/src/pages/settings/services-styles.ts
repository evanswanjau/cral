import type { CSSProperties } from "react";

/** The Services tab's card styles, shared by its two cards. */
export const S = {
  card: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, padding: "20px 22px" },
  h2: { margin: "0 0 6px", font: "600 18px/1.25 Archivo,sans-serif", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373", maxWidth: 680 },
  row: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    flexWrap: "wrap",
    padding: "12px 14px",
    border: "1px solid #E4E7EC",
    borderRadius: 10,
  },
  label: { font: "600 15px/1.3 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  note: { font: "400 13px/1.45 'Instrument Sans',sans-serif", color: "#5A6373" },
  state: { marginLeft: "auto", font: "600 13px/1 'Instrument Sans',sans-serif", whiteSpace: "nowrap" },
  button: {
    minHeight: 44,
    padding: "0 16px",
    border: "1px solid #0F23A8",
    borderRadius: "var(--r)",
    background: "#FFFFFF",
    color: "#0F23A8",
    font: "600 13px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
} satisfies Record<string, CSSProperties>;
