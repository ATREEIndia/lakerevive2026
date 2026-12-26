"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: number[];
}

interface Props {
  /** Accessible name, e.g. "Total phosphorus, mg/L". */
  title: string;
  unit: string;
  /** X values (years unless formatX/xTicks say otherwise), same length as each series. */
  years: number[];
  series: ChartSeries[];
  target?: { value: number; label: string };
  digits?: number;
  /** Axis titles; the y title defaults to the unit. */
  xLabel?: string;
  yLabel?: string;
  height?: number;
  /** X axis tick values; defaults to every second year. */
  xTicks?: number[];
  /** Tooltip heading for an x value; defaults to the year and month. */
  formatX?: (x: number) => string;
  /** Labelled vertical lines (at most two). */
  markers?: { value: number; label: string }[];
  /** With two series, show the second minus the first in the tooltip. */
  showDelta?: boolean;
}

const MARGIN = { top: 16, right: 52, bottom: 44, left: 54 };

/**
 * Line chart with gradient areas, crosshair tooltip, end-value tags and
 * keyboard stepping. Paths animate between values when inputs change.
 */
export default function TrajectoryChart({ title, unit, years, series, target, digits = 2, height: fixedHeight, xLabel = "Years from start of works", yLabel, xTicks, formatX = yearLabel, markers = [], showDelta = true }: Props) {
  const uid = useId().replace(/:/g, "");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(380);
  const [hover, setHover] = useState<number | null>(null);
  // Grows with the panel: taller when the panel is widened or covers the map.
  const height = fixedHeight ?? Math.round(Math.min(480, Math.max(270, width * 0.42)));

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fmt = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: digits });
  // Leave room for the longest end-value tag.
  const tagWidth = Math.max(...series.map((s) => fmt(s.values[s.values.length - 1]).length)) * 6 + 12;
  const M = { ...MARGIN, right: Math.max(MARGIN.right, tagWidth + 12) };
  const innerW = width - M.left - M.right;
  const innerH = height - M.top - M.bottom;
  const xMax = years[years.length - 1] || 1;
  const all = series.flatMap((s) => s.values).concat(target ? [target.value] : []);
  const { max: yMax, ticks } = niceScale(Math.max(...all, 0));
  const x = (yr: number) => M.left + (yr / xMax) * innerW;
  const y = (v: number) => M.top + innerH - (v / yMax) * innerH;
  const baseline = M.top + innerH;

  const linePath = (values: number[]) =>
    values.map((v, i) => `${i === 0 ? "M" : "L"}${x(years[i]).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const areaPath = (values: number[]) =>
    `${linePath(values)}L${x(xMax).toFixed(1)},${baseline}L${x(0).toFixed(1)},${baseline}Z`;

  const indexAt = (clientX: number, rect: DOMRect) => {
    const yr = Math.min(xMax, Math.max(0, ((clientX - rect.left - M.left) / innerW) * xMax));
    let best = 0;
    for (let i = 1; i < years.length; i++) if (Math.abs(years[i] - yr) < Math.abs(years[best] - yr)) best = i;
    return best;
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => setHover(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()));

  // Arrow keys step a year at a time.
  const perYear = Math.max(1, Math.round((years.length - 1) / xMax));
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    const last = years.length - 1;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const cur = hover ?? (e.key === "ArrowRight" ? -perYear : last + perYear);
      setHover(Math.min(last, Math.max(0, cur + (e.key === "ArrowRight" ? perYear : -perYear))));
    } else if (e.key === "Home") setHover(0);
    else if (e.key === "End") setHover(last);
    else if (e.key === "Escape") setHover(null);
  };

  // End-value tags: keep them at least 20 px apart vertically.
  const ends = series
    .map((s) => ({ s, value: s.values[s.values.length - 1], py: y(s.values[s.values.length - 1]) }))
    .sort((a, b) => a.py - b.py);
  for (let i = 1; i < ends.length; i++) if (ends[i].py - ends[i - 1].py < 20) ends[i].py = ends[i - 1].py + 20;

  const hx = hover !== null ? x(years[hover]) : 0;
  const tipOnRight = hx < M.left + innerW / 2;
  const transition = { transition: "d 450ms cubic-bezier(0.22, 1, 0.36, 1)" };

  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Legend">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <svg width="18" height="8" aria-hidden>
              <line x1="1" x2="17" y1="4" y2="4" stroke={s.color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={s.dashed ? "4 3" : undefined} />
            </svg>
            {s.label}
          </li>
        ))}
        {target && (
          <li className="flex items-center gap-1.5">
            <svg width="18" height="8" aria-hidden>
              <line x1="1" x2="17" y1="4" y2="4" stroke="#10b981" strokeWidth="1.5" strokeDasharray="2 3" />
            </svg>
            {target.label}
          </li>
        )}
      </ul>

      <div ref={wrapRef} className="relative w-full select-none">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}. Use left and right arrow keys to read the values.`}
          tabIndex={0}
          className="block touch-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-teal-500/60"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerMove}
          onPointerLeave={() => setHover(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setHover(null)}
        >
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`${uid}-fill-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={s.dashed ? 0.1 : 0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
            <linearGradient id={`${uid}-cross`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#94a3b8" stopOpacity={0} />
              <stop offset="35%" stopColor="#94a3b8" stopOpacity={0.9} />
              <stop offset="100%" stopColor="#94a3b8" stopOpacity={0.9} />
            </linearGradient>
            <filter id={`${uid}-glow`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>

          {/* Axis titles */}
          <text
            transform={`translate(12 ${M.top + innerH / 2}) rotate(-90)`}
            textAnchor="middle"
            className="fill-slate-500 text-[11px] font-medium"
          >
            {yLabel ?? unit}
          </text>
          <text x={M.left + innerW / 2} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[11px] font-medium">
            {xLabel}
          </text>

          {/* Grid */}
          {ticks.map((t) => (
            <g key={t}>
              {t > 0 && (
                <line x1={M.left} x2={M.left + innerW} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray="3 4" />
              )}
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-slate-400 text-[10px] tabular-nums">
                {fmt(t)}
              </text>
            </g>
          ))}
          <line x1={M.left} x2={M.left + innerW} y1={baseline} y2={baseline} stroke="#cbd5e1" />
          {(xTicks ?? Array.from({ length: Math.floor(xMax / 2) + 1 }, (_, i) => i * 2)).map((yr) => (
              <text key={yr} x={x(yr)} y={baseline + 16} textAnchor="middle" className="fill-slate-400 text-[10px] tabular-nums">
                {xTicks ? yr.toLocaleString() : yr === 0 ? "Now" : yr}
              </text>
            ))}

          {/* Areas under the lines, then the lines */}
          {series.map((s) => (
            <path key={`a-${s.key}`} d={areaPath(s.values)} fill={`url(#${uid}-fill-${s.key})`} style={transition} />
          ))}

          {target && target.value <= yMax && (
            <line
              x1={M.left}
              x2={M.left + innerW}
              y1={y(target.value)}
              y2={y(target.value)}
              stroke="#10b981"
              strokeWidth={1.5}
              strokeDasharray="2 4"
              strokeLinecap="round"
            />
          )}

          {series.map((s) => (
            <path
              key={`l-${s.key}`}
              d={linePath(s.values)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.dashed ? 2 : 2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={s.dashed ? "6 5" : undefined}
              style={transition}
            />
          ))}

          {markers.map((m, i) => {
            const mx = x(m.value);
            const nearEnd = mx + m.label.length * 6.5 > M.left + innerW;
            return (
              <g key={m.label}>
                <line x1={mx} x2={mx} y1={M.top} y2={baseline} stroke="#475569" strokeWidth={1.5} strokeDasharray={i === 0 ? undefined : "4 3"} />
                {/* Second label sits lower so close markers don't overlap. */}
                <text
                  x={mx + (nearEnd ? -5 : 5)}
                  y={M.top + 9 + i * 14}
                  textAnchor={nearEnd ? "end" : "start"}
                  className="fill-slate-700 text-[11px] font-medium"
                  stroke="#fff"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {m.label}
                </text>
              </g>
            );
          })}

          {/* End-value tags */}
          {ends.map(({ s, value, py }) => {
            const label = fmt(value);
            const w = label.length * 6 + 12;
            return (
              <g key={`e-${s.key}`}>
                <circle cx={x(xMax)} cy={y(value)} r={3.5} fill="#fff" stroke={s.color} strokeWidth={2} />
                <rect x={x(xMax) + 8} y={py - 9} width={w} height={18} rx={9} fill={s.color} />
                <text x={x(xMax) + 8 + w / 2} y={py} dy="0.34em" textAnchor="middle" className="fill-white text-[10px] font-semibold tabular-nums">
                  {label}
                </text>
              </g>
            );
          })}

          {hover !== null && (
            <g pointerEvents="none">
              <line x1={hx} x2={hx} y1={M.top} y2={baseline} stroke={`url(#${uid}-cross)`} strokeWidth={1.5} />
              {series.map((s) => (
                <g key={`h-${s.key}`}>
                  <circle cx={hx} cy={y(s.values[hover])} r={8} fill={s.color} opacity={0.35} filter={`url(#${uid}-glow)`} />
                  <circle cx={hx} cy={y(s.values[hover])} r={5} fill={s.color} stroke="#fff" strokeWidth={2} />
                </g>
              ))}
            </g>
          )}
        </svg>

        {hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-40 rounded-xl border border-white/60 bg-white/85 px-3 py-2.5 text-xs shadow-lg ring-1 ring-slate-900/5 backdrop-blur-md"
            style={tipOnRight ? { left: hx + 14 } : { right: width - hx + 14 }}
            role="status"
          >
            <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{formatX(years[hover])}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center justify-between gap-4 py-0.5 text-slate-600">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {fmt(s.values[hover])} <span className="font-normal text-slate-400">{unit}</span>
                </span>
              </p>
            ))}
            {showDelta && series.length === 2 && (
              <Delta a={series[0].values[hover]} b={series[1].values[hover]} fmt={fmt} unit={unit} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Difference of the second series from the first (e.g. "with works" vs "no action"). */
function Delta({ a, b, fmt, unit }: { a: number; b: number; fmt: (v: number) => string; unit: string }) {
  const d = b - a;
  if (Math.abs(d) < 1e-9) return null;
  const pct = a > 0 ? Math.round((Math.abs(d) / a) * 100) : null;
  return (
    <p className="mt-1.5 border-t border-slate-200/70 pt-1.5 text-slate-500">
      <span className={d < 0 ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>
        {d < 0 ? "▼" : "▲"} {fmt(Math.abs(d))} {unit}
        {pct !== null && ` (${pct}%)`}
      </span>{" "}
      vs no action
    </p>
  );
}

function yearLabel(yr: number): string {
  if (yr === 0) return "Now";
  const whole = Math.floor(yr + 1e-9);
  const month = Math.round((yr - whole) * 12);
  return month === 0 ? `Year ${whole}` : `Year ${whole} · month ${month}`;
}

/** Rounded axis maximum and 4–6 evenly spaced ticks from 0. */
export function niceScale(dataMax: number): { max: number; ticks: number[] } {
  if (!(dataMax > 0)) return { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
  const raw = (dataMax * 1.08) / 5;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const stepUnit = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) ?? 10;
  const step = stepUnit * mag;
  const max = Math.ceil((dataMax * 1.08) / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step / 2; t += step) ticks.push(Number(t.toPrecision(10)));
  return { max, ticks };
}

/** Small trend-line icon for buttons that open the trajectory. */
export function TrendIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 3v18h18" />
      <path d="M7 14l4-4 3 3 6-6" />
    </svg>
  );
}
