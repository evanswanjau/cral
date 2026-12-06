import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { BookingRoad, HIRE_STOPS } from "../../src/v2/BookingRoad.js";
import { Button } from "../../src/v2/Button.js";
import { Icon, type IconName } from "../../src/v2/icons.js";
import { formatKes } from "../../src/v2/money.js";
import { Plate } from "../../src/v2/Plate.js";
import { SidePanel } from "../../src/v2/Sheet.js";
import { ClearState, Skeleton } from "../../src/v2/States.js";
import { Tabs } from "../../src/v2/Tabs.js";
import { useDialog } from "../../src/v2/useDialog.js";
import { DataRegion } from "../bits.js";
import { SampleTag, useFrame } from "../frame.js";
import { logoUrl, opsRows, queues, type OpsRole } from "../sample-data.js";

type Group = "Inbox" | "Review" | "Orders" | "Money" | "People" | "Comms";

const MENU: { group: Group; icon: IconName; items: string[] }[] = [
  { group: "Inbox", icon: "inbox", items: [] },
  { group: "Review", icon: "eye", items: ["Vehicles", "Drivers", "Outlets", "Car sales", "Parts", "Renters"] },
  { group: "Orders", icon: "receipt", items: ["Bookings", "Services", "Garage jobs and parts", "Parts orders", "Disputes"] },
  { group: "Money", icon: "wallet", items: ["Payouts", "Invoicing"] },
  { group: "People", icon: "users", items: ["Merchants", "Agent sign-ups"] },
  { group: "Comms", icon: "megaphone", items: ["Bulk email and SMS", "Templates", "Logs"] },
];

// Which groups each role sees (spec 5.3); Settings is pinned for everyone.
const ROLE_GROUPS: Record<OpsRole, Group[]> = {
  owner: ["Inbox", "Review", "Orders", "Money", "People", "Comms"],
  reviewer: ["Inbox", "Review"],
  finance: ["Inbox", "Orders", "Money"],
  sales: ["Inbox", "People"],
};
const ROLES: { id: OpsRole; label: string }[] = [
  { id: "owner", label: "Owner" },
  { id: "reviewer", label: "Reviewer" },
  { id: "finance", label: "Finance" },
  { id: "sales", label: "Sales agent" },
];

type Row = (typeof opsRows)[number];

export function OpsInbox(): JSX.Element {
  const { host, state } = useFrame();
  const [role, setRole] = useState<OpsRole>("owner");
  const [open, setOpen] = useState<Group>("Review");
  const [palette, setPalette] = useState(false);
  const [lookup, setLookup] = useState<Row | null>(null);

  // Ctrl-K / Cmd-K anywhere opens search; the browser's own binding is suppressed.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = ROLE_GROUPS[role];
  const mine = queues.filter((q) => q.roles.includes(role));
  const total = state === "empty" ? 0 : mine.reduce((s, q) => s + q.count, 0);
  const shown = state === "empty" ? [] : mine;

  return (
    <div className="pv-ops">
      <aside className="pv-ops__menu" aria-label="Ops menu">
        <div className="pv-ops__brand">
          <img src={logoUrl} alt="CRAL" width={46} height={24} />
          <span className="pv-ops__tag">Ops</span>
        </div>
        <button type="button" className="pv-ops__search" onClick={() => setPalette(true)}>
          <Icon name="search" size={16} />
          <span>Search</span>
          <kbd>Ctrl K</kbd>
        </button>
        <nav className="pv-ops__nav">
          {MENU.filter((m) => groups.includes(m.group)).map((m) => {
            const isInbox = m.group === "Inbox";
            const expanded = open === m.group;
            return (
              <div key={m.group} className="pv-ops__group">
                <button
                  type="button"
                  className={isInbox ? "pv-ops__item is-on" : "pv-ops__item"}
                  aria-current={isInbox ? "page" : undefined}
                  aria-expanded={isInbox ? undefined : expanded}
                  onClick={() => !isInbox && setOpen(expanded ? "Inbox" : m.group)}
                >
                  <Icon name={m.icon} size={18} />
                  <span>{m.group}</span>
                  {isInbox && total > 0 && <span className="pv-ops__count cr-money">{total}</span>}
                  {!isInbox && <Icon name="chevron-down" size={16} className={expanded ? "pv-ops__chev is-open" : "pv-ops__chev"} />}
                </button>
                {!isInbox && expanded && (
                  <ul className="pv-ops__sub">
                    {m.items.map((i) => (
                      <li key={i}>
                        <a href="#/ops">{i}</a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
        <a href="#/ops" className="pv-ops__item pv-ops__settings">
          <Icon name="settings" size={18} />
          <span>Settings</span>
        </a>
      </aside>

      <main className="pv-ops__main">
        <header className="pv-ops__head">
          <div>
            <h1 className="cr-title pv-ops__h">Inbox</h1>
            <p className="cr-muted">Everything waiting on you.</p>
          </div>
          <div className="pv-ops__role">
            <span className="pv-demo__label">Preview role</span>
            <Tabs label="Preview role" look="pill" idBase="role" hasPanels={false} items={ROLES} value={role} onChange={(r) => setRole(r as OpsRole)} />
          </div>
        </header>
        <SampleTag />

        <DataRegion
          skeleton={
            <div className="pv-stack">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} h={56} r={8} />
              ))}
            </div>
          }
        >
          {shown.length === 0 ? (
            <div className="pv-card">
              <ClearState title="All clear">Nothing is waiting on you.</ClearState>
            </div>
          ) : (
            <ul className="pv-queues" aria-label="Queues">
              {shown.map((q) => (
                <li key={q.id}>
                  <a href="#/ops" className="pv-queue" onClick={(e) => e.preventDefault()}>
                    <span className="pv-queue__group">{q.group}</span>
                    <span className="pv-queue__label">{q.label}</span>
                    <span className="pv-queue__oldest cr-muted">oldest {q.oldest}</span>
                    <span className="pv-queue__count cr-money">{q.count}</span>
                    <Icon name="chevron-right" size={18} />
                  </a>
                </li>
              ))}
            </ul>
          )}

          {shown.length > 0 && (
            <section className="pv-ops__recent" aria-labelledby="recent-h">
              <h2 id="recent-h" className="pv-card__h">Recent</h2>
              <table className="pv-table">
                <thead>
                  <tr>
                    <th scope="col">Ref</th>
                    <th scope="col">Who</th>
                    <th scope="col">What</th>
                    <th scope="col" className="pv-num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {opsRows.map((r) => (
                    <tr key={r.ref}>
                      <td>
                        <button type="button" className="pv-table__ref cr-money" onClick={() => setLookup(r)}>
                          {r.ref}
                        </button>
                      </td>
                      <td>{r.who}</td>
                      <td className="cr-muted">{r.what}</td>
                      <td className="pv-num cr-money">{formatKes(r.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </DataRegion>
      </main>

      <SidePanel open={lookup != null} onClose={() => setLookup(null)} title={lookup?.ref ?? ""} container={host}
        footer={<Button block variant="secondary" trailingIcon="arrow-right">Open full page</Button>}>
        {lookup && (
          <div className="pv-stack">
            <Plate value={lookup.ref} kind={lookup.ref.startsWith("CB") ? "Booking" : lookup.ref.startsWith("S") ? "Sale" : "Listing"} />
            <dl className="pv-dl">
              <dt>Who</dt>
              <dd>{lookup.who}</dd>
              <dt>Phone</dt>
              <dd className="cr-money">{lookup.phone}</dd>
              <dt>What</dt>
              <dd>{lookup.what}</dd>
              <dt>Amount</dt>
              <dd className="cr-money">{formatKes(lookup.amountCents)}</dd>
            </dl>
            {lookup.stop >= 0 && <BookingRoad label="Booking progress" stops={HIRE_STOPS} current={lookup.stop} />}
          </div>
        )}
      </SidePanel>

      <Palette
        open={palette}
        onClose={() => setPalette(false)}
        onPick={(r) => {
          setPalette(false);
          setLookup(r);
        }}
        host={host}
      />
    </div>
  );
}

/** Ctrl-K: search by ref, phone or name (R6 wires GET /admin/search). */
function Palette({ open, onClose, onPick, host }: { open: boolean; onClose: () => void; onPick: (r: Row) => void; host: HTMLElement | null }) {
  const ref = useDialog<HTMLDivElement>(open, onClose);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/\s+/g, "");
    if (!s) return opsRows;
    return opsRows.filter((r) => [r.ref, r.who, r.phone, r.what].some((f) => f.toLowerCase().replace(/\s+/g, "").includes(s)));
  }, [q]);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);
  useEffect(() => setActive(0), [q]);

  if (!open || !host) return null;

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(hits.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && hits[active]) {
      e.preventDefault();
      onPick(hits[active]!);
    }
  };

  return createPortal(
    <div className="pv-palette-root">
      <div className="cr-scrim pv-palette-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className="pv-palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="pv-palette__input">
          <Icon name="search" size={18} />
          <input
            data-autofocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={hits[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            placeholder="Ref, phone or name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd>Esc</kbd>
        </div>
        {hits.length === 0 ? (
          <p className="pv-palette__none cr-muted">No match for "{q}"</p>
        ) : (
          <ul id={listId} role="listbox" className="pv-palette__list" aria-label="Results">
            {hits.map((r, i) => (
              <li
                key={r.ref}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? "is-active" : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick(r)}
              >
                <span className="cr-money pv-palette__ref">{r.ref}</span>
                <span>{r.who}</span>
                <span className="cr-muted pv-palette__what">{r.what}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>,
    host,
  );
}
