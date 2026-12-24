import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CircleAlert, Inbox, SearchX, ServerCrash, WifiOff, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useSlow } from "@/lib/use-slow";
import { useOnline } from "@cral/ui/v2";

/**
 * The frame every merchant list shares (2026-12-24), in the admin Portal's
 * look: title, actions, what needs you, filters, then one card holding one
 * state at a time (loading, error, offline, empty or rows) and a foot with
 * "Show more" on the API's cursor. The counts are the API's; nothing here
 * works out a total. No canvas exists for it.
 */
export interface ListQuery {
  data: unknown;
  isPending: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  refetch: () => unknown;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  isFetchNextPageError?: boolean;
  fetchNextPage?: () => unknown;
}

export interface ListFilter<K extends string> {
  key: K;
  label: string;
  count?: number | undefined;
}

export interface ListPageProps<K extends string> {
  title: string;
  lede?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
  /** What was sent back, in words, with the way to it. */
  alert?: { words: string; action?: ReactNode } | null;
  stats?: ReactNode;
  filters?: { label: string; value: K; options: ListFilter<K>[]; onChange: (key: K) => void };
  search?: ReactNode;
  /** A heading over the card, when the page holds more than the list. */
  cardTitle?: string;
  q: ListQuery;
  count: number;
  noun: string;
  empty: { title: string; body: ReactNode; action?: ReactNode; filtered?: boolean };
  /** The line in the card's foot. */
  foot?: ReactNode;
  children: ReactNode;
}

export function ListPage<K extends string = string>(p: ListPageProps<K>): JSX.Element {
  const online = useOnline();
  const { q } = p;
  const loaded = !!q.data;
  const loading = !loaded && online && q.isPending && q.fetchStatus !== "paused";
  const slow = useSlow(loading);

  let body: ReactNode;
  if (!loaded) {
    if (loading) body = <Loading noun={p.noun} slow={slow} />;
    else if (online && !q.isPending)
      body = (
        <Blank icon={ServerCrash} title={`Couldn't load ${p.noun}`} alert>
          <Button variant="outline" size="lg" onClick={() => void q.refetch()}>
            Try again
          </Button>
        </Blank>
      );
    else
      body = (
        <Blank icon={WifiOff} title="You're offline">
          <p className="m-0 mb-3">This loads once you're back online.</p>
          <Button variant="outline" size="lg" onClick={() => void q.refetch()}>
            Try again
          </Button>
        </Blank>
      );
  } else if (p.count === 0) {
    body = (
      <Blank icon={p.empty.filtered ? SearchX : Inbox} title={p.empty.title}>
        <p className="m-0">{p.empty.body}</p>
        {p.empty.action && <div className="mt-4 flex justify-center">{p.empty.action}</div>}
      </Blank>
    );
  } else {
    body = (
      <>
        {p.children}
        {(p.foot || q.hasNextPage || q.isFetchNextPageError) && (
          <footer className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-border px-4 py-2.5 min-[1280px]:px-6">
            <div className="min-w-0 flex-1 basis-[200px] text-[12px] leading-[1.5] text-muted-foreground [font-variant-numeric:tabular-nums]">{p.foot}</div>
            {q.isFetchNextPageError && (
              <p className="m-0 text-[13px] font-medium text-[#B42318]" role="alert">
                Couldn't load more {p.noun}. Try again.
              </p>
            )}
            {q.hasNextPage && (
              <Button variant="outline" className="max-[1279px]:h-11 max-[1279px]:w-full" disabled={!!q.isFetchingNextPage || !online} aria-busy={q.isFetchingNextPage || undefined} onClick={() => void q.fetchNextPage?.()}>
                {q.isFetchingNextPage ? "Loading" : "Show more"}
              </Button>
            )}
          </footer>
        )}
      </>
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 font-sans text-foreground" aria-busy={loading || undefined}>
      {p.back}
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-[720px]">
          <h1 className="m-0 font-display text-[22px] font-semibold leading-tight tracking-[-.015em] min-[900px]:text-[24px]">{p.title}</h1>
          {p.lede && <p className="m-0 mt-1 text-[13px] leading-[1.5] text-muted-foreground">{p.lede}</p>}
        </div>
        {p.actions && <div className="flex flex-wrap items-center gap-2 max-[599px]:w-full max-[599px]:[&>*]:flex-1">{p.actions}</div>}
      </header>
      {!online && loaded && (
        <p className="m-0 rounded-[10px] border border-[#F3DCA8] bg-[#FFF7E6] px-4 py-2.5 text-[13px] font-medium text-[#7A4B00]" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {p.stats}
      {p.alert && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border border-[#F6CFCB] bg-[#FDF3F2] px-4 py-2.5 text-[13px] font-medium text-[#B42318]" role="status">
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{p.alert.words}</span>
          {p.alert.action}
        </div>
      )}
      {(p.filters || p.search) && (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {p.filters && <Segments {...p.filters} />}
          {p.search}
        </div>
      )}
      {p.cardTitle && <h2 className="m-0 mt-1 text-[15px] font-semibold">{p.cardTitle}</h2>}
      <div className="min-w-0 overflow-clip rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04)]">{body}</div>
    </div>
  );
}

/** The admin's segmented tabs. On a phone they slide inside their own strip, 44px tall. */
function Segments<K extends string>({ label, value, options, onChange }: NonNullable<ListPageProps<K>["filters"]>): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] bg-[#E9EBF0] p-[3px] [scrollbar-width:none] max-[899px]:w-full [&::-webkit-scrollbar]:hidden">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={on}
            onClick={(e) => {
              e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              onChange(o.key);
            }}
            className={cn(
              "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border-0 bg-transparent px-3 font-sans text-[13px] font-medium text-[#4B5563] outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-[899px]:h-11 max-[899px]:grow",
              on && "bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(16,24,40,.08)]",
            )}
          >
            {o.label}
            {o.count !== undefined && <span className={cn("text-xs font-medium [font-variant-numeric:tabular-nums]", on && "text-primary")}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

function Blank({ icon: I, title, alert, children }: { icon: LucideIcon; title: string; alert?: boolean; children: ReactNode }): JSX.Element {
  return (
    <div className="grid min-h-[260px] content-center justify-items-center gap-2 px-4 py-8 text-center" role={alert ? "alert" : undefined}>
      <span className="mb-1 grid h-12 w-12 place-items-center rounded-full bg-secondary text-muted-foreground" aria-hidden="true">
        <I className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <p className="m-0 text-[15px] font-semibold text-foreground">{title}</p>
      <div className="max-w-[440px] text-sm leading-[1.5] text-muted-foreground">{children}</div>
    </div>
  );
}

function Loading({ noun, slow }: { noun: string; slow: boolean }): JSX.Element {
  return (
    <div role="status" aria-label={`Loading ${noun}`}>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-[64px] items-center justify-between gap-6 border-b border-[#F1F2F5] px-4 last:border-b-0 min-[1280px]:h-12 min-[1280px]:px-6" aria-hidden="true">
          <Skeleton className="h-3 w-2/5 min-[1280px]:w-1/5" />
          <Skeleton className="hidden h-3 w-1/4 min-[1280px]:block" />
          <Skeleton className="h-3 w-1/5 min-[1280px]:w-[12%]" />
        </div>
      ))}
      {slow && <p className="m-0 border-t border-border px-4 py-3 text-center text-[13px] text-muted-foreground">Still loading. The connection looks slow.</p>}
    </div>
  );
}

/** A page's action as a link: 44px tall on a phone. */
export function ActionLink({ to, primary, small, children }: { to: string; primary?: boolean; small?: boolean; children: ReactNode }): JSX.Element {
  return (
    <Button asChild variant={primary ? "default" : "outline"} className={cn("no-underline max-[899px]:h-11 max-[899px]:px-4", !small && "h-9 px-4", !primary && "text-foreground")}>
      <Link to={to}>{children}</Link>
    </Button>
  );
}

/** "Showing 20 of 41 bookings": what is loaded, and the API's own count for this filter when it has one. */
export function showing(loaded: number, total: number | undefined, noun: string): string {
  return total !== undefined && total >= loaded ? `Showing ${loaded} of ${total} ${noun}` : `Showing ${loaded} ${noun}`;
}
