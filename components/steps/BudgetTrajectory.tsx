"use client";

import { useState } from "react";
import { useLake } from "@/context/LakeContext";
import { sweepBudget, type BudgetPoint, type BudgetSweep } from "@/lib/budgetTrajectory";
import { TARGET_LAKE_BOD_MG_L, TARGET_LAKE_TP_MG_L, collectPlannerInputs } from "@/lib/calculations";
import PanelHeader from "../PanelHeader";
import TrajectoryChart, { niceScale, type ChartSeries } from "../TrajectoryChart";
import { Alert, Button } from "../ui";

// Categorical slots 1 and 2 of the validated reference palette.
const COLOR_1 = "#257de0";
const COLOR_2 = "#f47230";

type Measure = "tp" | "bod" | "area";
const MEASURES: { key: Measure; label: string }[] = [
  { key: "tp", label: "Phosphorus" },
  { key: "bod", label: "BOD" },
  { key: "area", label: "Area built" },
];

const num = (v: number, digits = 2) => v.toLocaleString("en-IN", { maximumFractionDigits: digits });
const moneyUnit = (v: number) => (v >= 1e7 ? { size: 1e7, name: "crore" } : { size: 1e5, name: "lakh" });
/** e.g. "₹80 lakh" or "₹1.2 crore". */
const inrShort = (v: number) => {
  const { size, name } = moneyUnit(v);
  return `₹${num(v / size)} ${name}`;
};

/** Side panel: how a larger or smaller budget changes the results. Doesn't change the plan itself. */
export default function BudgetTrajectory({
  onClose,
  maximized = false,
  onToggleMaximize,
}: {
  onClose: () => void;
  maximized?: boolean;
  onToggleMaximize?: () => void;
}) {
  const { state } = useLake();
  const inputs = collectPlannerInputs(state);
  const sweep = sweepBudget(inputs);
  return (
    <div className="flex h-full flex-col">
      <PanelHeader
        title="Budget trajectory"
        subtitle="How a larger or smaller budget changes the result"
        onClose={onClose}
        maximized={maximized}
        onToggleMaximize={onToggleMaximize}
      />
      {/* Container queries: the chart and the slider sit side by side once the panel is wide. */}
      <div className="@container flex-1 overflow-y-auto px-5 py-4">
        {sweep ? (
          // A new planned budget starts the slider there again.
          <Body key={sweep.planned} sweep={sweep} />
        ) : (
          <Alert tone="info">
            {inputs.planMode !== "budget"
              ? "This needs a budget-based plan. Choose “Budget based” on the Parameters step."
              : "Enter a budget above 0 and complete the inputs on the Parameters step to see this."}
          </Alert>
        )}
      </div>
    </div>
  );
}

function Body({ sweep }: { sweep: BudgetSweep }) {
  const [measure, setMeasure] = useState<Measure>(sweep.hasTp ? "tp" : "bod");
  const [tested, setTested] = useState(sweep.planned);
  const { points, planned, max } = sweep;
  const unit = moneyUnit(max);
  const plan = sweep.at(planned);
  const test = sweep.at(tested);
  const changed = tested !== planned;
  const change = Math.round((tested / planned - 1) * 100);
  const bodAvailable = plan.bod !== null;

  const series: ChartSeries[] =
    measure === "area"
      ? [
          ...(sweep.noInflow ? [] : [{ key: "wetland", label: "Wetland", color: COLOR_1, values: points.map((p) => p.wetlandM2) }]),
          { key: "islands", label: "Floating islands", color: COLOR_2, values: points.map((p) => p.islandsM2) },
        ]
      : [
          {
            key: measure,
            label: measure === "tp" ? "Lake phosphorus" : "Lake BOD",
            color: COLOR_1,
            values: points.map((p) => (measure === "tp" ? p.tp : (p.bod ?? 0))),
          },
        ];
  const target = measure === "tp" ? TARGET_LAKE_TP_MG_L : TARGET_LAKE_BOD_MG_L;
  const yUnit = measure === "area" ? "m²" : "mg/L";
  const yLabel = measure === "area" ? "Area built (m²)" : `${series[0].label} (mg/L)`;
  /** The plotted value, for the marker labels. */
  const valueAt = (p: BudgetPoint) => (measure === "area" ? "" : `: ${num(measure === "tp" ? p.tp : (p.bod ?? 0))}`);
  const money = (v: number) => `₹${num(v)} ${unit.name}`;

  return (
    <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)] @3xl:items-start">
      <div className="min-w-0 space-y-3">
      <div role="tablist" aria-label="Result to plot" className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 text-sm font-medium">
        {MEASURES.map(({ key, label }) => {
          const disabled = (key === "bod" && !bodAvailable) || (key === "tp" && !sweep.hasTp);
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={measure === key}
              disabled={disabled}
              title={disabled ? (sweep.noInflow ? `Enter Lake ${key.toUpperCase()} on the Parameters step` : "Enter BOD inflow and outflow on the Parameters step") : undefined}
              onClick={() => setMeasure(key)}
              className={`rounded-lg px-2 py-1.5 transition-all disabled:cursor-not-allowed disabled:text-slate-400 ${
                measure === key ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-gradient-to-b from-white to-slate-50/60 p-3 shadow-sm">
        <TrajectoryChart
          title={`${yLabel} by total capital budget`}
          unit={yUnit}
          yLabel={yLabel}
          xLabel={`Total capital budget (₹ ${unit.name})`}
          years={points.map((p) => p.capital / unit.size)}
          xTicks={niceScale(max / unit.size).ticks.filter((t) => t <= max / unit.size)}
          formatX={money}
          markers={[
            // A planned budget past the end of the chart is marked at the edge.
            { value: Math.min(planned, max) / unit.size, label: `Your budget${planned > max ? ` (${inrShort(planned)} →)` : ""}${valueAt(plan)}` },
            ...(changed ? [{ value: tested / unit.size, label: `Trying${valueAt(test)}` }] : []),
          ]}
          showDelta={false}
          digits={measure === "area" ? 0 : 2}
          series={series}
          target={measure === "area" ? undefined : { value: target, label: `Target ${target} mg/L` }}
        />
      </div>

      </div>

      <div className="space-y-4 @3xl:row-span-2">
      <section className="rounded-2xl border border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="test-budget" className="text-xs font-medium text-slate-700">
            Try another total capital budget
          </label>
          <Button variant="ghost" className="px-2 py-1 text-xs" disabled={!changed} onClick={() => setTested(planned)}>
            Reset
          </Button>
        </div>
        <p className="text-xl font-semibold text-slate-900 tabular-nums">
          {inrShort(tested)}{" "}
          <span className="text-xs font-medium text-slate-500">
            {!changed ? "your budget" : change === 0 ? "about your budget" : `${change > 0 ? "+" : "−"}${Math.abs(change)}% from your budget`}
          </span>
        </p>
        <input
          id="test-budget"
          type="range"
          min={0}
          max={max}
          step={Math.min(max / 200, planned / 20)}
          value={tested}
          onChange={(e) => setTested(Number(e.target.value))}
          aria-valuetext={inrShort(tested)}
          className="mt-1 h-2 w-full cursor-pointer accent-blue-600"
        />
      </section>

      <Comparison sweep={sweep} plan={plan} test={test} testLabel={changed ? inrShort(tested) : null} />
      </div>

      <div className="min-w-0 space-y-4">
      <Message sweep={sweep} measure={measure} target={target} />

      {sweep.warnings.map((w) => (
        <Alert key={w} tone="warning">
          {w}
        </Alert>
      ))}

      <details className="rounded-2xl border border-slate-200 text-xs">
        <summary className="cursor-pointer px-3 py-2.5 font-medium text-slate-700">Table view</summary>
        <div className="overflow-x-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="border-y border-slate-100 text-right text-slate-500">
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Budget</th>
                {sweep.hasTp && <th scope="col" className="px-2 py-1.5 font-medium">TP, mg/L</th>}
                {bodAvailable && <th scope="col" className="px-2 py-1.5 font-medium">BOD, mg/L</th>}
                {!sweep.noInflow && <th scope="col" className="px-2 py-1.5 font-medium">Wetland, m²</th>}
                <th scope="col" className="px-3 py-1.5 font-medium">Islands, m²</th>
              </tr>
            </thead>
            <tbody>
              {points
                .filter((_, i) => i % 10 === 0)
                .map((p) => (
                  <tr key={p.capital} className="border-b border-slate-50 text-right last:border-0">
                    <th scope="row" className="px-3 py-1 text-left font-normal whitespace-nowrap text-slate-700">{money(p.capital / unit.size)}</th>
                    {sweep.hasTp && <td className="px-2 py-1">{num(p.tp)}</td>}
                    {bodAvailable && <td className="px-2 py-1">{num(p.bod ?? 0)}</td>}
                    {!sweep.noInflow && <td className="px-2 py-1">{num(p.wetlandM2, 0)}</td>}
                    <td className="px-3 py-1">{num(p.islandsM2, 0)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="text-[11px] leading-snug text-slate-500">
        Trying a budget here doesn&apos;t change your plan. The biodiversity share stays the same, and{" "}
        {sweep.noInflow
          ? "the rest goes to floating islands. Lake values are long-term levels with no inflow, where water leaves only by percolation;"
          : "the money goes to the wetland first, then to floating islands. Lake values are long-term levels at today’s inflow;"}{" "}
        O&amp;M cost is not included.
      </p>
      </div>
    </div>
  );
}

/** The results at the planned budget, next to those at the budget being tried (testLabel is null when none is). */
function Comparison({ sweep, plan, test, testLabel }: { sweep: BudgetSweep; plan: BudgetPoint; test: BudgetPoint; testLabel: string | null }) {
  const rows: { label: string; pick: (p: BudgetPoint) => string }[] = [
    ...(sweep.hasTp ? [{ label: "Lake phosphorus", pick: (p: BudgetPoint) => `${num(p.tp)} mg/L` }] : []),
    ...(plan.bod === null ? [] : [{ label: "Lake BOD", pick: (p: BudgetPoint) => `${num(p.bod ?? 0)} mg/L` }]),
    ...(sweep.noInflow ? [] : [{ label: "Wetland built", pick: (p: BudgetPoint) => `${num(p.wetlandM2, 0)} m²` }]),
    { label: "Islands built", pick: (p) => `${num(p.islandsM2, 0)} m²` },
    ...(sweep.hasTp ? [{ label: "Phosphorus removed", pick: (p: BudgetPoint) => `${num(p.tpRemovedKgPerYear, 0)} kg/year` }] : []),
  ];
  return (
    <table className="w-full text-xs tabular-nums">
      <thead>
        <tr className="border-b border-slate-200 text-right text-slate-500">
          <th scope="col" className="py-1.5 text-left font-medium">Result</th>
          <th scope="col" className="py-1.5 font-medium">Your budget</th>
          {testLabel !== null && <th scope="col" className="py-1.5 font-medium">{testLabel}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, pick }) => (
          <tr key={label} className="border-b border-slate-100 text-right last:border-0">
            <th scope="row" className="py-1.5 text-left font-normal text-slate-600">{label}</th>
            <td className="py-1.5 text-slate-700">{pick(plan)}</td>
            {testLabel !== null && <td className="py-1.5 font-semibold text-slate-900">{pick(test)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Message({ sweep, measure, target }: { sweep: BudgetSweep; measure: Measure; target: number }) {
  const { fullBudget } = sweep;
  const limit =
    fullBudget === null
      ? ""
      : fullBudget === 0
        ? (sweep.noInflow
            ? " No floating islands are needed for these inputs, so the budget changes nothing."
            : " The formulas give no wetland or islands for these inputs, so the budget changes nothing.")
        : sweep.planned >= fullBudget
          ? ` All the works cost ${inrShort(fullBudget)}, and your budget of ${inrShort(sweep.planned)} already pays for them. The result changes only below ${inrShort(fullBudget)}.`
          : ` Above ${inrShort(fullBudget)} all the works are paid for, so more money changes nothing.`;
  if (measure === "area") {
    const text =
      fullBudget === null ? "The whole budget goes to biodiversity, so no works are built." : limit.trim();
    return <Alert tone="info">{text}</Alert>;
  }
  const name = measure === "tp" ? "Phosphorus" : "BOD";
  const needed = measure === "tp" ? sweep.tpTargetBudget : sweep.bodTargetBudget;
  if (needed === null) {
    const last = sweep.points[sweep.points.length - 1];
    const best = measure === "tp" ? last.tp : (last.bod ?? 0);
    return <Alert tone="warning">{`No budget reaches the ${target} mg/L target with this design; the best is ${num(best)} mg/L.${limit}`}</Alert>;
  }
  return (
    <Alert tone="info">
      {needed === 0 ? `${name} already meets the ${target} mg/L target.` : `${name} reaches the ${target} mg/L target at about ${inrShort(needed)}.${limit}`}
    </Alert>
  );
}
