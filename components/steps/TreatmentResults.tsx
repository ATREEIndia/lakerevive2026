"use client";

import type { ReactNode } from "react";
import { useLake } from "@/context/LakeContext";
import {
  MIN_HRT_DAYS,
  TARGET_LAKE_BOD_MG_L,
  TARGET_LAKE_TP_MG_L,
  calculateTreatment,
  collectPlannerInputs,
  type DebugValues,
  type TreatmentResult,
} from "@/lib/calculations";
import { Alert, CardTitle, CollapsibleCard } from "../ui";

const num = (value: number, digits = 0) => value.toLocaleString(undefined, { maximumFractionDigits: digits });
const inr = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

/** Results of the treatment model (constructed wetland + floating islands). */
export default function TreatmentResults() {
  const { state } = useLake();
  const inputs = collectPlannerInputs(state);
  const outcome = calculateTreatment(inputs);

  if (!outcome.ok) {
    return (
      <div className="space-y-4">
        <DebugPanel values={outcome.debug} />
        <Alert tone="warning">Can&apos;t calculate yet. Missing: {outcome.missing.join(", ")}.</Alert>
      </div>
    );
  }
  const r = outcome.result;
  const v = r.values;
  const noInflow = inputs.qIn <= 0;

  return (
    <div className="space-y-4">
      <DebugPanel values={outcome.debug} />
      <Headline r={r} lakeToday={noInflow ? { tp: inputs.lakeTp, bod: inputs.lakeBod } : null} />

      {/* {r.warnings.length > 0 && (
        <div className="space-y-2">
          {r.warnings.map((w) => (
            <Alert key={w} tone="warning">
              {w}
            </Alert>
          ))}
        </div>
      )} */}

      {/* <Section title="Phosphorus (TP) balance">
        <Row label="Lake self-assimilation factor (KLTP)" value={`${num(v.KLTP, 4)} /day`} />
        <Row label="Incoming load now (LaTP)" value={`${num(v.LaTP)} g/day`} />
        <Row label={`Load that meets ${TARGET_LAKE_TP_MG_L} mg/L target (LnTP)`} value={`${num(v.LnTP)} g/day`} />
        <Row label="Load to remove (LcwTP)" value={`${num(Math.max(0, v.LcwTP))} g/day`} />
        <Row label="Load removed by available wetland (LcwraaTP)" value={`${num(v.LcwraaTP)} g/day`} />
        <Row label="Load left for islands (LremTP)" value={`${num(v.LremTP)} g/day`} />
      </Section> */}

      {/* <Section title="BOD balance">
        <Row label="Lake self-assimilation factor (KLBOD)" value={`${num(v.KLBOD, 4)} /day`} />
        <Row label="Incoming load now (LaBOD)" value={`${num(v.LaBOD)} g/day`} />
        <Row label={`Load that meets ${TARGET_LAKE_BOD_MG_L} mg/L target (LnBOD)`} value={`${num(v.LnBOD)} g/day`} />
        <Row label="Load to remove (LcwBOD)" value={`${num(Math.max(0, v.LcwBOD))} g/day`} />
        <Row label="Load removed by available wetland (LcwraaBOD)" value={`${num(v.LcwraaBOD)} g/day`} />
        <Row label="Load left for islands (LremBOD)" value={`${num(v.LremBOD)} g/day`} />
      </Section> */}

      {/* Without inflow only floating islands are considered. */}
      {!noInflow && (
      <Section title="Constructed wetland">
        <Row label="Area needed for TP (CWaTP)" value={`${num(v.CWaTP)} m²`} />
        <Row label="Area needed for BOD (CWaBOD)" value={`${num(v.CWaBOD)} m²`} />
        <Row label="Area used" value={`${num(r.cwArea)} m² · ${num(r.cwAreaPct, 1)}% of lake`} />
        <Row label="Required outlet TP / BOD" value={`${num(v.CcwoutTP, 2)} / ${num(v.CcwoutBOD, 2)} mg/L`} />
        <Row label="Outlet TP / BOD with available area" value={`${num(v.Ccwout1TP, 2)} / ${num(v.Ccwout1BOD, 2)} mg/L`} />
        <Row label="Cells" value={`${r.cellCount} × ${num(r.cellArea)} m²`} />
        <Row label="Hydraulic retention time" value={`${num(r.hrtDays, 1)} days`} />
        <Row label="Cell size check" value={<Check ok={r.cellsValid} />} />
        <Row label={`HRT check (≥ ${MIN_HRT_DAYS} days)`} value={<Check ok={r.hrtValid} />} />
        <Row label="Combined" value={<Check ok={r.cwValid} />} />
      </Section>
      )}

      <Section title="Floating islands">
        <Row label="Area needed for TP (FIaTP)" value={noInflow && inputs.lakeTp <= 0 ? "Lake TP not entered" : `${num(r.fiAreaTp)} m²`} />
        <Row label="Area needed for BOD (FIaBOD)" value={noInflow && inputs.lakeBod <= 0 ? "Lake BOD not entered" : `${num(r.fiAreaBod)} m²`} />
        <Row label="Islands needed (2 m × 2 m)" value={num(r.fiCount)} />
        <Row label="Island area" value={`${num(r.fiArea)} m² · ${num(r.fiAreaPct, 1)}% of lake`} />
        {!noInflow && <Row label="Wetland + islands" value={`${num(r.totalAreaPct, 1)}% of lake`} />}
      </Section>

      {/* <Section title={r.budget === null ? "Cost" : "Cost and budget"}>
        <Row label="Wetland capital cost" value={inr(r.cwCost)} />
        <Row label="Floating island capital cost" value={inr(r.fiCost)} />
        {r.budget !== null && (
          <>
            <Row label="Water interventions budget" value={inr(r.budget)} />
            <Row label="Biodiversity budget" value={inr(v.biodiversityBudget)} />
          </>
        )}
        <Row label="Funded capital cost" value={inr(r.fundedCapex)} />
        <Row label="Annual O&M" value={inr(r.annualOm)} />
        {r.budget !== null && (
          <>
            <Row label="Wetland area funded" value={`${num(r.budgetCwArea)} m²`} />
            <Row label="Island area funded" value={`${num(r.budgetFiArea)} m²`} />
            <Row label="Wetland outlet TP (funded)" value={`${num(r.budgetCwOutflowTp, 1)} mg/L`} />
          </>
        )}
        <Row label="Lake outflow TP after works" value={`${num(r.budgetLakeOutflowTp, 1)} mg/L`} />
        <Row label="TP removed" value={`${num(r.tpRemovedKgPerYear)} kg/year`} />
      </Section> */}
    </div>
  );
}

/** DEBUG: lists the intermediate values from calculateTreatment(). Remove before release. */
function DebugPanel({ values }: { values: DebugValues }) {
  const show = (v: number | string | null) => {
    if (v === null || v === "") return <span className="text-slate-400">null</span>;
    if (typeof v === "string") return v;
    // Flag NaN / Infinity so broken formulas stand out.
    if (!Number.isFinite(v)) return <span className="text-red-600">{String(v)}</span>;
    return v.toLocaleString(undefined, { maximumFractionDigits: 6 });
  };
  return (
    <details className="rounded-xl border border-dashed border-amber-400 bg-amber-50 text-xs">
      <summary className="cursor-pointer px-3 py-2 font-semibold text-amber-800">Debug values</summary>
      <dl className="divide-y divide-amber-100 px-3 pb-2 font-mono">
        {Object.entries(values).map(([name, v]) => (
          <div key={name} className="flex items-baseline justify-between gap-3 py-1">
            <dt className="min-w-0 break-words text-slate-700">{name}</dt>
            <dd className="shrink-0 text-right text-slate-900 tabular-nums">{show(v)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** lakeToday: the lake values entered, mg/L (0 when left empty); only given when there is no inflow. */
function Headline({ r, lakeToday }: { r: TreatmentResult; lakeToday: { tp: number; bod: number } | null }) {
  const noInflow = lakeToday !== null;
  const after = (today: number, value: number | null) => (today > 0 && value !== null ? `${num(value, 1)} mg/L` : "Not entered");
  const tone =
    r.nbsPossible === false || !r.values.nbsSufficient || !r.cwValid
      ? "from-amber-600 to-orange-700"
      : "from-teal-600 to-sky-700";
  const verdict = noInflow && r.fiCount === 0
    ? "No treatment needed"
    : r.nbsPossible === false || !r.values.nbsSufficient
      ? "NbS is not possible"
      : r.nbsPossible === null
        ? "Nature-based solution"
        : "NbS is possible";
  return (
    <CollapsibleCard
      defaultOpen
      className={`border-0 bg-gradient-to-br ${tone} text-white`}
      header={
        <>
          <span className="block text-sm text-white/80">Verdict</span>
          <span className="mt-1 block text-2xl font-semibold">{verdict}</span>
          {noInflow && (
            <span className="mt-1 block text-xs text-white/90">
              {r.fiCount === 0
                ? "The lake values entered already meet the targets."
                : "No inflow was entered, so only floating islands are considered."}
            </span>
          )}
          {!r.values.nbsSufficient && (
            <span className="mt-1 block text-xs text-white/90">
              The available land covers less than a quarter of the wetland area needed.
            </span>
          )}
          {!r.cwValid && (
            <span className="mt-1 block text-xs text-white/90">
              Check validation: the wetland design fails a check below.
            </span>
          )}
        </>
      }
    >
      <dl className="mx-4 grid grid-cols-2 gap-3 border-t border-white/20 pt-3 pb-4">
        {!noInflow && (
          <div>
            <dt className="text-xs text-white/80">Wetland</dt>
            <dd className="text-lg font-semibold tabular-nums">{num(r.cwArea)} m²</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-white/80">Floating islands</dt>
          <dd className="text-lg font-semibold tabular-nums">{num(r.fiCount)}</dd>
        </div>
        <div>
          <dt className="text-xs text-white/80">Area of lake used</dt>
          <dd className="text-lg font-semibold tabular-nums">{num(r.totalAreaPct, 1)}%</dd>
        </div>
        {lakeToday ? (
          <>
            <div>
              <dt className="text-xs text-white/80">Lake BOD after works</dt>
              <dd className="text-lg font-semibold tabular-nums">{after(lakeToday.bod, r.budgetLakeBod)}</dd>
            </div>
            <div>
              <dt className="text-xs text-white/80">Lake TP after works</dt>
              <dd className="text-lg font-semibold tabular-nums">{after(lakeToday.tp, r.budgetLakeOutflowTp)}</dd>
            </div>
          </>
        ) : (
          <div>
            <dt className="text-xs text-white/80">Lake TP after works</dt>
            <dd className="text-lg font-semibold tabular-nums">{num(r.budgetLakeOutflowTp, 1)} mg/L</dd>
          </div>
        )}
      </dl>
    </CollapsibleCard>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <CollapsibleCard header={<CardTitle>{title}</CardTitle>}>
      <dl className="divide-y divide-slate-50 px-4 pb-2">{children}</dl>
    </CollapsibleCard>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-slate-600">{label}</dt>
      <dd className="text-right font-medium text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
}

function Check({ ok }: { ok: boolean }) {
  return <span className={ok ? "text-teal-700" : "text-red-600"}>{ok ? "Valid" : "Invalid"}</span>;
}
