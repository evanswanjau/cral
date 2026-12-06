import { useState } from "react";
import { CodeInput } from "../../src/components/CodeInput.js";
import { BottomTabs, Rail, type BottomTabItem } from "../../src/v2/BottomTabs.js";
import { Button, IconButton } from "../../src/v2/Button.js";
import { Icon } from "../../src/v2/icons.js";
import { formatKes } from "../../src/v2/money.js";
import { Plate } from "../../src/v2/Plate.js";
import { Sheet } from "../../src/v2/Sheet.js";
import { ClearState, Skeleton } from "../../src/v2/States.js";
import { StatusBadge } from "../../src/v2/StatusBadge.js";
import { DataRegion } from "../bits.js";
import { SampleTag, useFrame } from "../frame.js";
import { logoUrl, merchantDay } from "../sample-data.js";

// Fleet owner shape (spec 5.2): Today, their top two offerings, Payouts, More.
const TABS: BottomTabItem[] = [
  { id: "today", label: "Today", icon: "home" },
  { id: "bookings", label: "Bookings", icon: "calendar", badge: 2 },
  { id: "vehicles", label: "Vehicles", icon: "car" },
  { id: "payouts", label: "Payouts", icon: "wallet" },
  { id: "more", label: "More", icon: "more" },
];

/**
 * Merchant "Today" (copy uses "-" only, no em or en dashes). Shilling
 * amounts only: never a commission %, never a hirer's deposit, and one
 * earnings figure per period - no gross beside net.
 */
export function MerchantToday(): JSX.Element {
  const { frame, host, state } = useFrame();
  const [tab, setTab] = useState("today");
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState("");
  const [handed, setHanded] = useState<"no" | "checking" | "yes" | "wrong">("no");
  const wide = frame === "desktop";
  const d = merchantDay;
  const empty = state === "empty";

  const check = (c: string) => {
    setHanded("checking");
    window.setTimeout(() => {
      // Sample: 0000 is the wrong code; any other 4 digits work.
      if (c === "0000") {
        setHanded("wrong");
        setCode("");
      } else setHanded(c.length === 4 ? "yes" : "no");
    }, 700);
  };

  const body = (
    <div className="pv-m__body">
      <header className="pv-m__head">
        <div>
          <p className="cr-overline">Sun 6 Dec</p>
          <h1 className="cr-title pv-m__h">Today</h1>
        </div>
        <IconButton icon="bell" label="Notifications" />
      </header>
      <SampleTag />

      <DataRegion
        skeleton={
          <div className="pv-stack">
            <Skeleton h={128} r={16} />
            <Skeleton h={200} r={16} />
            <Skeleton h={64} r={12} />
          </div>
        }
      >
        <section className="pv-earn" aria-label="Earnings">
          <p className="pv-earn__label">Earned today</p>
          <p className="cr-money pv-earn__sum">{formatKes(empty ? 0 : d.todayCents)}</p>
          <p className="pv-earn__week">
            This week <span className="cr-money">{formatKes(empty ? 0 : d.weekCents)}</span>
          </p>
        </section>

        {empty ? (
          <section className="pv-card">
            <ClearState title="Nothing booked today" action={<Button variant="secondary" icon="calendar">See upcoming bookings</Button>}>
              Your next pickups and returns show here.
            </ClearState>
          </section>
        ) : (
          <>
            <section className="pv-card pv-next" aria-labelledby="next-h">
              <div className="pv-next__top">
                <p id="next-h" className="cr-overline">Next pickup</p>
                <Plate value={d.nextPickup.ref} kind="Booking" />
              </div>
              <p className="pv-next__time cr-display">{d.nextPickup.time}</p>
              <p className="pv-next__what">{d.nextPickup.car} - {d.nextPickup.hirer}</p>
              <p className="cr-muted pv-next__place">
                <Icon name="pin" size={16} /> {d.nextPickup.place}
              </p>
              {handed === "yes" ? (
                <p className="pv-done">
                  <Icon name="check" size={20} /> Handed over - have a good trip
                </p>
              ) : (
                <Button size="lg" block icon="key" onClick={() => setCodeOpen(true)}>
                  Enter pickup code
                </Button>
              )}
            </section>

            <section className="pv-card" aria-labelledby="fix-h">
              <h2 id="fix-h" className="pv-card__h">Needs fixing</h2>
              <ul className="pv-rows">
                {d.needsFixing.map((f) => (
                  <li key={f.id} className="pv-row pv-row--fix">
                    <span className="pv-row__text">{f.title}</span>
                    <StatusBadge tone={f.tone} label={f.status} />
                    <Button size="sm" variant="secondary">{f.action}</Button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="pv-card" aria-labelledby="later-h">
              <h2 id="later-h" className="pv-card__h">Later</h2>
              <ul className="pv-rows">
                {d.later.map((x) => (
                  <li key={x.ref} className="pv-row">
                    <span className="cr-money pv-row__time">{x.time}</span>
                    <span className="pv-row__text">{x.what}</span>
                    <span className="cr-money cr-muted pv-row__ref">{x.ref}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </DataRegion>
    </div>
  );

  return (
    <div className={wide ? "pv-m pv-m--wide" : "pv-m"}>
      {wide && (
        <aside className="pv-m__rail">
          <img src={logoUrl} alt="CRAL" width={52} height={27} className="pv-m__logo" />
          <Rail items={TABS} value={tab} onChange={setTab} />
        </aside>
      )}
      {body}
      {!wide && (
        <div className="pv-m__tabs">
          <BottomTabs items={TABS} value={tab} onChange={setTab} />
        </div>
      )}

      <Sheet
        open={codeOpen}
        onClose={() => {
          setCodeOpen(false);
          if (handed !== "yes") setCode("");
        }}
        title="Enter pickup code"
        description="Ask the hirer for the 4-digit code."
        container={host}
        footer={
          handed === "yes" ? (
            <Button block onClick={() => setCodeOpen(false)}>Done</Button>
          ) : (
            <Button block loading={handed === "checking"} disabled={code.length < 4} onClick={() => check(code)}>
              Confirm handover
            </Button>
          )
        }
      >
        {handed === "yes" ? (
          <p className="pv-done">
            <Icon name="check" size={20} /> Handed over
          </p>
        ) : (
          <div className="pv-code">
            <CodeInput value={code} onChange={(v) => { setCode(v); if (handed === "wrong" && v) setHanded("no"); }} length={4} label="Pickup code" autoFocus invalid={handed === "wrong"} onComplete={check} />
            {handed === "wrong" && (
              <p className="cr-field__msg cr-field__msg--error pv-code__msg" role="alert">
                <Icon name="alert" size={14} /> That code doesn't match. Ask the hirer again.
              </p>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
