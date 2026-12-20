import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Banknote, CalendarClock, CheckCircle2, ChevronRight, Clock, Coins, Flag, ListChecks, RefreshCw, UserPlus, Wallet, Wrench } from "lucide-react";
import { kesFigure, useOnline } from "@cral/ui/v2";
import { useInbox } from "../lib/inbox-api.js";
import { ageBand, needsView, tileName, waited, type NeedsTile } from "../lib/needs-view.js";
import { CHART_DAY_CHOICES, useDashboard, type AdminDashboard, type BookingCounts, type ChartDays, type DueHandover, type ServiceCounts } from "../lib/dashboard-api.js";
import { changeWords, dayAxis, dayHeading, dayLong, greeting, percentChange, dueName, dueWords, nairobiToday, runsWords, runWhen, updatedWords } from "../lib/dashboard-view.js";
import { nairobiDateTime } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { StaleLine } from "../components/console/review/CaseParts.js";
import { BarChart, Legend, Spark, type ChartSeries } from "../components/console/dashboard/Charts.js";
import type { OpsMe } from "../components/console/ops-menu.js";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The Portal's landing page for every role (2026-12-17, replaces the
 * Inbox; redesigned 2026-12-18 on the owner's ask for figures, charts and
 * a to-do list). Not from a canvas (none exists for it): built in the
 * Portal's own idiom, colours from the admin Tailwind theme (tokens.ts),
 * flagged for a swap when one exists.
 *
 *   1  Tiles     this week's headline figures, each with its change on
 *                last week at the same point and a trace of full days
 *   2  Charts    takings per day with CRAL's fee inside each bar, beside
 *                Needs you (`GET /admin/inbox`, the menu's own counts,
 *                longest wait first); bookings requested and confirmed
 *                per day, beside this week by stage. Plain SVG bars
 *                (`Charts.tsx`), over 7, 14 or 30 days; today is drawn
 *                faint, it is still running
 *   3  Lists     Overdue, Due in the next 24 hours, Payout runs, Flagged,
 *                Sign-ups, packed into columns; an empty one is left out
 *
 * Every figure is one the API sent (`GET /admin/dashboard`); a section
 * shows only when the viewer can open its pages (the API leaves it out).
 * A part-week is only ever compared with the same stretch of last week. Green and red sit on the tiles alone, where up is
 * the good direction; elsewhere change is plain ink (more cancellations
 * aren't good). No polling (an admin call bumps the idle clock); Refresh
 * and window focus re-read.
 */

const DUE_SHOWN = 4;
const FLAGGED_SHOWN = 2;
const SIGNUPS_SHOWN = 3;
const RUNS_SHOWN = 3;

export function Dashboard(): JSX.Element {
  usePageTitle("Dashboard");
  const me = useOutletContext<OpsMe | undefined>();
  const online = useOnline();
  const inbox = useInbox({ refetchOnMount: "always" });
  const [days, setDays] = useState<ChartDays>(14);
  const dash = useDashboard(days);
  // The last answer that loaded stays on screen when switching the period fails.
  const [kept, setKept] = useState<AdminDashboard | undefined>(undefined);
  useEffect(() => {
    if (dash.data) setKept(dash.data);
  }, [dash.data]);
  const d = dash.data ?? kept;
  // The button pressed is the period being loaded, else the one the charts really show.
  const shownDays = d && !dash.isFetching ? d.chart_days : days;
  // `isLoading` is false for a call that is paused (offline, or a retry in a
  // background tab), so loading is read from what is on hand instead.
  const dashLoading = online && !d && !dash.isError;
  const inboxLoading = online && !inbox.data && !inbox.isError;
  const needs = inbox.data && me ? needsView(inbox.data, me.role) : null;
  const refresh = () => {
    void inbox.refetch();
    void dash.refetch();
  };
  const fetching = inbox.isFetching || dash.isFetching;
  const nothing = needs?.kind === "unassigned" && d && !d.bookings && !d.services && !d.money && !d.signups;
  const inboxFailed = !inbox.data && !inboxLoading;
  const showNeeds = inboxLoading || inboxFailed || (!!needs && needs.kind !== "unassigned");
  // The signed-in admin's first name, for the greeting (the layout hands the whole `me` answer down).
  const firstName = (me as (OpsMe & { full_name?: string }) | undefined)?.full_name?.trim().split(/\s+/)[0];
  // The charts the viewer has, the first one drawn large beside Needs you.
  const charts: JSX.Element[] = [];
  if (d?.money) charts.push(<MoneyChart key="money" perDay={d.money.per_day} today={d.today} />);
  if (d?.bookings) charts.push(<BookingsChart key="bookings" perDay={d.bookings.per_day} today={d.today} />);
  const week = d?.bookings ? (
    <WeekCard week={d.bookings.numbers.week} last={d.bookings.numbers.last_week_so_far} services={d.services ? { week: d.services.numbers.week, last: d.services.numbers.last_week_so_far } : undefined} />
  ) : null;
  // The short lists, packed into columns; one with nothing in it is left out rather than drawn empty.
  const lists: JSX.Element[] = [];
  if (d?.bookings && d.bookings.due.overdue > 0) lists.push(<HandoversCard key="overdue" due={d.bookings.due} late />);
  if (d?.bookings) lists.push(<HandoversCard key="due" due={d.bookings.due} late={false} />);
  if (d?.money) lists.push(<RunsCard key="runs" runs={d.money.runs_waiting} today={d.today} />);
  if (d?.bookings && d.bookings.flagged.total > 0) lists.push(<FlaggedCard key="flagged" flagged={d.bookings.flagged} />);
  if (d?.signups && (d.signups.merchants?.total ?? 0) + (d.signups.renters?.total ?? 0) > 0) lists.push(<SignupsCard key="signups" signups={d.signups} />);
  // On a phone the rows dissolve (`contents`) so the page can read Needs you, the lists, then the charts.
  const DISSOLVE = "max-[899px]:contents";
  const SPLIT = "grid grid-cols-1 items-stretch gap-5 min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";

  return (
    <div className="pt-list font-sans text-foreground">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 font-display text-[26px] font-semibold leading-tight tracking-[-.015em]">{firstName ? `${greeting()}, ${firstName}` : "Dashboard"}</h1>
          <p className="m-0 mt-1 min-h-[21px] text-[14px] text-muted-foreground">
            {/* The masthead's clock carries the date above 1100 px. */}
            <span className="min-[1101px]:hidden">{dayHeading(d?.today ?? nairobiToday())}. </span>
            {inbox.data && needs && needs.kind !== "unassigned" && (inbox.data.total > 0 ? `${inbox.data.total} waiting on you.` : "Nothing is waiting on you.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {d ? (
            <span className="font-mono text-[11px] text-muted-foreground">{updatedWords(d.generated_at)}</span>
          ) : (
            // Holds the line's room while loading, so the header doesn't re-wrap when the time lands.
            dashLoading && <span aria-hidden="true" className="invisible font-mono text-[11px]">Updated 00:00</span>
          )}
          {(dashLoading || d?.bookings || d?.money) && (
            <div role="group" aria-label="How far back the charts go" className="inline-flex rounded-lg border border-border bg-card p-0.5">
              {CHART_DAY_CHOICES.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={shownDays === n}
                  disabled={!online}
                  onClick={() => (n === days ? void dash.refetch() : setDays(n))}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[12px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 max-[899px]:min-h-[44px] max-[899px]:px-3.5",
                    shownDays === n ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {n} days
                </button>
              ))}
            </div>
          )}
          <Button variant="outline" size="default" className="max-[899px]:h-11" onClick={refresh} disabled={fetching || !online}>
            <RefreshCw className={cn("h-3.5 w-3.5", fetching && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </header>
      <StaleLine online={online} refreshFailed={false} fetching={fetching} onRetry={refresh} />
      {(dash.isError || inbox.isError) && online && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-[13px]">
          <span className="flex-1">Some of this page didn't load.</span>
          <Button variant="outline" size="default" className="max-[899px]:h-11" onClick={refresh} disabled={fetching}>
            Try again
          </Button>
        </div>
      )}

      {nothing ? (
        <section className="max-w-[480px] py-6">
          <h2 className="m-0 mb-2 font-display text-[20px] font-semibold">Nothing assigned yet</h2>
          <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">Your account has no queues yet. Ask the owner to assign you one in Settings.</p>
        </section>
      ) : (
        <div className="grid gap-5">
          <Tiles d={d} loading={dashLoading || inboxLoading} needs={needs} waiting={inbox.data?.total} />
          {dashLoading ? (
            <div className={SPLIT} aria-busy="true" aria-label="Loading the dashboard">
              <Skeleton className="h-[507px] rounded-2xl" />
              <Skeleton className="h-[507px] rounded-2xl" />
            </div>
          ) : (
            <>
              {(charts[0] || showNeeds || !d) && (
                <div className={cn(DISSOLVE, charts[0] || !d ? (showNeeds ? SPLIT : "grid") : "grid max-w-[560px]")}>
                  {charts[0] ? <div className="grid min-w-0 max-[899px]:order-3">{charts[0]}</div> : (!d ? <p className="m-0 self-start rounded-2xl border border-border bg-card px-5 py-4 text-[13px] text-muted-foreground max-[899px]:order-3">Figures didn't load.</p> : null)}
                  {/* Under 1100 px the to-do list comes before the chart. */}
                  {showNeeds && (
                    <div className="grid min-w-0 max-[1099px]:order-first max-[899px]:order-1">
                      <NeedsCard view={needs} total={inbox.data?.total ?? 0} loading={inboxLoading} failed={inboxFailed} />
                    </div>
                  )}
                </div>
              )}
              {(charts[1] || week) && (
                <div className={cn(DISSOLVE, charts[1] && week ? SPLIT : "grid")}>
                  {charts[1] && <div className="grid min-w-0 max-[899px]:order-3">{charts[1]}</div>}
                  {week && <div className="grid min-w-0 max-[899px]:order-3">{week}</div>}
                </div>
              )}
              {lists.length > 0 && (
                <div className={cn("-mb-5 [column-gap:1.25rem] max-[899px]:order-2", lists.length >= 2 && "min-[800px]:columns-2", lists.length >= 3 && "min-[1280px]:columns-3")}>
                  {lists.map((card) => (
                    <div key={card.key} className="mb-5 break-inside-avoid">
                      {card}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Card({ title, sub, icon, right, children, foot, plain }: { title: string; sub?: string | undefined; icon?: ReactNode; right?: ReactNode; children: ReactNode; foot?: ReactNode; plain?: boolean }): JSX.Element {
  return (
    <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_3px_rgba(16,24,40,.06)]" aria-label={title}>
      <header className={cn("flex flex-wrap items-start gap-x-3 gap-y-1.5 px-5 pb-3 pt-4", !plain && "border-b border-border")}>
        {icon && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cruz-blue-50 text-primary">{icon}</span>}
        <div className="min-w-[min(100%,220px)] flex-1">
          <h2 className="m-0 text-[15px] font-semibold leading-5">{title}</h2>
          {sub && <p className="m-0 mt-0.5 text-[12px] text-muted-foreground">{sub}</p>}
        </div>
        {right && <div className="flex min-h-5 items-center">{right}</div>}
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
      {foot && <div className="border-t border-border px-5 text-[12px]">{foot}</div>}
    </section>
  );
}

// ---------------------------------------------------------------- tiles

interface Tile {
  key: string;
  label: string;
  icon: ReactNode;
  /** The figure as printed; money is shillings with "KES" before it. */
  value: string;
  money?: boolean;
  /** The line under the figure. */
  under: ReactNode;
  spark?: number[];
  to?: string;
}

const TILE_ICON = "h-[18px] w-[18px]";

/**
 * Change on last week up to this same point (never a part-week against a
 * whole one) as a pill: a percentage with an arrow and the words
 * beside it, green when up and red when down. Used only on the tiles,
 * where up is the good direction (bookings, money in); the table and the
 * stage bars print change in plain ink, because more cancellations aren't
 * good. Never colour alone: the arrow and "vs last week" say it too.
 */
function Delta({ now, before }: { now: number; before: number }): JSX.Element {
  const c = percentChange(now, before);
  if (!c) return <span className="text-[12px] text-muted-foreground">Nothing by this point last week</span>;
  const Glyph = c.dir === "down" ? ArrowDownRight : ArrowUpRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold [font-variant-numeric:tabular-nums]",
          c.dir === "up" && "bg-status-verified-tint text-status-verified-text",
          c.dir === "down" && "bg-status-rejected-tint text-status-rejected-text",
          c.dir === "same" && "bg-neutral-100 text-neutral-600",
        )}
      >
        {c.dir !== "same" && <Glyph className="h-3.5 w-3.5" aria-hidden="true" />}
        {c.text}
      </span>
      vs same point last week
    </span>
  );
}

/** Up to four headline figures for this week, from what the viewer can open. */
function tilesFor(d: AdminDashboard | undefined, needs: ReturnType<typeof needsView> | null, waiting: number | undefined): Tile[] {
  const tiles: Tile[] = [];
  if (needs && needs.kind !== "unassigned" && waiting !== undefined) {
    const first = needs.kind === "tiles" ? needs.tiles[0] : undefined;
    tiles.push({
      key: "waiting",
      label: "Waiting on you",
      icon: <ListChecks className={TILE_ICON} aria-hidden="true" />,
      value: String(waiting),
      under: <span className="text-[13px] text-white/80">{first?.oldestAt ? `Oldest has waited ${waited(first.oldestAt)}` : waiting === 0 ? "Nothing is waiting" : "In your queues"}</span>,
      ...(first ? { to: first.to } : {}),
    });
  }
  if (!d) return tiles;
  // A trace leaves today out: a day still running would draw as a drop.
  const full = <T,>(perDay: T[]): T[] => perDay.slice(0, -1);
  if (d.bookings) {
    const n = d.bookings.numbers;
    tiles.push({
      key: "requested",
      label: "Bookings requested",
      icon: <CalendarClock className={TILE_ICON} aria-hidden="true" />,
      value: String(n.week.requested),
      under: <Delta now={n.week.requested} before={n.last_week_so_far.requested} />,
      spark: full(d.bookings.per_day).map((x) => x.requested),
      to: "/bookings",
    });
    tiles.push({
      key: "confirmed",
      label: "Bookings confirmed",
      icon: <CheckCircle2 className={TILE_ICON} aria-hidden="true" />,
      value: String(n.week.confirmed),
      under: <Delta now={n.week.confirmed} before={n.last_week_so_far.confirmed} />,
      spark: full(d.bookings.per_day).map((x) => x.confirmed),
    });
  }
  if (d.money) {
    const n = d.money.numbers;
    tiles.push({
      key: "taken",
      label: "Taken by M-Pesa",
      icon: <Banknote className={TILE_ICON} aria-hidden="true" />,
      value: kesFigure(n.week.taken.amount),
      money: true,
      under: <Delta now={n.week.taken.amount} before={n.last_week_so_far.taken.amount} />,
      spark: full(d.money.per_day).map((x) => x.taken.amount),
    });
    // The fee moves with the takings, so it gets a tile only when there is room (a viewer with no bookings section).
    if (tiles.length < 4) {
      tiles.push({
        key: "fee",
        label: "CRAL's fee on hires",
        icon: <Coins className={TILE_ICON} aria-hidden="true" />,
        value: kesFigure(n.week.fee.amount),
        money: true,
        under: <Delta now={n.week.fee.amount} before={n.last_week_so_far.fee.amount} />,
        spark: full(d.money.per_day).map((x) => x.fee.amount),
      });
    }
  }
  if (d.services && tiles.length < 4) {
    const n = d.services.numbers;
    tiles.push({
      key: "services",
      label: "Service requests",
      icon: <Wrench className={TILE_ICON} aria-hidden="true" />,
      value: String(n.week.requested),
      under: <Delta now={n.week.requested} before={n.last_week_so_far.requested} />,
      to: "/services",
    });
  }
  return tiles.slice(0, 4);
}

function Tiles({ d, loading, needs, waiting }: { d: AdminDashboard | undefined; loading: boolean; needs: ReturnType<typeof needsView> | null; waiting: number | undefined }): JSX.Element | null {
  // Two across on a phone, the to-do tile full width above them; four across from 1100.
  const grid = "grid grid-cols-2 gap-3 min-[560px]:gap-5 min-[1100px]:[grid-template-columns:repeat(var(--tiles,4),minmax(0,1fr))]";
  if (loading) {
    return (
      <div className={grid}>
        {["max-[559px]:col-span-2 max-[559px]:h-[212px]", "", "", "max-[559px]:col-span-2 max-[559px]:h-[193px]"].map((phone, i) => (
          <Skeleton key={i} className={cn("h-[232px] rounded-2xl", phone)} />
        ))}
      </div>
    );
  }
  const tiles = tilesFor(d, needs, waiting);
  if (tiles.length === 0) return null;
  return (
    // As many columns as there are tiles, so a viewer with three has no empty fourth slot.
    <div className={grid} style={{ "--tiles": tiles.length } as CSSProperties}>
      {tiles.map((t) => {
        // The to-do count is the one filled tile: it is the thing to act on.
        const lead = t.key === "waiting";
        const body = (
          <>
            <div className="flex items-center gap-2.5">
              <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", lead ? "bg-white/15 text-white" : "bg-cruz-blue-50 text-primary")}>{t.icon}</span>
              <span className={cn("min-w-0 flex-1 text-[13px] font-medium", lead ? "text-white/90" : "text-neutral-600")}>{t.label}</span>
              <span className={cn("shrink-0 text-[11px]", lead ? "text-white/70" : "text-muted-foreground max-[559px]:hidden")}>{lead ? "Now" : "This week"}</span>
            </div>
            <p className={cn("m-0 mt-4 whitespace-nowrap font-display font-semibold leading-none tracking-[-.02em] [font-variant-numeric:tabular-nums]", lead ? "text-[40px]" : "text-[22px] min-[560px]:text-[30px]")}>
              {t.money && <span className="mr-1.5 font-sans text-[13px] font-medium tracking-normal text-muted-foreground">KES</span>}
              {t.value}
            </p>
            <div className="mt-2.5 flex min-h-[24px] items-center">{t.under}</div>
            {t.spark && (
              <div className="-mx-4 -mb-4 mt-3 min-[560px]:-mx-5 min-[560px]:-mb-5">
                <Spark values={t.spark} />
              </div>
            )}
            {lead && t.to && (
              <span className="mt-auto inline-flex items-center gap-1.5 self-start rounded-full bg-white px-3.5 py-1.5 text-[13px] font-semibold text-primary">
                Start with the oldest
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
          </>
        );
        const box = cn(
          "flex min-w-0 flex-col overflow-hidden rounded-2xl border p-4 shadow-[0_1px_3px_rgba(16,24,40,.06)] min-[560px]:p-5",
          lead && "max-[559px]:col-span-2",
          // An odd tile left alone on a phone's last row takes the whole row.
          !lead && tiles[0]?.key === "waiting" && tiles.length % 2 === 0 && "max-[559px]:last:col-span-2",
          lead ? "border-transparent bg-primary text-white shadow-[0_8px_24px_-8px_hsl(var(--primary)/.55)]" : "border-border bg-card text-foreground",
        );
        return t.to ? (
          <Link key={t.key} to={t.to} className={cn(box, "no-underline outline-none transition-transform hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", !lead && "hover:border-neutral-300")}>
            {body}
          </Link>
        ) : (
          <section key={t.key} className={box} aria-label={t.label}>
            {body}
          </section>
        );
      })}
    </div>
  );
}

// --------------------------------------------------------------- charts

const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);

/** A chart card's own totals, printed above the plot. */
function Totals({ items }: { items: Array<{ label: string; value: string; money?: boolean }> }): JSX.Element {
  return (
    <dl className="m-0 flex flex-wrap gap-x-10 gap-y-2 px-5 pb-4">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-[12px] text-muted-foreground">{i.label}</dt>
          <dd className="m-0 whitespace-nowrap font-display text-[24px] font-semibold leading-tight tracking-[-.01em] [font-variant-numeric:tabular-nums]">
            {i.money && <span className="mr-1 font-sans text-[11px] font-medium text-muted-foreground">KES</span>}
            {i.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function BookingsChart({ perDay, today }: { perDay: NonNullable<AdminDashboard["bookings"]>["per_day"]; today: string }): JSX.Element {
  const days = perDay.map((x) => x.day);
  const span = `${days.length} days`;
  const series: ChartSeries[] = [
    { name: "Requested", values: perDay.map((x) => x.requested), mark: "fill-cruz-blue-200", swatch: "bg-cruz-blue-200" },
    { name: "Confirmed", values: perDay.map((x) => x.confirmed), mark: "fill-primary", swatch: "bg-primary" },
  ];
  const requested = sum(series[0]?.values ?? []);
  const confirmed = sum(series[1]?.values ?? []);
  return (
    <Card title="Bookings" sub={`Requested and confirmed per day, last ${span}`} right={<Legend series={series} />} plain>
      {requested + confirmed === 0 ? (
        <p className="m-0 px-5 pb-5 text-[13px] text-muted-foreground">No bookings requested or confirmed in the last {span}.</p>
      ) : (
        <>
          <Totals
            items={[
              { label: `Requested in ${span}`, value: String(requested) },
              { label: `Confirmed in ${span}`, value: String(confirmed) },
            ]}
          />
          <div className="px-5 pb-4">
            <BarChart
              headings={days.map(dayLong)}
              axis={dayAxis(days, today)}
              series={series}
              format={String}
              height={240}
              partLast={days[days.length - 1] === today}
              label={`Bookings per day over ${span}: ${requested} requested, ${confirmed} confirmed.`}
            />
          </div>
        </>
      )}
    </Card>
  );
}

/** Takings per day as bars, with CRAL's fee drawn inside each one: the fee is a part of the takings, not a second amount beside it. */
function MoneyChart({ perDay, today }: { perDay: NonNullable<AdminDashboard["money"]>["per_day"]; today: string }): JSX.Element {
  const days = perDay.map((x) => x.day);
  const span = `${days.length} days`;
  const series: ChartSeries[] = [
    { name: "Taken by M-Pesa", values: perDay.map((x) => x.taken.amount), mark: "fill-cruz-blue-200", swatch: "bg-cruz-blue-200" },
    { name: "CRAL's fee on hires", values: perDay.map((x) => x.fee.amount), mark: "fill-primary", swatch: "bg-primary" },
  ];
  const taken = sum(series[0]?.values ?? []);
  const fee = sum(series[1]?.values ?? []);
  return (
    <Card title="Money in" sub={`Shillings per day, last ${span}. The fee is drawn inside the takings.`} right={<Legend series={series} />} plain>
      {taken + fee === 0 ? (
        <p className="m-0 px-5 pb-5 text-[13px] text-muted-foreground">No M-Pesa payment in the last {span}.</p>
      ) : (
        <>
          <Totals
            items={[
              { label: `Taken in ${span}`, value: kesFigure(taken), money: true },
              { label: `CRAL's fee on hires in ${span}`, value: kesFigure(fee), money: true },
            ]}
          />
          <div className="px-5 pb-4">
            <BarChart
              headings={days.map(dayLong)}
              axis={dayAxis(days, today)}
              series={series}
              format={kesFigure}
              unit={100}
              height={260}
              inside
              partLast={days[days.length - 1] === today}
              label={`Money per day over ${span}: KES ${kesFigure(taken)} taken by M-Pesa, KES ${kesFigure(fee)} CRAL's fee on hires.`}
            />
          </div>
        </>
      )}
    </Card>
  );
}

const STAGES: Array<{ key: keyof BookingCounts; label: string }> = [
  { key: "requested", label: "Requested" },
  { key: "confirmed", label: "Confirmed" },
  { key: "picked_up", label: "Picked up" },
  { key: "returned", label: "Returned" },
  { key: "cancelled", label: "Cancelled" },
];

/**
 * This week so far by stage, as bars, with a tick where last week stood at
 * this same point. Bookings share one scale and services another (a few
 * towing requests beside dozens of hires would be invisible).
 */
function WeekCard({ week, last, services }: { week: BookingCounts; last: BookingCounts; services?: { week: ServiceCounts; last: ServiceCounts } | undefined }): JSX.Element {
  const rows = [
    ...STAGES.map((s) => ({ key: s.key as string, label: s.label, now: week[s.key], before: last[s.key], group: "b", quiet: s.key === "cancelled" })),
    ...(services
      ? [
          { key: "svc_requested", label: "Towing asked", now: services.week.requested, before: services.last.requested, group: "s", quiet: false },
          { key: "svc_done", label: "Towing done", now: services.week.done, before: services.last.done, group: "s", quiet: false },
        ]
      : []),
  ];
  const maxOf = (group: string) => Math.max(1, ...rows.filter((r) => r.group === group).flatMap((r) => [r.now, r.before]));
  return (
    <Card
      title="This week so far"
      sub="Against last week at this same point"
      plain
      right={
        <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <span className="h-3 w-0.5 bg-neutral-700" aria-hidden="true" />
          Last week
        </span>
      }
    >
      <ul className="m-0 flex flex-1 list-none flex-col justify-around gap-3 p-0 px-5 pb-5 pt-2">
        {rows.map((r, i) => {
          const max = maxOf(r.group);
          const c = changeWords({ text: "", value: r.now }, { text: "", value: r.before }, false, "last week at this point");
          return (
            <li
              key={r.key}
              className={cn("grid grid-cols-[92px_minmax(0,1fr)_32px_36px] items-center gap-3 text-[13px] [font-variant-numeric:tabular-nums]", r.group === "s" && rows[i - 1]?.group === "b" && "border-t border-border pt-3")}
              aria-label={`${r.label}: ${r.now} this week, ${c.long}`}
            >
              <span className="font-medium">{r.label}</span>
              <span className="relative block h-3 rounded-full bg-neutral-100" aria-hidden="true">
                <span className={cn("absolute inset-y-0 left-0 rounded-full", r.quiet ? "bg-neutral-400" : "bg-primary")} style={{ width: `${(r.now / max) * 100}%` }} />
                {r.before > 0 && <span className="absolute -inset-y-1 w-0.5 bg-neutral-700" style={{ left: `calc(${(r.before / max) * 100}% - 1px)` }} />}
              </span>
              <span className={cn("text-right", r.now === 0 ? "text-muted-foreground" : "font-semibold")}>{r.now}</span>
              <span className="text-right text-[12px] text-muted-foreground">{c.short}</span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A card's "N more" link: at least 32 px tall, 44 under 900. */
const MORE = "inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline min-[900px]:min-h-[32px]";
/** A list row's link: at least 36 px tall, 44 under 900. */
const ROW = "min-h-[44px] px-5 py-2.5 outline-none hover:bg-neutral-canvas focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring min-[900px]:min-h-[36px]";
const ICON = "h-4 w-4";

// ------------------------------------------------------------- Needs you

function NeedsCard({ view, total, loading, failed }: { view: ReturnType<typeof needsView> | null; total: number; loading: boolean; failed: boolean }): JSX.Element | null {
  if (loading) return <Skeleton className="h-[400px] rounded-2xl" />;
  if (failed) {
    return (
      <Card title="Needs you" icon={<ListChecks className={ICON} aria-hidden="true" />}>
        <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">Queue counts didn't load.</p>
      </Card>
    );
  }
  if (!view || view.kind === "unassigned") return null;
  return (
    <Card
      title="Needs you"
      icon={<ListChecks className={ICON} aria-hidden="true" />}
      right={view.kind === "tiles" ? <span className="text-[12px] font-medium text-muted-foreground [font-variant-numeric:tabular-nums]">{total} waiting</span> : undefined}
    >
      {view.kind === "clear" ? (
        <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">Nothing is waiting in your queues.</p>
      ) : (
        <ul className="m-0 list-none p-0 py-1">
          {view.tiles.map((t, i) => (
            <li key={t.key} className="break-inside-avoid">
              <NeedsRow t={t} first={i === 0} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** One queue: its count, the label, and how long the oldest has waited. Only that line takes the amber or red (with its glyph), so a page of old queues is not a wall of red. */
function NeedsRow({ t, first }: { t: NeedsTile; first: boolean }): JSX.Element {
  const band = t.oldestAt ? ageBand(t.oldestAt) : "none";
  const Glyph = band === "red" ? AlertTriangle : Clock;
  return (
    <Link
      to={t.to}
      aria-label={tileName(t)}
      className="group flex min-h-[56px] items-center gap-3 px-5 py-2 outline-none hover:bg-neutral-canvas focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-[16px] font-semibold [font-variant-numeric:tabular-nums]",
          "bg-neutral-100 text-neutral-900",
        )}
      >
        {t.count}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold leading-5">{t.label}</span>
        {t.oldestAt ? (
          <span className={cn("flex items-center gap-1 text-[12px]", band === "red" ? "text-status-rejected-text" : band === "amber" ? "text-status-pending-text" : "text-muted-foreground")}>
            {band !== "none" && <Glyph className="h-3 w-3 shrink-0" aria-hidden="true" />}
            Oldest {waited(t.oldestAt)}
          </span>
        ) : (
          <span className="block text-[12px] text-muted-foreground">{t.group}</span>
        )}
      </span>
      {first ? (
        <span className="shrink-0 rounded-full bg-primary px-3 py-1 text-[12px] font-semibold text-primary-foreground">Open</span>
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
      )}
    </Link>
  );
}

// ------------------------------------------------------------ the lists

/**
 * Pickups and returns: the late ones (`late`) under "Overdue", the ones
 * still to come under "Due in the next 24 hours". Two cards off the one
 * list the API sends, so "due" never heads a row that is days late.
 */
function HandoversCard({ due, late }: { due: NonNullable<AdminDashboard["bookings"]>["due"]; late: boolean }): JSX.Element {
  const all = due.items.filter((h) => h.overdue === late);
  const shown = all.slice(0, DUE_SHOWN);
  const total = late ? due.overdue : due.upcoming;
  return (
    <Card
      title={late ? "Overdue" : "Due in the next 24 hours"}
      sub={late ? "Pickups and returns past their time" : undefined}
      icon={late ? <AlertTriangle className={ICON} aria-hidden="true" /> : <CalendarClock className={ICON} aria-hidden="true" />}
      right={
        total > 0 ? (
          late ? (
            <span className="rounded-full border border-status-rejected-border bg-status-rejected-tint px-2 py-0.5 text-[11px] font-semibold text-status-rejected-text">{total} late</span>
          ) : (
            <span className="font-mono text-[11px] text-muted-foreground">{total}</span>
          )
        ) : undefined
      }
      foot={
        total > shown.length ? (
          <Link to="/bookings" className={MORE}>
            {total - shown.length} more in Bookings
          </Link>
        ) : undefined
      }
    >
      {shown.length === 0 ? (
        <p className="m-0 px-5 py-5 text-[13px] text-muted-foreground">No pickups or returns due.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {shown.map((h) => (
            <li key={`${h.booking_id}-${h.kind}`} className="border-t border-border first:border-t-0">
              <HandoverRow h={h} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HandoverRow({ h }: { h: DueHandover }): JSX.Element {
  return (
    <Link to={`/bookings/${h.booking_id}`} className={cn("block", ROW)}>
      <span className="line-clamp-2 text-[13px] font-medium">{dueName(h)}</span>
      <span className="block text-[12px] text-muted-foreground [font-variant-numeric:tabular-nums]">
        <span className={cn(h.overdue && "font-semibold text-status-rejected-text")}>{dueWords(h)}</span>
        {", "}
        <span className="whitespace-nowrap font-mono">{h.ref}</span>
        {h.place && `, ${h.place}`}
      </span>
    </Link>
  );
}

function FlaggedCard({ flagged }: { flagged: NonNullable<AdminDashboard["bookings"]>["flagged"] }): JSX.Element {
  const shown = flagged.items.slice(0, FLAGGED_SHOWN);
  return (
    <Card
      title="Flagged for follow-up"
      icon={<Flag className={ICON} aria-hidden="true" />}
      right={flagged.total > 0 ? <span className="font-mono text-[11px] text-muted-foreground">{flagged.total}</span> : undefined}
      foot={
        flagged.total > shown.length ? (
          <Link to="/bookings?flagged=1" className={MORE}>
            All {flagged.total} flagged
          </Link>
        ) : undefined
      }
    >
      {shown.length === 0 ? (
        <p className="m-0 px-5 py-5 text-[13px] text-muted-foreground">No booking is flagged.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {shown.map((f) => (
            <li key={f.booking_id} className="border-t border-border first:border-t-0">
              <Link to={`/bookings/${f.booking_id}`} className={cn("block", ROW)}>
                <span className="block whitespace-nowrap font-mono text-[12px] font-semibold">{f.ref}</span>
                <span className="line-clamp-2 text-[13px]">{f.reason}</span>
                <span className="block text-[12px] text-muted-foreground">
                  {f.flagged_by ? `${f.flagged_by}, ` : ""}
                  {nairobiDateTime(f.flagged_at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RunsCard({ runs, today }: { runs: NonNullable<AdminDashboard["money"]>["runs_waiting"]; today: string }): JSX.Element {
  const shown = runs.items.slice(0, RUNS_SHOWN);
  return (
    <Card
      title="Payout runs waiting"
      icon={<Wallet className={ICON} aria-hidden="true" />}
      right={runs.total > 0 ? <span className="font-mono text-[11px] text-muted-foreground">{runsWords(runs.total, runs.net.amount)}</span> : undefined}
      foot={
        runs.total > shown.length ? (
          <Link to="/payouts" className={MORE}>
            All {runs.total} in Payouts
          </Link>
        ) : undefined
      }
    >
      {shown.length === 0 ? (
        <p className="m-0 px-5 py-5 text-[13px] text-muted-foreground">No payout run is waiting.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {shown.map((r) => {
            const when = runWhen(r, today);
            return (
              <li key={r.id} className="border-t border-border first:border-t-0">
                <Link to={`/payouts/${r.id}`} className={cn("flex items-baseline gap-2", ROW)}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{r.merchant_name}</span>
                    <span className="block text-[12px] text-muted-foreground">
                      <span className="whitespace-nowrap font-mono">{r.ref}</span>
                      {", "}
                      {when.tone === "failed" ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-status-rejected-text">
                          <AlertTriangle className="h-3 w-3 text-status-rejected-core" aria-hidden="true" />
                          {when.text}
                        </span>
                      ) : (
                        <span className={cn("whitespace-nowrap", when.tone === "late" && "font-semibold text-status-pending-text")}>{when.text}</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[13px] font-semibold [font-variant-numeric:tabular-nums]">
                    <span className="mr-1 text-[11px] font-medium text-muted-foreground">KES</span>
                    {kesFigure(r.net.amount)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function SignupsCard({ signups }: { signups: NonNullable<AdminDashboard["signups"]> }): JSX.Element {
  const m = signups.merchants;
  const r = signups.renters;
  const empty = (m?.total ?? 0) + (r?.total ?? 0) === 0;
  return (
    <Card title="Signed up today, waiting" icon={<UserPlus className={ICON} aria-hidden="true" />}>
      {empty ? (
        <p className="m-0 px-5 py-5 text-[13px] text-muted-foreground">No one who signed up today is waiting.</p>
      ) : (
        <div className="divide-y divide-border">
          {m && m.total > 0 && (
            <SignupList
              label="Merchants"
              total={m.total}
              all="/merchants"
              rows={m.items.slice(0, SIGNUPS_SHOWN).map((x) => ({ key: x.id, to: `/merchants/${x.id}`, name: x.name, note: x.submitted ? "Submitted, waiting on review" : "Still onboarding" }))}
            />
          )}
          {r && r.total > 0 && (
            <SignupList
              label="Renters"
              total={r.total}
              all="/renters?filter=pending"
              rows={r.items.slice(0, SIGNUPS_SHOWN).map((x) => ({ key: x.user_id, to: `/renters/${x.user_id}`, name: x.name, note: "Identity papers waiting" }))}
            />
          )}
        </div>
      )}
    </Card>
  );
}

function SignupList({ label, total, all, rows }: { label: string; total: number; all: string; rows: Array<{ key: string; to: string; name: string; note: string }> }): JSX.Element {
  return (
    <div className="py-1.5">
      <p className="m-0 flex items-center px-5 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">
        <span className="flex-1">
          {label} <span className="font-mono">{total}</span>
        </span>
        {total > rows.length && (
          <Link to={all} className={cn(MORE, "text-[12px] normal-case tracking-normal")}>
            All
          </Link>
        )}
      </p>
      <ul className="m-0 list-none p-0">
        {rows.map((x) => (
          <li key={x.key}>
            <Link to={x.to} className={cn("block", ROW)}>
              <span className="block text-[13px] font-medium">{x.name}</span>
              <span className="block text-[12px] text-muted-foreground">{x.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
