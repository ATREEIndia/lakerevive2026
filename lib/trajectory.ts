// Water quality trajectory: 10-year TP and BOD projections. Pure functions only.
//
// The lake is a completely mixed tank, as in the treatment model:
//   V·dC/dt = L(t) − (k·V + Qout)·C
// where k is calibrated so today's inflow load gives today's in-lake
// concentration. Over each month the load is held constant and the exact
// solution is applied:
//   C(t+Δt) = Css + (C(t) − Css)·exp(−Δt·(k·V + Qout)/V),   Css = L / (k·V + Qout)
//
// Two scenarios are run side by side:
// - No action: the inflow load grows each year at the load growth rate.
// - With works: the same growing load passes the wetland (k-C* model) and the
//   floating islands, whose performance ramps up linearly over the
//   establishment period.
//
// With no inflow (Qin = 0) water leaves only by percolation. The lake is taken to stay at
// today's level without works, so the same equation runs with the percolation rate as the
// flow and today's lake concentration as its load. Only floating islands are considered.

import {
  FI_AREA_M2,
  FI_BOD_RATE_G_PER_M2_DAY,
  FI_TP_RATE_G_PER_M2_DAY,
  bodBg,
  percolationM3PerDay,
  tpBg,
  type PlannerInputs,
  type TreatmentResult,
} from "./calculations";

export const TRAJECTORY_YEARS = 10;
const STEPS_PER_YEAR = 12;
const DAYS_PER_STEP = 365.25 / STEPS_PER_YEAR;

/** TP and BOD removed by one floating island (2 m × 2 m), g/day. */
const FI_TP_REMOVAL_G_PER_DAY = FI_TP_RATE_G_PER_M2_DAY * FI_AREA_M2;
export const FI_BOD_REMOVAL_G_PER_DAY = FI_BOD_RATE_G_PER_M2_DAY * FI_AREA_M2;

export const DEFAULT_LOAD_GROWTH_PCT = 2;
export const DEFAULT_ESTABLISH_YEARS = 2;

/** What-if values; undefined means "use the planner value". */
export interface TrajectoryOverrides {
  qIn?: number;
  tpIn?: number;
  bodIn?: number;
  cwAreaM2?: number;
  islandCount?: number;
  loadGrowthPct?: number;
  establishYears?: number;
}

export type TrajectoryKey = keyof TrajectoryOverrides;

/** The values the projection actually used. */
export type TrajectoryValues = Required<TrajectoryOverrides>;

export interface TrajectoryPoint {
  /** Years since the works start, 0–10 (fractional for monthly steps). */
  year: number;
  tpNoAction: number;
  tpWithWorks: number;
  /** Null when BOD can't be projected. */
  bodNoAction: number | null;
  bodWithWorks: number | null;
}

export interface TrajectoryResult {
  /** Planner-derived values the overrides fall back to. */
  defaults: TrajectoryValues;
  values: TrajectoryValues;
  /** Monthly points from year 0 to year 10. */
  points: TrajectoryPoint[];
  /** False when there is no inflow and no lake TP was entered. */
  tpAvailable: boolean;
  bodAvailable: boolean;
  /** Lake response time (V / (k·V + Qout)), days. */
  tpResponseDays: number;
  warnings: string[];
}

/** Planner-derived defaults: the funded wetland area and funded island count. */
export function trajectoryDefaults(inputs: PlannerInputs, r: TreatmentResult): TrajectoryValues {
  return {
    qIn: inputs.qIn,
    tpIn: inputs.tpIn,
    bodIn: inputs.bodIn,
    cwAreaM2: Math.round(r.budgetCwArea),
    islandCount: Math.floor(r.budgetFiArea / FI_AREA_M2 + 1e-9),
    // Without inflow there is no inflow load to grow.
    loadGrowthPct: inputs.qIn > 0 ? DEFAULT_LOAD_GROWTH_PCT : 0,
    establishYears: DEFAULT_ESTABLISH_YEARS,
  };
}

/** k-C* wetland outlet concentration; inflow at or below C* passes through. */
function wetlandOutflow(cin: number, background: number, decay: number, areaM2: number, qIn: number): number {
  if (cin <= background || areaM2 <= 0 || decay <= 0 || qIn <= 0) return cin;
  return background + (cin - background) * Math.exp((-decay * areaM2) / qIn);
}

export function projectTrajectory(
  inputs: PlannerInputs,
  r: TreatmentResult,
  overrides: TrajectoryOverrides,
): TrajectoryResult {
  const defaults = trajectoryDefaults(inputs, r);
  const values: TrajectoryValues = { ...defaults };
  for (const key of Object.keys(overrides) as TrajectoryKey[]) {
    const v = overrides[key];
    if (v !== undefined && Number.isFinite(v)) values[key] = v;
  }
  const noInflow = inputs.qIn <= 0;
  const percolation = percolationM3PerDay(inputs.areaM2);
  const qIn = noInflow ? percolation : Math.max(0, values.qIn);
  const tpIn = noInflow ? inputs.lakeTp : values.tpIn;
  const bodIn = noInflow ? inputs.lakeBod : values.bodIn;
  const cwArea = noInflow ? 0 : Math.max(0, values.cwAreaM2);
  const islands = Math.max(0, Math.floor(values.islandCount));
  const growth = values.loadGrowthPct / 100;
  const establish = Math.max(0, values.establishYears);

  const warnings: string[] = [];
  const V = inputs.volumeM3;
  const { qOut } = inputs;
  const { KLTP, KLBOD, kCwTp, kCwBod } = r.values;

  // TP: k is the treatment model's calibrated self-assimilation factor.
  const tpLoss = noInflow ? percolation : KLTP * V + qOut; // m³/day
  if (tpLoss <= 0) warnings.push("The lake loses no phosphorus with these inputs (k·V + Qout ≤ 0), so TP can't be projected.");

  // BOD: the same, from the observed BOD pair.
  const bodGiven = noInflow ? inputs.lakeBod > 0 : inputs.bodIn > 0 && inputs.bodOut > 0;
  const bodLoss = noInflow ? percolation : KLBOD * V + qOut;
  const bodAvailable = bodGiven && bodLoss > 0;
  if (bodGiven && !bodAvailable) warnings.push("BOD can't be projected: the BOD inflow and outflow values imply no decay in the lake.");

  const step = (c: number, load: number, loss: number) => {
    const css = load / loss;
    return css + (c - css) * Math.exp((-DAYS_PER_STEP * loss) / V);
  };

  let tpA = inputs.tpOut;
  let tpB = inputs.tpOut;
  let bodA = inputs.bodOut;
  let bodB = inputs.bodOut;
  const points: TrajectoryPoint[] = [];
  const total = TRAJECTORY_YEARS * STEPS_PER_YEAR;

  for (let i = 0; i <= total; i++) {
    const year = i / STEPS_PER_YEAR;
    points.push({
      year,
      tpNoAction: tpA,
      tpWithWorks: tpB,
      bodNoAction: bodAvailable ? bodA : null,
      bodWithWorks: bodAvailable ? bodB : null,
    });
    if (i === total) break;

    // Load for the coming month, evaluated at its midpoint.
    const mid = year + 0.5 / STEPS_PER_YEAR;
    const grow = Math.pow(1 + growth, mid);
    const ramp = establish === 0 ? 1 : Math.min(1, mid / establish);
    const effArea = cwArea * ramp;
    const effIslands = islands * ramp;

    if (tpLoss > 0) {
      const cin = tpIn * grow;
      const out = wetlandOutflow(cin, tpBg, kCwTp, effArea, qIn);
      tpA = step(tpA, cin * qIn, tpLoss);
      tpB = step(tpB, Math.max(0, out * qIn - effIslands * FI_TP_REMOVAL_G_PER_DAY), tpLoss);
    }
    if (bodAvailable) {
      const cin = bodIn * grow;
      const out = wetlandOutflow(cin, bodBg, kCwBod, effArea, qIn);
      bodA = step(bodA, cin * qIn, bodLoss);
      bodB = step(bodB, Math.max(0, out * qIn - effIslands * FI_BOD_REMOVAL_G_PER_DAY), bodLoss);
    }
  }

  return {
    defaults,
    values,
    points,
    tpAvailable: !noInflow || inputs.lakeTp > 0,
    bodAvailable,
    tpResponseDays: tpLoss > 0 ? V / tpLoss : Infinity,
    warnings,
  };
}

/** First year (to one decimal) the series is at or below the target, or null if never within 10 years. */
export function yearTargetMet(points: TrajectoryPoint[], pick: (p: TrajectoryPoint) => number | null, target: number) {
  const hit = points.find((p) => {
    const v = pick(p);
    return v !== null && v <= target;
  });
  return hit ? Math.round(hit.year * 10) / 10 : null;
}
