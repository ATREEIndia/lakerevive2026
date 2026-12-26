/** Title bar of a side panel, with enlarge (desktop) and close buttons. */
export default function PanelHeader({
  title,
  subtitle,
  onClose,
  maximized = false,
  onToggleMaximize,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  maximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const buttonClass =
    "rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-teal-600";
  const icon = { viewBox: "0 0 24 24", className: "h-5 w-5", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleMaximize}
          aria-pressed={maximized}
          aria-label={maximized ? "Restore panel beside the map" : "Expand panel to cover the map"}
          title={maximized ? "Restore" : "Expand over map"}
          className={`hidden lg:block ${buttonClass}`}
        >
          <svg {...icon} aria-hidden>
            <path d={maximized ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"} />
          </svg>
        </button>
        <button type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className={buttonClass}>
          <svg {...icon} aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </header>
  );
}
