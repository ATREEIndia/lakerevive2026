import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-teal-600 text-white shadow-sm hover:bg-teal-700 disabled:bg-slate-300 disabled:text-slate-500",
  secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:text-slate-400",
  ghost: "text-slate-600 hover:bg-slate-100 disabled:text-slate-400",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50 disabled:text-slate-400",
};

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function StepHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {children && <p className="mt-1 text-sm text-slate-500">{children}</p>}
    </div>
  );
}

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</div>;
}

export function Alert({ tone = "warning", children }: { tone?: "warning" | "error" | "info"; children: ReactNode }) {
  const tones = {
    warning: "border-amber-200 bg-amber-50 text-amber-800",
    error: "border-red-200 bg-red-50 text-red-700",
    info: "border-sky-200 bg-sky-50 text-sky-800",
  };
  return (
    <div role={tone === "info" ? "status" : "alert"} className={`rounded-lg border px-3 py-2 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function StepFooter({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">{children}</div>;
}

export function formatArea(areaM2: number): { hectares: string; squareMetres: string } {
  return {
    hectares: `${(areaM2 / 10_000).toLocaleString(undefined, { maximumFractionDigits: 2 })} ha`,
    squareMetres: `${Math.round(areaM2).toLocaleString()} m²`,
  };
}

/** A card that opens and closes by clicking its header. Starts closed unless defaultOpen is set. */
export function CollapsibleCard({
  header,
  defaultOpen = false,
  className = "",
  children,
}: {
  /** Always visible. Use inline elements only (it sits inside a <summary>). */
  header: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      <details open={defaultOpen} className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 focus-visible:outline-2 focus-visible:outline-teal-600 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">{header}</span>
          <span aria-hidden className="shrink-0 text-xs opacity-60 transition-transform group-open:rotate-180">
            ▼
          </span>
        </summary>
        {children}
      </details>
    </div>
  );
}

/** Small uppercase title for a CollapsibleCard header. */
export function CardTitle({ children }: { children: ReactNode }) {
  return <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">{children}</span>;
}

/** A numbered accordion section; locked sections can't be opened until earlier steps are done. */
export function CollapsibleSection({
  step,
  title,
  open,
  done,
  locked,
  lockedHint,
  onToggle,
  children,
}: {
  step: number;
  title: string;
  open: boolean;
  done: boolean;
  locked: boolean;
  lockedHint?: string;
  onToggle: () => void;
  children: ReactNode;
}) {
  const panelId = `section-${title.replace(/\W+/g, "-").toLowerCase()}-panel`;
  return (
    <div
      className={`rounded-2xl border-1 transition ${
        locked ? "border-gray-200 bg-slate-50 opacity-60" : open ? "border-blue-400" : "border-gray-400"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        disabled={locked}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 p-2 text-left disabled:cursor-not-allowed"
      >
        <span
          aria-hidden
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
            done ? "bg-green-600 text-white" : open ? "bg-blue-600 text-white" : "bg-gray-200 text-gray-600"
          }`}
        >
          {done ? "✓" : step}
        </span>
        <span className="flex-1">
          <span className="block text-sm font-bold text-gray-700">{title}</span>
          {locked && lockedHint && <span className="block text-xs text-slate-500">{lockedHint}</span>}
        </span>
        {!locked && (
          <span aria-hidden className={`text-xs text-gray-500 transition-transform ${open ? "rotate-180" : ""}`}>
            ▼
          </span>
        )}
      </button>
      {open && !locked && (
        <div id={panelId} className="flex flex-col gap-2 px-2 pb-2">
          {children}
        </div>
      )}
    </div>
  );
}
