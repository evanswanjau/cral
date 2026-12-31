import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { StatusTone } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";
import { toneVariant } from "@/lib/tone";
import { cn } from "@/lib/utils";

/**
 * The merchant's one list table (2026-12-24): the admin Portal's table look
 * (`apps/admin/src/components/console/table/DataTable.tsx`), one line per
 * cell, the full text in `title`. The admin's component itself is tied to
 * server sort, totals and paging that the merchant API doesn't have, so
 * only the look is copied. Under 1280px, where the side menu leaves too
 * little room for columns, each row becomes a two-line tappable row; the
 * page never scrolls sideways. Props only, so it renders in a node test.
 */
export interface ListColumn<T> {
  id: string;
  header: string;
  /** Percentage of the table; the layout is fixed. */
  width: number;
  cell: (row: T) => ReactNode;
  /** The full text, for `title` on a cut cell. */
  title?: (row: T) => string;
  right?: boolean;
  quiet?: boolean;
  strong?: boolean;
}

/** A row on a phone: two lines, plus a third when something is wrong. */
export interface PhoneRow {
  lead?: ReactNode;
  title: ReactNode;
  sub: ReactNode;
  extra?: ReactNode;
  warn?: string | null | undefined;
  money?: ReactNode;
  moneyNote?: string;
  badge: ReactNode;
}

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
export const WARN = "text-[#B42318]";

export function StatusPill({ tone, label }: { tone: StatusTone; label: string }): JSX.Element {
  return (
    <Badge variant={toneVariant(tone)} title={label} className="max-w-full whitespace-normal text-left min-[1280px]:block min-[1280px]:w-fit min-[1280px]:truncate">
      {label}
    </Badge>
  );
}

export function ListTable<T>({ label, columns, rows, rowKey, href, phone }: { label: string; columns: ListColumn<T>[]; rows: T[]; rowKey: (row: T) => string; href: (row: T) => string; phone: (row: T) => PhoneRow }): JSX.Element {
  const navigate = useNavigate();
  return (
    <>
      <table className="hidden w-full table-fixed border-separate border-spacing-0 text-[13px] text-foreground [font-variant-numeric:tabular-nums] min-[1280px]:table">
        <caption className="sr-only">{label}</caption>
        <colgroup>
          {columns.map((c) => (
            <col key={c.id} style={{ width: `${c.width}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} scope="col" className={cn("h-10 truncate border-b border-border bg-[#FAFBFC] px-2.5 text-left text-[11px] font-semibold text-muted-foreground first:pl-6 last:pr-6", c.right && "text-right")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_tr:last-child_td]:border-b-0">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="cursor-pointer transition-colors hover:bg-[#F3F5FA]"
              onClick={(e) => {
                // A click on the link itself, or a text selection, is left alone.
                if ((e.target as HTMLElement).closest("a,button") || window.getSelection()?.toString()) return;
                navigate(href(row));
              }}
            >
              {columns.map((c, i) => (
                <td
                  key={c.id}
                  title={c.title?.(row)}
                  className={cn("h-12 truncate border-b border-[#F1F2F5] px-2.5 align-middle first:pl-6 last:pr-6", c.right && "text-right", c.quiet && "text-muted-foreground", c.strong && "font-semibold")}
                >
                  {i === 0 ? (
                    <Link to={href(row)} className={cn("block truncate rounded py-1 font-semibold text-inherit no-underline", FOCUS)}>
                      {c.cell(row)}
                    </Link>
                  ) : (
                    c.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="m-0 list-none p-0 min-[1280px]:hidden" aria-label={label}>
        {rows.map((row) => {
          const p = phone(row);
          return (
            <li key={rowKey(row)} className="border-b border-[#F1F2F5] last:border-b-0">
              <Link to={href(row)} className={cn("flex min-h-[64px] items-center gap-3 px-4 py-3 text-foreground no-underline active:bg-[#F3F5FA] [font-variant-numeric:tabular-nums]", FOCUS)}>
                {p.lead}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold leading-5">{p.title}</span>
                  <span className="mt-0.5 block truncate text-[13px] leading-[18px] text-muted-foreground">{p.sub}</span>
                  {p.extra && <span className="mt-0.5 block truncate text-[13px] leading-[18px] text-muted-foreground">{p.extra}</span>}
                  {p.warn && <span className={cn("mt-0.5 block text-[13px] font-medium leading-[18px]", WARN)}>{p.warn}</span>}
                </span>
                <span className="flex max-w-[46%] shrink-0 flex-col items-end gap-1 text-right">
                  {p.money && (
                    <span className="text-[14px] font-semibold leading-5">
                      {p.money}
                      {p.moneyNote && <span className="block text-[12px] font-normal leading-4 text-muted-foreground">{p.moneyNote}</span>}
                    </span>
                  )}
                  {p.badge}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
