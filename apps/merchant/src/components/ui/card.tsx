import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The admin Portal's dashboard card (2026-12-24): a white rounded panel
 * with an icon, a title, an optional count on the right and a foot.
 */
export function Card({
  title,
  sub,
  icon,
  right,
  foot,
  plain,
  className,
  children,
}: {
  title: string;
  sub?: string | undefined;
  icon?: ReactNode;
  right?: ReactNode;
  foot?: ReactNode;
  /** No rule under the head (a chart). */
  plain?: boolean;
  className?: string | undefined;
  children: ReactNode;
}): JSX.Element {
  return (
    <section className={cn("flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_3px_rgba(16,24,40,.06)]", className)} aria-label={title}>
      <header className={cn("flex items-start gap-x-3 px-5 pb-3 pt-4", !plain && "border-b border-border")}>
        {icon && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cruz-blue-50 text-primary [&_svg]:h-4 [&_svg]:w-4">{icon}</span>}
        <div className="min-w-0 flex-1 self-center">
          <h2 className="m-0 text-[15px] font-semibold leading-5">{title}</h2>
          {sub && <p className="m-0 mt-0.5 text-[12px] text-muted-foreground">{sub}</p>}
        </div>
        {right && <div className="flex min-h-8 items-center text-[12px] font-medium text-muted-foreground [font-variant-numeric:tabular-nums]">{right}</div>}
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
      {foot && <div className="border-t border-border px-5 text-[13px]">{foot}</div>}
    </section>
  );
}

/** A card's "All bookings" link: 44px tall on a phone. */
export const CARD_MORE = "inline-flex min-h-[44px] items-center rounded font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";
/** A row in a card that opens a page. */
export const CARD_ROW = "min-h-[56px] px-5 py-2.5 text-foreground no-underline outline-none hover:bg-neutral-canvas focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
