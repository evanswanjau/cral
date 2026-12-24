import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, Banknote, Bell, CalendarDays, Car, CheckCircle2, ChevronRight, Hourglass, KeyRound, ListChecks, Tag, Wallet } from "lucide-react";
import { Plate, kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CARD_MORE, CARD_ROW } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { toneVariant } from "../../lib/tone.js";
import type { StatusTone } from "@cral/ui/v2";
import type { Fix, HandoverKind, Waiting } from "../../lib/today.js";
import { BarChart, Spark, type ChartSeries } from "./Charts.js";

/**
 * Merchant Today in the admin dashboard's layout (2026-12-24, owner's
 * ask): headline tiles, payouts by month, and what needs doing. Props
 * only, so it renders in a node test. Not from a canvas (none exists):
 * built from the admin Portal and the tokens.
 *
 * Every figure is one the API sent. Money is net shillings only: never a
 * commission percentage, never a hirer's deposit, no gross beside net, and
 * no percentage change either (a part month against a whole one).
 */

export interface HandoverView {
  kind: HandoverKind;
  late: boolean;
  ref: string;
  day: string;
  time: string;
  what: string;
  who: string;
  action: { label: string; to: string };
}

export interface MonthNet {
  /** "December 2026". */
  heading: string;
  /** "Dec". */
  axis: string;
  cents: number;
  current: boolean;
}

export interface TodayViewProps {
  /** "Good morning, Wanjiru". */
  heading: string;
  /** e.g. "Mon 7 Dec". */
  dateLine: string;
  /** Net shillings only. Null for a seller with no payouts (their fees are a fix row). */
  money: { nextPayoutCents: number; nextPayoutDay: string | null; paidThisMonthCents: number; paidLastMonthCents: number } | null;
  /** Payout runs by run date, sent or not (so never "paid out"); `enough` is false under three months with a payout, where bars would read as a trend that isn't there. */
  months: { series: MonthNet[]; enough: boolean } | null;
  /** Null for a merchant who hires nothing out. */
  hires: { onHire: number; under: string } | null;
  /** Cars for sale that are live. Null for a merchant who sells none. */
  forSale: number | null;
  /** "Account documents are in review." while CRAL checks them; never a tick. */
  reviewLine: string | null;
  handover: HandoverView | null;
  /** The handover card's button is the page's one primary action. */
  handoverIsPrimary: boolean;
  /** The one primary action when it isn't the handover. */
  primary: { label: string; to: string } | null;
  waiting: Waiting[];
  fixes: Fix[];
  week: { count: number; rows: Array<{ id: string; what: string; who: string; when: string; status: { tone: StatusTone; label: string }; netCents: number }> } | null;
  latest: Array<{ id: string; title: string; when: string; to: string; unread: boolean }>;
  driverOnly: boolean;
}

interface NeedRow {
  id: string;
  to: string;
  title: string;
  note: string;
  tone: StatusTone | "plain";
}

/** Everything to act on, in one list, so the tile's count and the card's rows always agree. */
export function needRows(p: Pick<TodayViewProps, "handover" | "handoverIsPrimary" | "waiting" | "fixes">): NeedRow[] {
  const h = p.handover;
  return [
    ...(h && p.handoverIsPrimary
      ? [{ id: "handover", to: h.action.to, title: `${h.kind === "pickup" ? "Pickup" : "Return"} ${h.day === "Today" ? "today" : h.day} at ${h.time}`, note: h.late ? "Late" : "Due", tone: h.late ? ("rejected" as const) : ("pending" as const) }]
      : []),
    ...p.waiting.map((w) => ({ id: w.id, to: w.to, title: w.title, note: "Waiting on you", tone: "plain" as const })),
    ...p.fixes.map((f) => ({ id: f.id, to: f.to, title: f.title, note: f.badge, tone: f.tone })),
  ];
}

export function TodayView(p: TodayViewProps): JSX.Element {
  const job = p.driverOnly ? "job" : "booking";
  const main: JSX.Element[] = [];
  if (p.months) main.push(<PayoutsCard key="months" months={p.months} />);
  if (p.week) main.push(<WeekCard key="week" week={p.week} job={job} />);
  const side: JSX.Element[] = [];
  if (p.hires) side.push(<HandoverCard key="next" h={p.handover} primary={p.handoverIsPrimary} job={job} />);
  side.push(<NeedsCard key="needs" rows={needRows(p)} reviewLine={p.reviewLine} />);
  const latest = p.latest.length > 0 ? <LatestCard key="latest" rows={p.latest} /> : null;
  // On a phone the columns dissolve, so the page reads: next handover, what needs you, this week, payouts, latest.
  const ORDER: Record<string, string> = { next: "max-[1099px]:order-1", needs: "max-[1099px]:order-2", week: "max-[1099px]:order-3", months: "max-[1099px]:order-4", latest: "max-[1099px]:order-5" };
  const column = (cards: JSX.Element[]) => (
    <div className="flex min-w-0 flex-col gap-5 max-[1099px]:contents">
      {cards.map((c) => (
        <div key={c.key} className={cn("grid min-w-0", ORDER[String(c.key)])}>
          {c}
        </div>
      ))}
    </div>
  );
  return (
    <div className="font-sans text-foreground">
      <header className="mb-5">
        <h1 className="m-0 font-display text-[26px] font-semibold leading-tight tracking-[-.015em]">{p.heading}</h1>
        <p className="m-0 mt-1 text-[14px] text-muted-foreground">{p.dateLine}</p>
      </header>
      <div className="grid gap-5">
        <Tiles {...p} />
        <div className={cn("grid grid-cols-1 gap-5", main.length > 0 ? "min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" : "min-[1100px]:grid-cols-2")}>
          {main.length > 0 ? (
            <>
              {column(main)}
              {column(latest ? [...side, latest] : side)}
            </>
          ) : (
            <>
              {column(side)}
              {latest && column([latest])}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tiles

interface Tile {
  key: string;
  label: string;
  icon: ReactNode;
  value: string;
  money?: boolean;
  under: string;
  spark?: number[];
  to?: string;
}

function tilesFor(p: TodayViewProps): Tile[] {
  const tiles: Tile[] = [];
  if (p.money) {
    tiles.push({
      key: "next",
      label: "Next payout",
      icon: <Wallet />,
      value: kesFigure(p.money.nextPayoutCents),
      money: true,
      under: p.money.nextPayoutDay ?? "Nothing waiting yet",
      to: "/payouts",
    });
    tiles.push({
      key: "paid",
      label: "Paid out this month",
      icon: <Banknote />,
      value: kesFigure(p.money.paidThisMonthCents),
      money: true,
      under: `Last month's payouts KES ${kesFigure(p.money.paidLastMonthCents)}`,
      // Full months only: the running one would draw as a drop.
      ...(p.months?.enough ? { spark: p.months.series.filter((m) => !m.current).map((m) => m.cents) } : {}),
      to: "/payouts",
    });
  }
  if (p.hires) tiles.push({ key: "hire", label: p.driverOnly ? "Jobs running" : "On hire now", icon: <Car />, value: String(p.hires.onHire), under: p.hires.under, to: "/bookings" });
  else if (p.forSale !== null) tiles.push({ key: "sale", label: "Cars for sale", icon: <Tag />, value: String(p.forSale), under: "Live on CRAL", to: "/sales" });
  return tiles;
}

function Tiles(p: TodayViewProps): JSX.Element {
  const tiles = tilesFor(p);
  const todo = needRows(p).length;
  const box = "flex min-w-0 flex-col overflow-hidden rounded-2xl border p-4 shadow-[0_1px_3px_rgba(16,24,40,.06)] min-[560px]:p-5";
  return (
    <div
      className="grid grid-cols-2 gap-3 min-[560px]:gap-5 min-[1100px]:[grid-template-columns:repeat(var(--tiles),minmax(0,1fr))]"
      style={{ "--tiles": Math.max(2, tiles.length + 1) } as CSSProperties}
    >
      {/* The one filled tile is the thing to act on. */}
      <section className={cn(box, "border-transparent bg-primary text-white shadow-[0_8px_24px_-8px_hsl(var(--primary)/.55)]", tiles.length !== 1 && "max-[1099px]:col-span-2", tiles.length === 3 && "min-[700px]:max-[1099px]:col-span-1")} aria-label="Needs you">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 [&_svg]:h-[18px] [&_svg]:w-[18px]">
            <ListChecks aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 text-[13px] font-medium text-white/90">Needs you</span>
        </div>
        <p className="m-0 mt-4 font-display text-[40px] font-semibold leading-none tracking-[-.02em] [font-variant-numeric:tabular-nums]">{todo}</p>
        <p className="m-0 mt-2.5 min-h-[24px] text-[13px] text-white/90">{todo === 0 ? "Nothing needs you" : todo === 1 ? "thing to do" : "things to do"}</p>
        {p.primary && (
          <Link
            to={p.primary.to}
            className="mt-auto inline-flex min-h-[44px] max-w-full items-center gap-2 self-start rounded-full bg-white px-4 py-2 text-[13px] font-semibold leading-snug text-primary no-underline outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
          >
            {p.primary.label}
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        )}
      </section>
      {tiles.map((t, i) => (
        <Link
          key={t.key}
          to={t.to ?? "/"}
          className={cn(
            box,
            "border-border bg-card text-foreground no-underline outline-none transition-transform hover:-translate-y-0.5 hover:border-neutral-300 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0",
            // An odd tile left alone on a phone's last row takes the whole row.
            tiles.length === 3 && i === 2 && "max-[699px]:col-span-2",
          )}
        >
          <span className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cruz-blue-50 text-primary [&_svg]:h-[18px] [&_svg]:w-[18px]" aria-hidden="true">
              {t.icon}
            </span>
            <span className="min-w-0 flex-1 text-[13px] font-medium text-neutral-600">{t.label}</span>
          </span>
          <span className="mt-4 block whitespace-nowrap font-display text-[22px] font-semibold leading-none tracking-[-.02em] [font-variant-numeric:tabular-nums] min-[560px]:text-[30px]">
            {t.money && <span className="mr-1.5 font-sans text-[13px] font-medium tracking-normal text-muted-foreground">KES</span>}
            {t.value}
          </span>
          <span className="mt-2.5 block min-h-[24px] text-[12px] text-muted-foreground">{t.under}</span>
          {t.spark && (
            <span className="-mx-4 -mb-4 mt-auto block pt-3 min-[560px]:-mx-5 min-[560px]:-mb-5">
              <Spark values={t.spark} />
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- cards

function PayoutsCard({ months }: { months: NonNullable<TodayViewProps["months"]> }): JSX.Element {
  const series: ChartSeries[] = [{ name: "Payouts", values: months.series.map((m) => m.cents), mark: "fill-primary", swatch: "bg-primary" }];
  const last = months.series[months.series.length - 1];
  return (
    <Card title="Payouts by month" sub={`Shillings you keep, by payout date, last ${months.series.length} months`} plain>
      {months.enough && (
        <dl className="m-0 flex flex-wrap gap-x-10 gap-y-2 px-5 pb-4">
          {[...months.series].slice(-2).reverse().map((x) => (
            <div key={x.heading}>
              <dt className="text-[12px] text-muted-foreground">{x.current ? `${x.heading} so far` : x.heading}</dt>
              <dd className="m-0 whitespace-nowrap font-display text-[24px] font-semibold leading-tight tracking-[-.01em] [font-variant-numeric:tabular-nums]">
                <span className="mr-1 font-sans text-[11px] font-medium text-muted-foreground">KES</span>
                {kesFigure(x.cents)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {months.enough ? (
        <div className="px-5 pb-4">
          <BarChart
            headings={months.series.map((m) => m.heading)}
            axis={months.series.map((m) => m.axis)}
            series={series}
            format={kesFigure}
            unit={100}
            height={260}
            partLast={last?.current ?? false}
            label={`Your payouts in each of the last ${months.series.length} months.`}
          />
        </div>
      ) : (
        <p className="m-0 px-5 pb-5 text-[13px] text-muted-foreground">A chart shows here once you have payouts in three different months.</p>
      )}
    </Card>
  );
}

function HandoverCard({ h, primary, job }: { h: HandoverView | null; primary: boolean; job: string }): JSX.Element {
  if (!h) {
    return (
      <Card title="Nothing to hand over" icon={<KeyRound aria-hidden="true" />} foot={<Link to="/bookings" className={CARD_MORE}>{`See ${job}s`}</Link>}>
        <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">Your next pickups and returns show here.</p>
      </Card>
    );
  }
  return (
    <Card title={h.kind === "pickup" ? "Next pickup" : "Next return"} icon={<KeyRound aria-hidden="true" />} right={h.late ? <Badge variant="red">Late</Badge> : undefined}>
      <div className="grid gap-3 px-5 py-4">
        <p className="m-0 flex flex-wrap items-baseline gap-x-2">
          <span className="text-[14px] font-medium">{h.day}</span>
          <span className="font-display text-[30px] font-semibold leading-none tracking-[-.02em] [font-variant-numeric:tabular-nums]">{h.time}</span>
        </p>
        <div className="min-w-0">
          <p className="m-0 text-[14px] font-semibold">{h.what}</p>
          <p className="m-0 mt-0.5 text-[13px] text-muted-foreground">{h.who}</p>
        </div>
        <div>
          <Plate value={h.ref} kind="Booking" />
        </div>
        <Button asChild size="lg" variant={primary ? "default" : "outline"} className="w-full no-underline">
          <Link to={h.action.to}>{h.action.label}</Link>
        </Button>
      </div>
    </Card>
  );
}

function NeedsCard({ rows, reviewLine }: { rows: NeedRow[]; reviewLine: string | null }): JSX.Element {
  return (
    <Card title="Needs you" icon={<ListChecks aria-hidden="true" />} right={rows.length > 0 ? `${rows.length} to do` : undefined}>
      {reviewLine && (
        <p className="m-0 flex items-center gap-2 border-b border-border px-5 py-3 text-[13px] text-muted-foreground last:border-b-0">
          <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
          {reviewLine}
        </p>
      )}
      {rows.length === 0 ? (
        !reviewLine && <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">Nothing needs fixing.</p>
      ) : (
        <ul className="m-0 list-none p-0 py-1">
          {rows.map((r) => {
            const Glyph = r.tone === "plain" ? CheckCircle2 : AlertTriangle;
            return (
              <li key={r.id}>
                <Link to={r.to} className={cn("group flex items-center gap-3", CARD_ROW)}>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700">
                    <Glyph className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold leading-5 [overflow-wrap:anywhere]">{r.title}</span>
                    <span className={cn("block text-[12px]", r.tone === "rejected" ? "text-status-rejected-text" : r.tone === "pending" ? "text-status-pending-text" : "text-muted-foreground")}>{r.note}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function WeekCard({ week, job }: { week: NonNullable<TodayViewProps["week"]>; job: string }): JSX.Element {
  return (
    <Card
      title="This week"
      icon={<CalendarDays aria-hidden="true" />}
      right={week.count > 0 ? `${week.count} ${week.count === 1 ? job : `${job}s`}` : undefined}
      foot={
        <Link to="/bookings" className={CARD_MORE}>
          {`All ${job}s`}
        </Link>
      }
    >
      {week.rows.length === 0 ? (
        <p className="m-0 px-5 py-4 text-[13px] text-muted-foreground">{`No ${job}s this week.`}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {week.rows.map((b) => (
            <li key={b.id} className="border-t border-border first:border-t-0">
              <Link to={`/bookings/${b.id}`} className={cn("flex items-center gap-3", CARD_ROW)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{b.what}</span>
                  <span className="block truncate text-[12px] text-muted-foreground">
                    {b.when}, {b.who}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 min-[560px]:flex-row-reverse min-[560px]:items-center min-[560px]:gap-4">
                  <span className="whitespace-nowrap text-right text-[13px] font-semibold [font-variant-numeric:tabular-nums] min-[560px]:min-w-[96px]">
                    <span className="mr-1 text-[11px] font-medium text-muted-foreground">KES</span>
                    {kesFigure(b.netCents)}
                  </span>
                  <Badge variant={toneVariant(b.status.tone)}>{b.status.label}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LatestCard({ rows }: { rows: TodayViewProps["latest"] }): JSX.Element {
  return (
    <Card
      title="Latest"
      icon={<Bell aria-hidden="true" />}
      foot={
        <Link to="/notifications" className={CARD_MORE}>
          All notifications
        </Link>
      }
    >
      <ul className="m-0 list-none p-0">
        {rows.map((r) => (
          <li key={r.id} className="border-t border-border first:border-t-0">
            <Link to={r.to} className={cn("block", CARD_ROW)}>
              <span className="line-clamp-2 text-[13px] font-medium">{r.title}</span>
              <span className="block text-[12px] text-muted-foreground">
                {r.when}
                {r.unread && <span className="font-semibold text-primary">, unread</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
