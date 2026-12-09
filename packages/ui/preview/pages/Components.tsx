import { useState, type ReactNode } from "react";
import { BookingRoad, HIRE_STOPS } from "../../src/v2/BookingRoad.js";
import { BottomTabs, Rail } from "../../src/v2/BottomTabs.js";
import { Button, IconButton } from "../../src/v2/Button.js";
import { Chip, ChipRow } from "../../src/v2/Chip.js";
import { DateField, Field, Select } from "../../src/v2/Field.js";
import { ListingCard } from "../../src/v2/ListingCard.js";
import { formatKes } from "../../src/v2/money.js";
import { Plate } from "../../src/v2/Plate.js";
import { PriceSlip } from "../../src/v2/PriceSlip.js";
import { Sheet, SidePanel } from "../../src/v2/Sheet.js";
import { ClearState, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar } from "../../src/v2/States.js";
import { StatusBadge } from "../../src/v2/StatusBadge.js";
import { Stepper } from "../../src/v2/Stepper.js";
import { Tabs } from "../../src/v2/Tabs.js";
import { useFrame } from "../frame.js";
import { listings } from "../sample-data.js";

/** Each specimen box counts as its own surface for the one-skew rule. */
function Spec({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="pv-spec">
      <header className="pv-spec__head">
        <h2 className="pv-spec__h">{title}</h2>
        {note && <p className="pv-spec__note">{note}</p>}
      </header>
      <div className="pv-spec__body">{children}</div>
    </section>
  );
}

const SWATCHES = [
  ["Ink", "#1A1F2B"], ["Night", "#0B0F1A"], ["Cruz blue", "#0F23A8"], ["Cruz red", "#D81E32"],
  ["Boost", "#B5179F"], ["Paper", "#FBF8F2"], ["Canvas", "#FAFBFC"], ["Neutral 600", "#5A6373"],
] as const;

export function Components(): JSX.Element {
  const { host } = useFrame();
  const [tab, setTab] = useState("cars");
  const [nav, setNav] = useState("today");
  const [chips, setChips] = useState<string[]>(["Nairobi"]);
  const [sheet, setSheet] = useState(false);
  const [panel, setPanel] = useState(false);
  const [stamp, setStamp] = useState(0);
  const [stop, setStop] = useState(2);
  const [days, setDays] = useState(3);
  const [driver, setDriver] = useState(false);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  const lines = [
    { id: "hire", label: `${days} ${days === 1 ? "day" : "days"} hire`, detail: `${formatKes(450_000)} x ${days}`, cents: 450_000 * days },
    ...(driver ? [{ id: "driver", label: "Driver", detail: `${formatKes(250_000)} x ${days}`, cents: 250_000 * days }] : []),
  ];

  return (
    <div className="pv-components">
      <header className="pv-components__head">
        <p className="cr-overline">@cral/ui v2</p>
        <h1 className="cr-display pv-components__h">Components</h1>
        <p className="cr-muted">Catalogue page: several skewed specimens here, but only one per surface in the product.</p>
        <p className="cr-muted">Archivo wdth 110 for display, Instrument Sans for everything you read, IBM Plex Mono for refs and money.</p>
      </header>

      <Spec title="Colour and type" note="From tokens.ts. Status colour never stands alone.">
        <div className="pv-swatches">
          {SWATCHES.map(([n, hex]) => (
            <div key={n} className="pv-swatch">
              <span style={{ background: hex }} />
              <b>{n}</b>
              <code>{hex}</code>
            </div>
          ))}
        </div>
        <p className="cr-display" style={{ fontSize: 50, margin: "16px 0 4px" }}>Hire a car</p>
        <p className="cr-title" style={{ fontSize: 32, margin: 0 }}>Toyota Axio 2016</p>
        <p style={{ margin: "8px 0 0" }}>Instrument Sans body, 15/24. <span className="cr-money">CB-261206-014  KES 13,500</span></p>
      </Spec>

      <Spec title="Buttons" note="52 / 44 / 36 (36 keeps a 44 px hit area). Press to feel the give. Boost is the only skewed control.">
        <div className="pv-row-wrap">
          <Button size="lg">Request to book</Button>
          <Button variant="secondary">Share</Button>
          <Button variant="ghost">See all</Button>
          <Button variant="danger">Reject</Button>
          <Button variant="boost" icon="spark">Boost listing</Button>
        </div>
        <div className="pv-row-wrap">
          <Button icon="search">Search cars</Button>
          <Button size="sm" variant="secondary">Replace</Button>
          <Button loading={loading} onClick={() => { setLoading(true); window.setTimeout(() => setLoading(false), 1600); }}>
            Pay KES 13,500
          </Button>
          <Button disabled>Disabled</Button>
          <IconButton icon="share" label="Share" />
          <IconButton icon="x" label="Close" tone="solid" />
        </div>
      </Spec>

      <Spec title="Chips" note="The leading slot turns into a check, so the chip never changes width.">
        <ChipRow label="Sample filters">
          {["Nairobi", "Mombasa", "Kiambu", "Nakuru", "Kisumu"].map((c) => (
            <Chip key={c} icon="pin" selected={chips.includes(c)} onClick={() => setChips((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))}>
              {c}
            </Chip>
          ))}
          <Chip selected={chips.includes("auto")} onClick={() => setChips((x) => (x.includes("auto") ? x.filter((y) => y !== "auto") : [...x, "auto"]))}>
            Automatic
          </Chip>
        </ChipRow>
      </Spec>

      <Spec title="Fields" note="Label above, 48 px, 16 px text so phones don't zoom. Native date and select pickers.">
        <div className="pv-fields">
          <Field label="Where" icon="pin" placeholder="Town or area" />
          <DateField label="Pickup" defaultValue="2026-12-12" />
          <Select label="Machine" options={[{ value: "a", label: "Any machine" }, { value: "b", label: "Excavator" }]} />
          <Field label="Phone" defaultValue="0700 000" error="That number looks short" />
        </div>
      </Spec>

      <Spec title="Tabs" note="One indicator slides between tabs. Arrow keys, Home and End work.">
        <Tabs label="Services" idBase="spec" hasPanels={false} value={tab} onChange={setTab}
          items={[{ id: "cars", label: "Cars", icon: "car" }, { id: "trucks", label: "Trucks", icon: "truck" }, { id: "machinery", label: "Machinery", icon: "machinery" }, { id: "drivers", label: "Drivers", icon: "driver" }]} />
        <div style={{ height: 16 }} />
        <Tabs label="Period" idBase="spec2" hasPanels={false} look="pill" value={tab === "cars" ? "cars" : "trucks"} onChange={setTab}
          items={[{ id: "cars", label: "Today" }, { id: "trucks", label: "This week" }]} />
      </Spec>

      <Spec title="Bottom tabs and rail" note="Merchant app: bottom tabs on a phone, the same items as a slim rail on desktop. Badges are real counts only.">
        <div className="pv-navdemo">
          <div className="pv-navdemo__phone">
            <BottomTabs value={nav} onChange={setNav} items={[
              { id: "today", label: "Today", icon: "home" }, { id: "bookings", label: "Bookings", icon: "calendar", badge: 2 },
              { id: "vehicles", label: "Vehicles", icon: "car" }, { id: "payouts", label: "Payouts", icon: "wallet" }, { id: "more", label: "More", icon: "more" }]} />
          </div>
          <div className="pv-navdemo__rail">
            <Rail value={nav} onChange={setNav} items={[
              { id: "today", label: "Today", icon: "home" }, { id: "bookings", label: "Bookings", icon: "calendar", badge: 2 },
              { id: "vehicles", label: "Vehicles", icon: "car" }, { id: "payouts", label: "Payouts", icon: "wallet" }]} />
          </div>
        </div>
      </Spec>

      <Spec title="Status" note="Glyph + word, five states. Boosted is skewed: paid, never trust.">
        <div className="pv-row-wrap">
          <StatusBadge tone="pending" label="Pending" />
          <StatusBadge tone="review" label="In review" />
          <StatusBadge tone="verified" label="Live" />
          <StatusBadge tone="rejected" label="Rejected" />
          <StatusBadge tone="boosted" label="Boosted" />
        </div>
      </Spec>

      <Spec title="Listing cards" note="One photo loads; the rest wait for a swipe or arrow. The boosted ribbon is the only angle in a results list.">
        <div className="pv-grid pv-grid--3">
          {listings.slice(0, 3).map((l) => (
            <ListingCard key={l.id} href="#/car" photos={l.photos} title={l.title} place={`${l.town}, ${l.county}`} facts={l.facts}
              priceCents={l.priceCents} priceUnit={l.unit} boosted={!!l.boosted} />
          ))}
        </div>
      </Spec>

      <Spec title="Sheet and side panel" note="Drag the sheet down to close. Esc, the scrim and the close button work too. Focus comes back here.">
        <div className="pv-row-wrap">
          <Button variant="secondary" onClick={() => setSheet(true)}>Open sheet</Button>
          <Button variant="secondary" onClick={() => setPanel(true)}>Open side panel</Button>
        </div>
      </Spec>

      <Spec title="Plate" note="Refs drawn as a number plate. No flag or crest: a styled ref, not a trust mark.">
        <div className="pv-plates">
          <Plate value="CB-261206-014" kind="Booking" size="lg" stamp stampKey={stamp} />
          <div className="pv-row-wrap">
            <Plate value="H-261201-003" kind="Listing" />
            <Plate value="S-261204-002" kind="Sale" />
            <Button variant="ghost" icon="refresh" onClick={() => setStamp((s) => s + 1)}>Replay stamp</Button>
          </div>
        </div>
      </Spec>

      <Spec title="Booking road" note="Real stops. The car drives to where the booking is. Goes vertical in a narrow box.">
        <BookingRoad label="Booking progress" stops={HIRE_STOPS} current={stop} notes={{ 0: "6 Dec", 1: "6 Dec", 2: "6 Dec" }} />
        <div className="pv-row-wrap" style={{ marginTop: 16 }}>
          <Button size="sm" variant="secondary" icon="chevron-left" onClick={() => setStop((s) => Math.max(0, s - 1))}>Back</Button>
          <Button size="sm" variant="secondary" trailingIcon="chevron-right" onClick={() => setStop((s) => Math.min(4, s + 1))}>Next stop</Button>
        </div>
        <div className="pv-narrowbox">
          <BookingRoad label="Booking progress, narrow" stops={HIRE_STOPS} current={stop} notes={{ 0: "6 Dec", 3: "12 Dec" }} />
        </div>
      </Spec>

      <Spec title="Price slip" note="Builds line by line; the total rolls. Screen readers hear the final total once.">
        <div className="pv-slipdemo">
          <PriceSlip lines={lines} footnote={<>Pay by M-Pesa once the owner says yes. <a href="#/components">Terms</a></>} />
          <div className="pv-stack">
            <div className="pv-row-wrap">
              <IconButton icon="chevron-left" label="One day less" tone="solid" onClick={() => setDays((d) => Math.max(1, d - 1))} />
              <span className="cr-money">{days} days</span>
              <IconButton icon="chevron-right" label="One day more" tone="solid" onClick={() => setDays((d) => d + 1)} />
            </div>
            <Chip icon="driver" selected={driver} onClick={() => setDriver((d) => !d)}>Add a driver</Chip>
          </div>
        </div>
      </Spec>

      <Spec title="Stepper" note="Carvana-style. Done steps can be revisited.">
        <Stepper label="Buying steps" steps={["Look it over", "Ask", "Book a viewing"]} current={step} onStep={setStep} />
        <div className="pv-row-wrap" style={{ marginTop: 12 }}>
          <Button size="sm" variant="secondary" onClick={() => setStep((s) => Math.min(2, s + 1))}>Next step</Button>
        </div>
      </Spec>

      <Spec title="Stepper with reached steps" note="Optional `reached`: later steps already visited can be jumped to (merchant onboarding). Off by default.">
        <Stepper
          label="Set-up steps"
          steps={["What you offer", "Your details", "Vehicles", "Documents", "Review"]}
          current={1}
          reached={3}
          onStep={() => {}}
        />
      </Spec>

      <Spec title="States" note="Every data screen: loading, empty, error, offline, slow.">
        <div className="pv-states">
          <div className="pv-card">
            <div className="pv-stack">
              <Skeleton h={120} r={12} />
              <Skeleton w="60%" />
              <Skeleton w="35%" />
            </div>
          </div>
          <div className="pv-card"><EmptyState title="Nothing listed in Kisumu yet" action={<Button variant="secondary">Search all counties</Button>}>Try another county or type.</EmptyState></div>
          <div className="pv-card"><ErrorState onRetry={() => undefined} /></div>
          <div className="pv-card"><OfflineState onRetry={() => undefined} /></div>
          <div className="pv-card"><ClearState title="All clear">Nothing is waiting on you.</ClearState></div>
          <div className="pv-card pv-card--flush"><SlowBar /></div>
        </div>
      </Spec>

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Choose a county" description="A bottom sheet on a phone, a dialog on desktop." container={host}
        footer={<Button block onClick={() => setSheet(false)}>Done</Button>}>
        <Field label="Search counties" icon="search" placeholder="Type a county" data-autofocus />
      </Sheet>
      <SidePanel open={panel} onClose={() => setPanel(false)} title="CB-261206-014" container={host}>
        <div className="pv-stack">
          <Plate value="CB-261206-014" kind="Booking" />
          <BookingRoad label="Booking progress" stops={HIRE_STOPS} current={2} />
        </div>
      </SidePanel>
    </div>
  );
}
