import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Camera, Check, ChevronRight, Copy, ExternalLink, ImageOff, Mail, MessageCircle, Phone, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatKes, kesFigure, useOnline } from "@cral/ui/v2";
import { apiBlob } from "../lib/api.js";
import { fetchBookingDetail, type AdminBookingDetail, type BookingPhoto } from "../lib/bookings-api.js";
import {
  BOOKING_PILL,
  BOOKING_STATUS_VIEW,
  BOOKING_TYPE_WORDS,
  bookingHireRows,
  bookingMoneyFoot,
  bookingMoneyRows,
  bookingNextWords,
  bookingPaymentWords,
  bookingTimeline,
  hireLengthWords,
  paymentView,
  pickupRangeWords,
  rateWords,
  renterDocsWords,
  type TimelineStep,
} from "../lib/orders-view.js";
import { TONE_PILL } from "../lib/queue-view.js";
import { nairobiDateTime } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { CaseLoadState, StaleLine } from "../components/console/review/CaseParts.js";
import { BookingActionBar, BookingFlagLine, BookingNotes } from "../components/console/booking/BookingActions.js";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * One booking, read only (Ops visibility; cancel, refund and dispute are
 * a later phase).
 *
 * On the Portal design (2026-12-17): a breadcrumb; a header with the ref
 * (copyable), the status and type pills and what the booking waits for
 * next, the car with its listing photos, and four at-a-glance tiles;
 * then a timeline (the handovers included), the hire's facts and the
 * renter's pickup photos on the left; and a sticky rail with the people
 * (phones, mail, WhatsApp, deep links, the renter's ID state) and the
 * money ledger on the right. Same call and query key as before
 * (`fetchBookingDetail`, `["admin", "bookings", id]`), the same facts
 * (`bookingHireRows`, `bookingMoneyRows`) plus the deposit, fee, refund
 * and payout lines the API now sends. Money is the API's own figures in
 * shillings with cents; the commission in shillings only, never a
 * percentage. The deposit is for Ops: a merchant never sees it. Photos
 * are fetched behind the admin token, never as a bare image source. Esc
 * goes back to the list.
 */
export function BookingDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const online = useOnline();
  const navigate = useNavigate();
  const {
    data: b,
    error,
    isError,
    isFetching,
    isPending,
    refetch,
  } = useQuery({
    queryKey: ["admin", "bookings", id],
    queryFn: () => fetchBookingDetail(id!),
    enabled: !!id,
  });

  usePageTitle(b ? b.ref : "Booking");

  // Esc returns to the list, unless something else (a menu, a field) has the key.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      navigate("/bookings");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  if (!b) {
    if (isPending && online && !isError) return <DetailSkeleton />;
    return (
      <CaseLoadState
        heading="Booking"
        backTo="/bookings"
        backLabel="Back to bookings"
        missingTitle="That isn't on file"
        missing="No booking has this link. It may have been mistyped."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const status = BOOKING_STATUS_VIEW[b.status];
  const next = bookingNextWords(b);
  const hire = bookingHireRows(b).filter((r) => r.label !== "Status" && r.label !== "Dates");
  const money = bookingMoneyRows(b).filter((r) => r.label !== "Payment");
  const pay = paymentView(b);
  const payNote = bookingPaymentWords(b);
  const car = b.vehicle;
  const carName = car ? `${car.year} ${car.make} ${car.model}` : (b.vehicle_name ?? null);
  const handoverFacts = b.handovers
    .filter((h) => h.odometer_km !== null || h.fuel_level)
    .map((h) => ({
      label: h.kind === "pickup" ? "At pickup" : "At return",
      value: [h.odometer_km !== null && `${h.odometer_km} km on the clock`, h.fuel_level && `fuel ${h.fuel_level}`].filter(Boolean).join(", "),
    }));

  return (
    <div className="pt-list font-sans text-foreground">
      <nav className="mb-2 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[.12em] text-muted-foreground" aria-label="Breadcrumb">
        <Link to="/bookings" className="hover:text-foreground max-[899px]:inline-flex max-[899px]:min-h-11 max-[899px]:items-center">
          Bookings
        </Link>
        <ChevronRight className="h-3 w-3" aria-hidden="true" />
        <span className="normal-case tracking-normal text-foreground">{b.ref}</span>
      </nav>
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="mb-4 rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04)]">
        <div className="flex flex-wrap items-start justify-between gap-5 px-6 pt-5 max-md:px-4">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge variant={BOOKING_PILL[b.status]}>{status.label}</Badge>
              <Badge variant="outline">{BOOKING_TYPE_WORDS[b.type]}</Badge>
              {next && <span className={cn("text-[12px]", next.startsWith("Return was due") ? "font-semibold text-[#B42318]" : "text-muted-foreground")}>{next}</span>}
            </div>
            <h1 className="flex items-center gap-2 font-display text-[22px] font-semibold tracking-[-.01em]">
              Booking {b.ref}
              <CopyRef value={b.ref} />
            </h1>
            <div className="mt-3 flex items-start gap-3 max-md:flex-col">
              {car && <PhotoStrip photos={car.photos} alt={carName ?? "The car"} />}
              <div className="min-w-0 text-[13px]">
                {car ? (
                  <>
                    <p className="m-0 flex items-center gap-2 font-semibold">
                      <span className={plate}>{car.registration}</span>
                      <Link to={`/vehicles/${car.id}`} className="truncate hover:underline hover:decoration-primary hover:underline-offset-[3px] max-[899px]:-my-3.5 max-[899px]:py-3.5">
                        {carName}
                      </Link>
                    </p>
                    <p className="m-0 mt-0.5 text-muted-foreground">{[car.type, car.transmission, car.fuel, car.colour, `${car.seats} seats`, car.county].filter(Boolean).join(", ")}</p>
                    <p className="m-0 mt-0.5 text-muted-foreground">
                      Listed at {formatKes(car.daily_rate.amount)} per {car.hiring_unit === "day" ? "day" : car.hiring_unit}
                      {car.status !== "live" && <span className="ml-1.5 text-[#B45309]">(listing {car.status})</span>}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="m-0 font-semibold">{b.driver ? `Driver ${b.driver.full_name}` : b.vehicle_label || "Vehicle no longer on file"}</p>
                    {b.hire_car_details && <p className="m-0 mt-0.5 text-muted-foreground">Renter's own car: {b.hire_car_details}</p>}
                  </>
                )}
                {b.driver && car && (
                  <p className="m-0 mt-0.5 text-muted-foreground">
                    With driver{" "}
                    <Link to={`/drivers/${b.driver.id}`} className="text-foreground hover:underline">
                      {b.driver.full_name}
                    </Link>
                  </p>
                )}
                {b.linked_booking && (
                  <p className="m-0 mt-0.5 text-muted-foreground">
                    Paired with{" "}
                    <Link to={`/bookings/${b.linked_booking.id}`} className="text-foreground hover:underline">
                      {b.linked_booking.ref}
                    </Link>{" "}
                    ({BOOKING_STATUS_VIEW[b.linked_booking.status].label})
                  </p>
                )}
              </div>
            </div>
          </div>
          <dl className="grid shrink-0 grid-cols-4 gap-px overflow-hidden rounded-lg border border-border bg-border max-md:w-full max-md:grid-cols-2">
            <Tile label="Total" value={kesFigure(b.gross.amount)} unit="KES" strong />
            <Tile label="Length" value={hireLengthWords(b)} note={rateWords(b)} />
            <Tile label="Pickup" value={pickupRangeWords({ pickup_at: b.pickup_at, dropoff_at: b.pickup_at })} note={timeOf(b.pickup_at)} />
            <Tile label="Drop-off" value={pickupRangeWords({ pickup_at: b.dropoff_at, dropoff_at: b.dropoff_at })} note={timeOf(b.dropoff_at)} />
          </dl>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#F1F2F5] px-6 py-2.5 max-md:px-4">
          <p className="m-0 text-[12px] text-muted-foreground">Requested {nairobiDateTime(b.created_at)}. Cancellations, refunds and disputes are not handled from here yet.</p>
          <BookingActionBar b={b} online={online} />
        </div>
      </header>
      <BookingFlagLine b={b} />

      <div className="grid grid-cols-12 gap-4 max-lg:grid-cols-1">
        <div className="col-span-7 grid content-start gap-4 max-lg:col-span-1">
          <Card title="What happened">
            <Timeline steps={bookingTimeline(b)} />
          </Card>
          <Card title="The hire">
            <Facts rows={[{ label: "Dates", value: `${nairobiDateTime(b.pickup_at)} to ${nairobiDateTime(b.dropoff_at)}` }, { label: "Rate", value: rateWords(b) }, ...hire, ...handoverFacts]} />
          </Card>
          <BookingNotes b={b} online={online} />
          <Card title={`Pickup photos${b.condition_photos.length ? ` (${b.condition_photos.length})` : ""}`}>
            {b.condition_photos.length ? (
              <PhotoGrid photos={b.condition_photos} />
            ) : (
              <p className="m-0 flex items-center gap-2 px-5 py-4 text-[13px] text-muted-foreground">
                <Camera className="h-4 w-4" /> The renter took no condition photos at pickup{b.status === "requested" || b.status === "quoted" || b.status === "confirmed" ? " yet" : ""}.
              </p>
            )}
          </Card>
        </div>

        <aside className="col-span-5 grid content-start gap-4 lg:sticky lg:top-20 max-lg:col-span-1">
          <Card title="People">
            <ul className="m-0 grid list-none gap-0 p-0">
              <Person
                role="Renter"
                name={b.hirer_name}
                to={`/renters/${b.hirer_id}`}
                phone={b.hirer_phone}
                email={b.hirer_email}
                tag={
                  b.hirer_id_verified ? (
                    <Badge variant="green" className="gap-1">
                      <ShieldCheck className="h-3 w-3" /> ID verified
                    </Badge>
                  ) : (
                    // The shortcut: the renter's file is where the documents are reviewed.
                    <Link to={`/renters/${b.hirer_id}`} className="inline-flex items-center gap-2 rounded-full border border-[#F3DCA8] bg-[#FFF7E6] py-1 pl-2.5 pr-1.5 text-[12px] font-semibold text-[#8A4B00] hover:border-[#E3B86A] max-[899px]:min-h-11" aria-label="Review the renter's documents">
                      <ShieldAlert className="h-3 w-3" />
                      {renterDocsWords(b.hirer_documents) ?? "Documents pending"}
                      <span className="rounded-full bg-[#8A4B00] px-2 py-0.5 text-[11px] text-white">Review</span>
                    </Link>
                  )
                }
              />
              <Person role="Owner" name={b.merchant_name} to={`/merchants/${b.merchant_id}`} phone={b.merchant_phone} email={b.merchant_email} />
              {b.driver && <Person role="Driver" name={b.driver.full_name} to={`/drivers/${b.driver.id}`} phone={b.driver.phone} email={null} tag={<Badge variant="outline">{b.driver.county}</Badge>} />}
            </ul>
          </Card>
          <Card
            title="Money"
            foot={[
              bookingMoneyFoot(b.status),
              b.payout.detail ? `Paid out by ${b.payout.method === "bank" ? "bank transfer" : "M-Pesa"} to ${b.payout.detail}${b.payout.account_name ? ` (${b.payout.account_name})` : ""}.` : "No payout destination on the booking yet.",
              "Commission is the platform's share, in shillings, for Ops only. The owner never sees the deposit.",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <dl className="m-0 grid gap-0">
              {money.map((r, i) => (
                <Line key={r.label} label={r.label.replace(" (Ops only)", "")} value={r.value} strong={i === 0} />
              ))}
              <Line
                label={b.deposit.amount === 0 ? "Deposit" : b.deposit_released ? "Deposit, released" : "Deposit held"}
                value={formatKes(b.deposit.amount)}
                note={b.deposit.amount === 0 ? "None was taken" : b.deposit_release_at && !b.deposit_released ? `Releases ${nairobiDateTime(b.deposit_release_at)}` : undefined}
              />
              {b.cancellation_fee && <Line label="Cancellation fee" value={formatKes(b.cancellation_fee.amount)} />}
              {b.refund && <Line label="Refunded" value={formatKes(b.refund.amount)} />}
              <div className="flex items-start justify-between gap-4 px-5 py-2.5 text-[13px]">
                <dt className="text-muted-foreground">Payment</dt>
                <dd className="m-0 grid justify-items-end gap-1">
                  <Badge variant={TONE_PILL[pay.tone]}>{pay.label}</Badge>
                  {payNote !== pay.label && <span className="max-w-[16rem] text-right text-[12px] leading-snug text-muted-foreground">{payNote}</span>}
                </dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}

const plate = "inline-block max-w-24 truncate rounded bg-[#F1F2F5] px-1.5 py-px align-middle font-mono text-[10px] font-semibold leading-[1.4] tracking-[.02em] text-[#4B5563]";
const timeOf = (iso: string) => nairobiDateTime(iso).split(", ").pop() ?? "";

function Tile({ label, value, unit, note, strong }: { label: string; value: string; unit?: string; note?: string; strong?: boolean }): JSX.Element {
  return (
    <div className="grid min-w-[7.5rem] content-start gap-0.5 bg-card px-4 py-3">
      <dt className="text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{label}</dt>
      <dd className={cn("m-0 whitespace-nowrap text-[15px] [font-variant-numeric:tabular-nums]", strong ? "font-semibold" : "font-medium")}>
        {unit && <span className="mr-1 text-[11px] font-medium text-muted-foreground">{unit}</span>}
        {value}
      </dd>
      {note && <dd className="m-0 text-[12px] text-muted-foreground">{note}</dd>}
    </div>
  );
}

function Card({ title, foot, children }: { title: string; foot?: string; children: ReactNode }): JSX.Element {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04)]" aria-label={title}>
      <h2 className="m-0 border-b border-[#F1F2F5] bg-[#FAFBFC] px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">{title}</h2>
      {children}
      {foot && <p className="m-0 border-t border-[#F1F2F5] px-5 py-2.5 text-[12px] leading-snug text-muted-foreground">{foot}</p>}
    </section>
  );
}

function Line({ label, value, note, strong }: { label: string; value: string; note?: string | undefined; strong?: boolean }): JSX.Element {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 border-b border-[#F1F2F5] px-5 py-2.5 text-[13px]", strong && "font-semibold")}>
      <dt className={cn("grid", strong ? "text-foreground" : "text-muted-foreground")}>
        {label}
        {note && <span className="text-[12px] font-normal text-muted-foreground">{note}</span>}
      </dt>
      <dd className="m-0 font-mono text-[13px] [font-variant-numeric:tabular-nums]">{value}</dd>
    </div>
  );
}

function Facts({ rows }: { rows: Array<{ label: string; value: string }> }): JSX.Element {
  const last = rows.length - 1;
  return (
    <dl className="m-0 grid grid-cols-[minmax(8rem,34%)_1fr] gap-x-6 px-5 text-[13px]">
      {rows.map((r, i) => (
        <div key={r.label} className="contents">
          <dt className={cn("py-2.5 text-muted-foreground", i < last && "border-b border-[#F1F2F5]")}>{r.label}</dt>
          <dd className={cn("m-0 whitespace-pre-wrap break-words py-2.5", i < last && "border-b border-[#F1F2F5]")}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const DOT: Record<TimelineStep["state"], string> = {
  done: "border-[#13724A] bg-[#13724A]",
  current: "border-primary bg-primary shadow-[0_0_0_4px_#EEF1FF]",
  overdue: "border-[#B42318] bg-[#B42318] shadow-[0_0_0_4px_#FEE4E2]",
  upcoming: "border-[#CBD2DC] bg-card",
  skipped: "border-[#E6E9EE] bg-[#F1F2F5]",
};

function Timeline({ steps }: { steps: TimelineStep[] }): JSX.Element {
  return (
    <ol className="m-0 grid list-none gap-0 px-5 py-3">
      {steps.map((s, i) => (
        <li key={s.key} className="relative grid grid-cols-[1rem_1fr_auto] items-start gap-x-3 pb-4 last:pb-1">
          {i < steps.length - 1 && <span className={cn("absolute left-[7px] top-4 h-full w-px", s.state === "done" ? "bg-[#13724A]/40" : "bg-[#E6E9EE]")} aria-hidden="true" />}
          <span className={cn("relative mt-[3px] h-3.5 w-3.5 rounded-full border-2", DOT[s.state])} aria-hidden="true" />
          <div className="min-w-0">
            <p className={cn("m-0 text-[13px]", s.state === "upcoming" || s.state === "skipped" ? "text-muted-foreground" : s.state === "overdue" ? "font-semibold text-[#B42318]" : "font-medium text-foreground")}>
              {s.label}
              {s.state === "skipped" && <span className="ml-1.5 text-[11px] uppercase tracking-[.06em] text-muted-foreground">not reached</span>}
            </p>
            {s.note && <p className={cn("m-0 mt-0.5 text-[12px] leading-snug", s.state === "overdue" ? "text-[#B42318]" : "text-muted-foreground")}>{s.note}</p>}
          </div>
          <span className="whitespace-nowrap text-[12px] text-muted-foreground [font-variant-numeric:tabular-nums]">{s.state === "skipped" ? "" : (s.at ?? "")}</span>
        </li>
      ))}
    </ol>
  );
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** A Kenyan number as WhatsApp wants it: digits only, country code first. */
const waNumber = (phone: string) => phone.replace(/\D/g, "").replace(/^0/, "254");

function Person({ role, name, to, phone, email, tag }: { role: string; name: string; to: string; phone: string | null; email: string | null; tag?: ReactNode }): JSX.Element {
  return (
    <li className="flex items-start gap-3 border-b border-[#F1F2F5] px-5 py-3 last:border-b-0">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#EEF1FF] font-display text-[12px] font-semibold text-primary" aria-hidden="true">
        {initialsOf(name) || "?"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">
          {role}
          <Link to={to} className="inline-flex items-center gap-1 normal-case tracking-normal text-primary hover:underline max-[899px]:-my-3.5 max-[899px]:py-3.5" aria-label={`Open ${name}'s file`}>
            Open file <ExternalLink className="h-3 w-3" />
          </Link>
        </p>
        <p className="m-0 truncate text-[13px] font-semibold text-foreground">{name}</p>
        <p className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
          {phone ? (
            <>
              <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-foreground hover:underline max-[899px]:min-h-11">
                <Phone className="h-3 w-3 text-muted-foreground" /> {phone}
              </a>
              <a href={`https://wa.me/${waNumber(phone)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#13724A] hover:underline">
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </a>
            </>
          ) : (
            <span className="text-muted-foreground">No phone on file</span>
          )}
          {email && (
            <a href={`mailto:${email}`} className="inline-flex min-w-0 items-center gap-1 text-muted-foreground hover:text-foreground max-[899px]:min-h-11">
              <Mail className="h-3 w-3 shrink-0" />
              <span className="truncate">{email}</span>
            </a>
          )}
        </p>
        {tag && <p className="m-0 mt-1.5">{tag}</p>}
      </div>
    </li>
  );
}

/** An image behind the admin token: fetched as a blob, shown from an object URL, revoked on unmount. */
function useAuthedImage(path: string | null): { url: string | null; failed: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path) return;
    let made: string | null = null;
    let live = true;
    setUrl(null);
    setFailed(false);
    apiBlob(path)
      .then((blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return { url, failed };
}

function Photo({ photo, alt, className }: { photo: BookingPhoto | null; alt: string; className: string }): JSX.Element {
  const { url, failed } = useAuthedImage(photo?.url ?? null);
  if (!photo || failed) {
    return (
      <span className={cn("grid place-items-center bg-[#F1F2F5] text-muted-foreground", className)} aria-label={photo ? "Photo failed to load" : "No photo"} role="img">
        <ImageOff className="h-4 w-4" />
      </span>
    );
  }
  if (!url) return <Skeleton className={className} />;
  return <img src={url} alt={alt} className={cn("object-cover", className)} />;
}

/** The listing's first photo large, two more small; none at all says so. */
function PhotoStrip({ photos, alt }: { photos: BookingPhoto[]; alt: string }): JSX.Element {
  const [first, ...rest] = photos;
  return (
    <div className="flex shrink-0 gap-1.5">
      <Photo photo={first ?? null} alt={alt} className="h-[76px] w-[112px] rounded-lg" />
      {rest.length > 0 && (
        <div className="grid grid-cols-1 gap-1.5">
          {rest.slice(0, 2).map((p, i) => (
            <Photo key={p.document_id} photo={p} alt={`${alt}, photo ${i + 2}`} className="h-[35px] w-[52px] rounded-md" />
          ))}
        </div>
      )}
    </div>
  );
}

function PhotoGrid({ photos }: { photos: BookingPhoto[] }): JSX.Element {
  return (
    <ul className="m-0 grid list-none grid-cols-4 gap-2 p-4 max-md:grid-cols-2">
      {photos.map((p, i) => (
        <li key={p.document_id} className="grid gap-1">
          <Photo photo={p} alt={`Pickup photo ${i + 1}`} className="aspect-[4/3] w-full rounded-lg" />
          <span className="text-[11px] text-muted-foreground">{nairobiDateTime(p.uploaded_at)}</span>
        </li>
      ))}
    </ul>
  );
}

function CopyRef({ value }: { value: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="inline-grid h-6 w-6 max-[899px]:-my-2 max-[899px]:w-11 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={copied ? "Copied" : "Copy the booking ref"}
      onClick={() => {
        navigator.clipboard
          ?.writeText(value)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-[#13724A]" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/** The same layout as the loaded page, so nothing jumps. */
function DetailSkeleton(): JSX.Element {
  return (
    <div className="pt-list" role="status" aria-busy="true" aria-label="Loading the booking">
      <Skeleton className="mb-3 h-3 w-40" />
      <div className="mb-4 rounded-xl border border-border bg-card p-6">
        <Skeleton className="mb-3 h-5 w-32" />
        <Skeleton className="mb-3 h-7 w-56" />
        <div className="flex gap-3">
          <Skeleton className="h-[76px] w-[112px] rounded-lg" />
          <div className="grid content-start gap-2">
            <Skeleton className="h-3 w-48" />
            <Skeleton className="h-3 w-64" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-12 gap-4 max-lg:grid-cols-1">
        <div className="col-span-7 grid gap-4 max-lg:col-span-1">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
        <div className="col-span-5 grid gap-4 max-lg:col-span-1">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-52 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export type { AdminBookingDetail };
