"use client";

import { useState } from "react";
import { useLake } from "@/context/LakeContext";
import {
  NO_INTERVENTION_BOD_GROWTH,
  NO_INTERVENTION_TP_GROWTH,
  PERCOLATION_MM_PER_DAY,
  TARGET_LAKE_BOD_MG_L,
  TARGET_LAKE_TP_MG_L,
  calculateTreatment,
  collectPlannerInputs,
} from "@/lib/calculations";
import {
  TRAJECTORY_YEARS,
  projectTrajectory,
  tableFormula,
  yearTargetMet,
  type TrajectoryKey,
  type TrajectoryOverrides,
  type TrajectoryTableRow,
} from "@/lib/trajectory2";
import PanelHeader from "../PanelHeader";
import TrajectoryTable from "../TrajectoryTable";
import TrajectoryChart, { type ChartSeries } from "../TrajectoryChart";
import { Alert, Button } from "../ui";

/** mg/L. Met when it matches the target at the two decimals shown, as in the budget trajectory. */
const TARGET_TOLERANCE = 0.004;

// Categorical slots 1 to 3 of the validated reference palette.
const COLOR_WORKS = "#257de0";
const COLOR_NO_ACTION = "#f47230";
const COLOR_TARGET_LED = "#00b894";

const FIELDS: { key: TrajectoryKey; label: string; unit: string; step: string }[] = [
  { key: "qIn", label: "Inflow (Qin)", unit: "m³/day", step: "any" },
  { key: "tpIn", label: "Inflow TP", unit: "mg/L", step: "any" },
  { key: "bodIn", label: "Inflow BOD", unit: "mg/L", step: "any" },
  { key: "cwAreaM2", label: "Wetland area", unit: "m²", step: "any" },
  { key: "islandCount", label: "Floating islands", unit: "count", step: "1" },
  { key: "loadGrowthPct", label: "Load growth", unit: "%/yr", step: "any" },
  { key: "establishYears", label: "Establishment", unit: "years", step: "any" },
];

/** With inflow, only these are part of the formulas (trajectoryCalculations). */
const INFLOW_FIELDS = FIELDS.filter(({ key }) => key === "qIn" || key === "tpIn" || key === "bodIn");
/** Without inflow there is no inflow or wetland to change. */
const NO_INFLOW_FIELDS = FIELDS.filter(({ key }) => key === "islandCount" || key === "establishYears");

type Pollutant = "tp" | "bod";

const asText = (v: number) => String(Number(v.toFixed(3)));
const isValid = (key: TrajectoryKey, v: number) =>
  Number.isFinite(v) && (INFLOW_FIELDS.some((f) => f.key === key) ? v > 0 : v >= 0);

/** One line of the chart, mg/L; null values can't be drawn. */
interface Line {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  values: (number | null)[];
}

/** Side panel: 10-year TP and BOD projections with and without the works; recalculates live. */
export default function WaterQualityTrajectory({
  onClose,
  maximized = false,
  onToggleMaximize,
}: {
  onClose: () => void;
  maximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const { state, dispatch } = useLake();
  const [pollutant, setPollutant] = useState<Pollutant>("tp");
  const raw = state.trajectoryOverrides ?? {};

  const inputs = collectPlannerInputs(state);
  const outcome = calculateTreatment(inputs);

  const noInflow = inputs.qIn <= 0;
  const fields = noInflow ? NO_INFLOW_FIELDS : INFLOW_FIELDS;
  const overrides: TrajectoryOverrides = {};
  const invalid = new Set<TrajectoryKey>();
  for (const { key } of fields) {
    const text = raw[key]?.trim();
    if (!text) continue;
    const v = Number(text);
    if (isValid(key, v)) overrides[key] = v;
    else invalid.add(key);
  }

  // Cheap (120 monthly steps), so it reruns on every render: input and override changes show at once.
  const trajectory = outcome.ok ? projectTrajectory(inputs, outcome.result, overrides) : null;

  return (
    <div className="flex h-full flex-col">
      <PanelHeader
        title="Water quality trajectory"
        subtitle={`${TRAJECTORY_YEARS}-year projection, with and without the works`}
        onClose={onClose}
        maximized={maximized}
        onToggleMaximize={onToggleMaximize}
      />

      {/* Container queries: chart and inputs sit side by side once the panel is wide. */}
      <div className="@container flex-1 overflow-y-auto px-5 py-4">
        {!trajectory ? (
          <Alert tone="info">
            Fill in the treatment inputs on the Parameters step to see the projection.
            {!outcome.ok && outcome.missing.length > 0 && ` Missing: ${outcome.missing.join(", ")}.`}
          </Alert>
        ) : (
          <Body
            trajectory={trajectory}
            tableRows={tableFormula(inputs, overrides)}
            noInflow={noInflow}
            fields={fields}
            pollutant={pollutant}
            setPollutant={setPollutant}
            raw={raw}
            invalid={invalid}
            onOverride={(key, value) => dispatch({ type: "SET_TRAJECTORY_OVERRIDE", key, value })}
            onReset={() => dispatch({ type: "RESET_TRAJECTORY_OVERRIDES" })}
          />
        )}
      </div>
    </div>
  );
}

function Body({
  trajectory,
  tableRows,
  noInflow,
  fields,
  pollutant,
  setPollutant,
  raw,
  invalid,
  onOverride,
  onReset,
}: {
  trajectory: ReturnType<typeof projectTrajectory>;
  tableRows: TrajectoryTableRow[];
  noInflow: boolean;
  fields: typeof FIELDS;
  pollutant: Pollutant;
  setPollutant: (p: Pollutant) => void;
  raw: Partial<Record<TrajectoryKey, string>>;
  invalid: Set<TrajectoryKey>;
  onOverride: (key: TrajectoryKey, value: string | null) => void;
  onReset: () => void;
}) {
  const { points, defaults, tpAvailable, bodAvailable } = trajectory;
  const showBod = bodAvailable && (pollutant === "bod" || !tpAvailable);
  // With inflow the chart draws the yearly table; without, the monthly model for the selected plan.
  const years = noInflow ? points.map((p) => p.year) : tableRows.map((r) => r.year);
  const allLines: Line[] = noInflow
    ? [
        { key: "none", label: "No action", color: COLOR_NO_ACTION, dashed: true, values: points.map((p) => (showBod ? p.bodNoAction : p.tpNoAction)) },
        { key: "works", label: "With works", color: COLOR_WORKS, values: points.map((p) => (showBod ? p.bodWithWorks : p.tpWithWorks)) },
      ]
    : [
        { key: "none", label: "No intervention", color: COLOR_NO_ACTION, dashed: true, values: tableRows.map((r) => (showBod ? r.bodNoIntervention : r.tpNoIntervention)) },
        { key: "budget", label: "Budget-limited", color: COLOR_WORKS, values: tableRows.map((r) => (showBod ? r.bodBudgetLimited : r.tpBudgetLimited)) },
        { key: "target", label: "Target-led", color: COLOR_TARGET_LED, values: tableRows.map((r) => (showBod ? r.bodTargetLed : r.tpTargetLed)) },
      ];
  // A line that couldn't be worked out is left out.
  const series = allLines.filter((l): l is ChartSeries => l.values.every((v) => v !== null));
  const target = showBod ? TARGET_LAKE_BOD_MG_L : TARGET_LAKE_TP_MG_L;
  const now = series[0]?.values[0] ?? 0;
  const endOf = (s: ChartSeries) => s.values[s.values.length - 1];
  const metYearOf = (s: ChartSeries) =>
    yearTargetMet(years.map((year, i) => ({ year, value: s.values[i] })), (p) => p.value, target + TARGET_TOLERANCE);
  const name = showBod ? "BOD" : "TP";
  const fmt = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const changeNote = (v: number) => {
    const change = now > 0 ? Math.round(((v - now) / now) * 100) : 0;
    return change !== 0 ? `${change > 0 ? "+" : ""}${change}%` : undefined;
  };
  const overridden = fields.filter(({ key }) => raw[key] !== undefined);

  return (
    <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)] @4xl:items-start">
      <div className="min-w-0 space-y-4">
      <div role="tablist" aria-label="Pollutant" className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-medium">
        {(["tp", "bod"] as const).map((p) => {
          const disabled = p === "bod" ? !bodAvailable : !tpAvailable;
          const active = (p === "bod") === showBod;
          return (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              title={disabled ? (noInflow ? `Enter Lake ${p.toUpperCase()} on the Parameters step` : "Enter BOD inflow and outflow on the Parameters step") : undefined}
              onClick={() => setPollutant(p)}
              className={`rounded-lg px-3 py-1.5 transition-all disabled:cursor-not-allowed disabled:text-slate-400 ${
                active ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {p === "tp" ? "Total phosphorus" : "BOD"}
            </button>
          );
        })}
      </div>

      <dl className={`grid gap-2 ${series.length > 2 ? "grid-cols-2 @2xl:grid-cols-4" : "grid-cols-3"}`}>
        <Stat label="Now" value={fmt(now)} />
        {series.map((s) => (
          <Stat key={s.key} label={`Year ${TRAJECTORY_YEARS} · ${s.label.toLowerCase()}`} value={fmt(endOf(s))} accent={s.color} note={changeNote(endOf(s))} />
        ))}
      </dl>

      {series.filter((s) => s.key !== "none").map((s) => {
        const metYear = metYearOf(s);
        const subject = noInflow ? name : `${s.label}: ${name}`;
        return (
      <p
        key={s.key}
        className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
          metYear === null ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"
        }`}
      >
        <span aria-hidden>{metYear === null ? "⚠" : "✓"}</span>
        {metYear === null
          ? `${subject} stays above the ${target} mg/L target for all ${TRAJECTORY_YEARS} years.`
          : metYear === 0
            ? `${subject} is already within the ${target} mg/L target.`
            : `${subject} reaches the ${target} mg/L target in about ${metYear} year${metYear === 1 ? "" : "s"}.`}
      </p>
        );
      })}

      <div className="rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/60 p-3 shadow-sm">
        <TrajectoryChart
          title={`${showBod ? "BOD" : "Total phosphorus"} over ${TRAJECTORY_YEARS} years, mg/L`}
          unit="mg/L"
          yLabel={`${showBod ? "BOD" : "Total phosphorus"} (mg/L)`}
          years={years}
          series={series}
          target={{ value: target, label: `Target ${target} mg/L` }}
        />
      </div>

      {trajectory.warnings.map((w) => (
        <Alert key={w} tone="warning">
          {w}
        </Alert>
      ))}

      <TrajectoryTable rows={tableRows} />

      {/* With inflow the chart draws the yearly table above, so this would repeat it. */}
      {noInflow && (
      <details className="group rounded-2xl border border-slate-200 text-xs">
        <summary className="cursor-pointer px-3 py-2.5 font-medium text-slate-700">Chart values</summary>
        <table className="w-full tabular-nums">
          <thead>
            <tr className="border-y border-slate-100 text-slate-500">
              <th scope="col" className="px-3 py-1.5 text-left font-medium">Year</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">No action</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">With works</th>
            </tr>
          </thead>
          <tbody>
            {points
              .filter((_, i) => i % 12 === 0)
              .map((p) => (
                <tr key={p.year} className="border-b border-slate-50 last:border-0">
                  <th scope="row" className="px-3 py-1 text-left font-normal text-slate-700">
                    {p.year === 0 ? "Now" : p.year}
                  </th>
                  <td className="px-3 py-1 text-right">{fmt((showBod ? p.bodNoAction : p.tpNoAction) ?? 0)}</td>
                  <td className="px-3 py-1 text-right">{fmt((showBod ? p.bodWithWorks : p.tpWithWorks) ?? 0)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
      )}
      </div>

      <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            What-if inputs
            {overridden.length > 0 && (
              <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-medium text-teal-800">
                {overridden.length} changed
              </span>
            )}
          </h3>
          <Button variant="ghost" className="px-2 py-1 text-xs" disabled={overridden.length === 0} onClick={onReset}>
            Reset all
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          {fields.map(({ key, label, unit, step }) => {
            const id = `traj-${key}`;
            const changed = raw[key] !== undefined;
            return (
              <div key={key} className="flex flex-col gap-1">
                <label htmlFor={id} className="flex items-center justify-between text-xs text-slate-600">
                  <span>
                    {label} <span className="text-slate-400">({unit})</span>
                  </span>
                  {changed && (
                    <button
                      type="button"
                      onClick={() => onOverride(key, null)}
                      className="text-[11px] text-teal-700 hover:underline"
                      aria-label={`Reset ${label} to the current value ${asText(defaults[key])}`}
                      title={`Current value: ${asText(defaults[key])}`}
                    >
                      ↺
                    </button>
                  )}
                </label>
                <input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  step={step}
                  value={raw[key] ?? asText(defaults[key])}
                  aria-invalid={invalid.has(key) || undefined}
                  onChange={(e) => onOverride(key, e.target.value)}
                  onBlur={(e) => {
                    // An empty field, or one set back to the current value, follows the planner again.
                    const text = e.target.value.trim();
                    if (text === "" || Number(text) === Number(asText(defaults[key]))) onOverride(key, null);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-sm tabular-nums transition-colors outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 ${
                    invalid.has(key) ? "border-red-400 bg-red-50" : changed ? "border-teal-400 bg-teal-50/60" : "border-slate-200 bg-white"
                  }`}
                />
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Fields start at the current planner values; edit one to test a change.</p>
      </section>


      <p className="text-[11px] leading-snug text-slate-500">
        {noInflow ? (
          <>
            Completely mixed lake model with no inflow, stepped monthly. Water leaves only by percolation (
            {PERCOLATION_MM_PER_DAY} mm/day), and the lake is assumed to stay at today&apos;s level without works. Islands
            start at the funded number and reach full performance after the establishment period.
          </>
        ) : (
          <>
            Year 0 is the inflow concentration (Cin). With no intervention it grows every year by{" "}
            {Math.round(NO_INTERVENTION_TP_GROWTH * 100)}% for TP and {Math.round(NO_INTERVENTION_BOD_GROWTH * 100)}% for
            BOD. Budget-limited and target-led start from the inflow concentration after treatment and move to the target
            by year {TRAJECTORY_YEARS}, at the lake&apos;s self-assimilation rate.
          </>
        )}
      </p>
      </div>
    </div>
  );
}

function Stat({ label, value, accent, note }: { label: string; value: string; accent?: string; note?: string }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white px-2.5 py-2">
      {accent && <span className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} aria-hidden />}
      <dt className="text-[11px] leading-tight text-slate-500">{label}</dt>
      <dd className="mt-0.5 flex items-baseline gap-1">
        <span className="text-lg font-semibold text-slate-900 tabular-nums">{value}</span>
        {note && <span className="text-[11px] font-medium text-slate-500 tabular-nums">{note}</span>}
      </dd>
    </div>
  );
}
