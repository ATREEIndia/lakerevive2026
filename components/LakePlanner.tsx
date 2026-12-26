"use client";

import dynamic from "next/dynamic";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { LakeProvider, useLake } from "@/context/LakeContext";
import Stepper from "./Stepper";
import LocateStep from "./steps/LocateStep";
import MarkFeaturesStep from "./steps/MarkFeaturesStep";
import ParametersStep from "./steps/ParametersStep";
import ResultsStep from "./steps/ResultsStep";
import BudgetTrajectory from "./steps/BudgetTrajectory";
import WaterQualityTrajectory from "./steps/WaterQualityTrajectory";
import { TrendIcon } from "./TrajectoryChart";
import { AnimatePresence, motion } from "framer-motion";

// ArcGIS touches `window` on import, so the map only ever renders in the browser.
const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center bg-slate-100 text-sm text-slate-500" role="status">
      Loading map…
    </div>
  ),
});

/** Height of the site's fixed navbar (Navbar uses h-20); keep scroll-mt-20 below in sync. */
const NAVBAR_HEIGHT_PX = 80;

export default function LakePlanner() {
  return (
    <LakeProvider>
      <div className="flex min-h-dvh flex-col bg-slate-50 lg:h-[calc(100dvh-5rem)] lg:min-h-0">
        <header className="flex flex-col gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between lg:px-6">
          {/* <div className="flex items-center gap-2.5">
            <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-teal-500 to-sky-600 text-white">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M12 3l-3 6h6l-3-6z" />
              </svg>
            </span>
             <div>
              <h1 className="text-base leading-tight font-semibold text-slate-900">Lake Treatment Planner</h1>
              <p className="text-xs text-slate-500">Floating treatment island sizing</p>
            </div> 
          </div>
          <Stepper /> */}
        </header>

        <Workspace>
          <aside className="border-slate-200 bg-white p-5 lg:w-[30%] lg:max-w-[480px] lg:min-w-[360px] lg:overflow-y-auto lg:border-r">
            <CurrentStep />
          </aside>
          <MapArea>
            <MapView />
            <TrajectoryToggle />
          </MapArea>
          <TrajectoryPanel />
        </Workspace>
      </div>
    </LakeProvider>
  );
}

/**
 * The side panel + map row. On desktop, scrolling over the side panel brings the
 * row up to sit just below the navbar. The map view itself is left untouched.
 */
function Workspace({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const aligning = useRef(false);

  const align = (e: React.SyntheticEvent) => {
    const el = row.current;
    if (!el || aligning.current) return;
    // Only the side panel triggers this, and only in the side-by-side desktop layout.
    if (!(e.target instanceof Node) || !el.querySelector("aside")?.contains(e.target)) return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    if (Math.abs(el.getBoundingClientRect().top - NAVBAR_HEIGHT_PX) < 2) return;

    aligning.current = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => (aligning.current = false), 800);
  };

  return (
    <div
      ref={row}
      onWheelCapture={align}
      onTouchMoveCapture={align}
      className="flex flex-1 scroll-mt-20 flex-col-reverse lg:min-h-0 lg:flex-row"
    >
      {children}
    </div>
  );
}

function CurrentStep() {
  const { state } = useLake();
  switch (state.step) {
    case 1:
      return <LocateStep />;
    case 2:
      return <MarkFeaturesStep />;
    case 3:
      return <ParametersStep />;
    case 4:
      return <ResultsStep />;
  }
}

const TRAJECTORIES = [
  { view: "water", label: "Water quality trajectory" },
  { view: "budget", label: "Budget trajectory" },
] as const;

/** Map buttons that expand the trajectory panel (Step 4 only). */
function TrajectoryToggle() {
  const { state, dispatch } = useLake();
  if (state.step !== 4 || state.trajectoryOpen) return null;
  return (
    <div className="absolute top-16 right-3 z-10 flex flex-col items-end gap-2">
      {TRAJECTORIES.filter(({ view }) => view === "water" || state.planMode !== "target").map(({ view, label }) => (
    <button
      key={view}
      type="button"
      onClick={() => dispatch({ type: "SET_TRAJECTORY_OPEN", open: true, view })}
      aria-expanded={false}
      aria-controls="trajectory-panel"
      className="flex items-center gap-2 rounded-full bg-white/95 px-3.5 py-2 text-sm font-medium text-slate-800 shadow-lg ring-1 ring-slate-900/5 backdrop-blur transition hover:bg-white hover:shadow-xl focus-visible:outline-2 focus-visible:outline-teal-600"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-teal-500 text-white">
        <TrendIcon className="h-3.5 w-3.5" />
      </span>
      {label}
    </button>
      ))}
    </div>
  );
}

/** The map column; hidden on desktop while the trajectory panel covers the whole map area. */
function MapArea({ children }: { children: ReactNode }) {
  const { state } = useLake();
  const covered = state.step === 4 && state.trajectoryOpen && state.trajectoryMaximized;
  return <main className={`relative h-[55vh] min-w-0 lg:h-auto lg:flex-1 ${covered ? "lg:hidden" : ""}`}>{children}</main>;
}

const PANEL_MIN_PX = 340;
/** Dragging within this distance of the full map width snaps to cover the whole map. */
const SNAP_PX = 48;

/**
 * Right-hand panel: beside the map on desktop, resizable from its left edge and
 * able to cover the whole map; a full-height drawer on small screens.
 */
function TrajectoryPanel() {
  const { state, dispatch } = useLake();
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ right: number; available: number } | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const open = state.step === 4 && state.trajectoryOpen;
  const maximized = state.trajectoryMaximized;
  const close = () => dispatch({ type: "SET_TRAJECTORY_OPEN", open: false });
  const setMaximized = (value: boolean) => dispatch({ type: "SET_TRAJECTORY_MAXIMIZED", maximized: value });

  /** Panel width plus whatever the map currently takes up. */
  const availableWidth = () => {
    const panel = ref.current;
    if (!panel) return 0;
    const map = panel.previousElementSibling as HTMLElement | null;
    return panel.getBoundingClientRect().width + (maximized || !map ? 0 : map.getBoundingClientRect().width);
  };

  const resizeTo = (w: number, available: number) => {
    const clamped = Math.round(Math.min(available, Math.max(PANEL_MIN_PX, w)));
    setWidth(clamped);
    return clamped;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const panel = ref.current;
    if (!panel || e.button !== 0) return;
    e.preventDefault();
    const available = availableWidth();
    drag.current = { right: panel.getBoundingClientRect().right, available };
    if (maximized) {
      setWidth(available);
      setMaximized(false);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) resizeTo(drag.current.right - e.clientX, drag.current.available);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    if (resizeTo(d.right - e.clientX, d.available) >= d.available - SNAP_PX) setMaximized(true);
  };
  const onHandleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 96 : 32;
    if (e.key === "Enter") return setMaximized(!maximized);
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const available = availableWidth();
    const current = ref.current?.getBoundingClientRect().width ?? PANEL_MIN_PX;
    if (maximized) setMaximized(false);
    const next = resizeTo(current + (e.key === "ArrowLeft" ? step : -step), available);
    if (next >= available) setMaximized(true);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.section
          ref={ref}
          id="trajectory-panel"
          aria-label={state.trajectoryView === "budget" ? "Budget trajectory" : "Water quality trajectory"}
          initial={{ opacity: 0, x: 48 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 48 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          onKeyDown={(e) => e.key === "Escape" && close()}
          style={width !== null && !maximized ? ({ "--panel-w": `${width}px` } as React.CSSProperties) : undefined}
          className={`fixed inset-y-0 right-0 z-50 w-full max-w-md border-slate-200 bg-white shadow-2xl lg:relative lg:z-auto lg:max-w-none lg:border-l lg:shadow-none ${
            maximized ? "lg:w-auto lg:flex-1" : "lg:w-[var(--panel-w,32%)] lg:min-w-[340px]"
          } ${dragging ? "select-none" : ""}`}
        >
          {/* Resize handle (desktop) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize trajectory panel"
            aria-valuemin={PANEL_MIN_PX}
            aria-valuenow={Math.round(width ?? 0) || undefined}
            tabIndex={0}
            title="Drag to resize · double-click to cover the map"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => setMaximized(!maximized)}
            onKeyDown={onHandleKey}
            className="group absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize touch-none outline-none lg:block"
          >
            <span
              className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors ${
                dragging ? "bg-teal-500" : "bg-transparent group-hover:bg-teal-400 group-focus-visible:bg-teal-500"
              }`}
            />
            <span
              className={`absolute top-1/2 left-1/2 flex h-10 w-3 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-0.5 rounded-full border bg-white shadow-sm transition-colors ${
                dragging ? "border-teal-500" : "border-slate-300 group-hover:border-teal-400"
              }`}
              aria-hidden
            >
              <span className="h-0.5 w-0.5 rounded-full bg-slate-400" />
              <span className="h-0.5 w-0.5 rounded-full bg-slate-400" />
              <span className="h-0.5 w-0.5 rounded-full bg-slate-400" />
            </span>
          </div>

          {state.trajectoryView === "budget" ? (
            <BudgetTrajectory onClose={close} maximized={maximized} onToggleMaximize={() => setMaximized(!maximized)} />
          ) : (
            <WaterQualityTrajectory onClose={close} maximized={maximized} onToggleMaximize={() => setMaximized(!maximized)} />
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}
