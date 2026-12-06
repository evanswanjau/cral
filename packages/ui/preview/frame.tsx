import { createContext, useContext, useState, type ReactNode } from "react";

export type FrameKind = "phone" | "narrow" | "desktop";
export type DataState = "loaded" | "loading" | "empty" | "error" | "offline" | "slow";

interface Ctx {
  frame: FrameKind;
  state: DataState;
  /** The frame element: sheets and panels portal here so they stay inside the device. */
  host: HTMLElement | null;
}

const FrameCtx = createContext<Ctx>({ frame: "phone", state: "loaded", host: null });

export const useFrame = () => useContext(FrameCtx);

export function Frame({ kind, state, children }: { kind: FrameKind; state: DataState; children: ReactNode }): JSX.Element {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <FrameCtx.Provider value={{ frame: kind, state, host }}>
      <div className={`pv-frame pv-frame--${kind}`}>
        <div ref={setHost} className="pv-frame__screen cr-app">
          <div className="pv-frame__scroll">{children}</div>
        </div>
      </div>
    </FrameCtx.Provider>
  );
}

/** Every mock-up says plainly that its data is invented. */
export function SampleTag(): JSX.Element {
  return <div className="pv-sample">Sample data - not real listings or people</div>;
}
