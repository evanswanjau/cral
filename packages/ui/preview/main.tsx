import { StrictMode, useEffect, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import "./fonts.css";
import "../src/v2/index.js";
import "./preview.css";
import { Frame, type DataState, type FrameKind } from "./frame.js";
import { Components } from "./pages/Components.js";
import { Home } from "./screens/Home.js";
import { HireSearch } from "./screens/HireSearch.js";
import { CarDetail } from "./screens/CarDetail.js";
import { PayAndConfirm } from "./screens/PayAndConfirm.js";
import { BuyCar } from "./screens/BuyCar.js";
import { MerchantToday } from "./screens/MerchantToday.js";
import { OpsInbox } from "./screens/OpsInbox.js";
import { photoCredits } from "./sample-data.js";

interface Route {
  path: string;
  title: string;
  who: "Customer" | "Merchant" | "Ops" | "System";
  look: string;
  Screen: ComponentType;
  defaultFrame: FrameKind;
  /** Which data states this screen draws (beyond "loaded"). */
  states?: DataState[];
}

const ROUTES: Route[] = [
  { path: "home", title: "Home, the front door (v3)", who: "Customer", defaultFrame: "phone", Screen: Home,
    look: "Change the words in the search sentence, scroll to watch the car drive the road, open a question. Try Desktop 1280 for the Hire menu." },
  { path: "search", title: "Hire search", who: "Customer", defaultFrame: "phone", Screen: HireSearch, states: ["loading", "empty", "error", "offline", "slow"],
    look: "County, town and type chips. One boosted card, the only angled thing. Cards load one photo until you swipe or press an arrow." },
  { path: "car", title: "Car detail and booking", who: "Customer", defaultFrame: "phone", Screen: CarDetail,
    look: "Change the dates or add a driver: the price slip builds line by line and the total rolls. Share on WhatsApp. (Request to book jumps to pay here, skipping the owner's yes.)" },
  { path: "pay", title: "M-Pesa and confirmation", who: "Customer", defaultFrame: "phone", Screen: PayAndConfirm,
    look: "Step through sent, still waiting, timed out, paid. On paid the amount gives way to the plate stamp and the road moves to Paid." },
  { path: "buy", title: "Buy a car", who: "Customer", defaultFrame: "phone", Screen: BuyCar,
    look: "Three steps that end at Book a viewing, never a checkout." },
  { path: "merchant", title: "Merchant Today", who: "Merchant", defaultFrame: "phone", Screen: MerchantToday, states: ["empty", "loading", "error", "offline"],
    look: "Today's earnings, the next pickup with Enter pickup code (0000 shows a wrong code), what needs fixing. Phone has bottom tabs; desktop a slim rail." },
  { path: "ops", title: "Ops Inbox", who: "Ops", defaultFrame: "desktop", Screen: OpsInbox, states: ["empty", "loading", "error", "offline"],
    look: "Grouped menu, switch the role to see scoping, press Ctrl-K (or Cmd-K), open a row in the side panel." },
  { path: "components", title: "All components", who: "System", defaultFrame: "desktop", Screen: Components,
    look: "Every v2 piece and its states. Use Replay on the plate and road." },
];

function useHash(): string {
  const [h, setH] = useState(() => location.hash.replace(/^#\/?/, ""));
  useEffect(() => {
    const on = () => setH(location.hash.replace(/^#\/?/, ""));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

function Index() {
  return (
    <main className="pv-index cr-app">
      <p className="cr-overline">CRAL redesign - PR R5 - for owner approval</p>
      <h1 className="cr-display pv-index__h">The new CRAL, on screen.</h1>
      <p className="pv-index__lead">
        Seven screens and the components they are built from. Everything is real code on the brand tokens; all data is sample data.
        Use the bar at the top to switch device, data state and reduced motion.
      </p>
      <ol className="pv-index__list">
        {ROUTES.map((r, i) => (
          <li key={r.path}>
            <a href={`#/${r.path}`} className="pv-index__item">
              <span className="pv-index__n cr-money">{String(i + 1).padStart(2, "0")}</span>
              <span>
                <span className="pv-index__who">{r.who}</span>
                <span className="pv-index__title">{r.title}</span>
                <span className="pv-index__look">{r.look}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p className="pv-credits">{photoCredits}</p>
    </main>
  );
}

function Shell() {
  const hash = useHash();
  const route = ROUTES.find((r) => r.path === hash);
  const [frame, setFrame] = useState<FrameKind | null>(null);
  const [state, setState] = useState<DataState>("loaded");
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    setFrame(null);
    setState("loaded");
    window.scrollTo(0, 0);
  }, [hash]);
  useEffect(() => {
    document.documentElement.classList.toggle("cr-reduce", reduce);
  }, [reduce]);
  useEffect(() => {
    document.title = route ? `${route.title} - CRAL preview` : "CRAL design preview";
  }, [route]);

  const kind = frame ?? route?.defaultFrame ?? "phone";
  const states: DataState[] = ["loaded", ...(route?.states ?? [])];

  return (
    <>
      <header className="pv-bar">
        <a href="#/" className="pv-bar__home">CRAL preview</a>
        <nav className="pv-bar__routes" aria-label="Screens">
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} aria-current={r.path === hash ? "page" : undefined}>
              {r.title.replace(" and morphing search", "").replace(" and booking", "").replace(" and confirmation", "")}
            </a>
          ))}
        </nav>
        {route && (
          <div className="pv-bar__tools">
            <label>
              Device
              <select value={kind} onChange={(e) => setFrame(e.target.value as FrameKind)}>
                <option value="phone">Phone 390</option>
                <option value="narrow">Phone 360</option>
                <option value="desktop">Desktop 1280</option>
              </select>
            </label>
            {states.length > 1 && (
              <label>
                Data
                <select value={state} onChange={(e) => setState(e.target.value as DataState)}>
                  {states.map((s) => (
                    <option key={s} value={s}>
                      {s[0]!.toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="pv-bar__check">
              <input type="checkbox" checked={reduce} onChange={(e) => setReduce(e.target.checked)} />
              Reduce motion
            </label>
          </div>
        )}
      </header>
      {route ? (
        <div className="pv-stage">
          <p className="pv-stage__look">
            <strong>{route.who}:</strong> {route.look}
          </p>
          <Frame key={`${route.path}-${kind}`} kind={kind} state={state}>
            <route.Screen />
          </Frame>
          <p className="pv-credits">{photoCredits}</p>
        </div>
      ) : (
        <Index />
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
