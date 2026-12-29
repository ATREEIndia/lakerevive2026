// Water quality trajectory: 10-year TP and BOD projections. Pure functions only.
//
// With inflow, the graph and the yearly table use trajectoryCalculations() in calculations.ts, through
// trajectoryFormula below. Those formulas start from Cin, so a lake with no inflow still uses the monthly
// model described here, which is also kept as currentFormula.
//
// The lake is a completely mixed tank:
//   V·dC/dt = L(t) − (k·V + Qout)·C
// The load is held constant over each month, so the exact solution applies:
//   Css = load / loss,   C(t+Δt) = Css + (C(t) − Css)·exp(−Δt·loss / V),   loss = k·V + Qout
// k is calibrated in calculations.ts so that today's load gives today's lake concentration.
//
// Two scenarios:
// - No action: the inflow concentration grows every year by loadGrowthPct.
// - With works: the same growing load passes the constructed wetland (k-C*) and the floating
//   islands, which ramp up linearly to full effect over establishYears.
//
// No inflow (planner Qin <= 0): water leaves only by percolation. The lake is taken to stay at today's
// level without works, so percolation is the flow and today's lake concentration is its load.
// Only floating islands act.

import {
  FI_AREA_M2,
  FI_BOD_RATE_G_PER_M2_DAY,
  FI_TP_RATE_G_PER_M2_DAY,
  bodBg,
  calculateTrajectory,
  calculateTreatment,
  percolationM3PerDay,
  tpBg,
  type PlannerInputs,
  type TreatmentResult,
} from "./calculations";

export const TRAJECTORY_YEARS = 10;
const STEPS_PER_YEAR = 12;
const DAYS_PER_STEP = 365.25 / STEPS_PER_YEAR;

/** Removed by one floating island (2 m × 2 m), g/day. */
export const FI_TP_REMOVAL_G_PER_DAY = FI_TP_RATE_G_PER_M2_DAY * FI_AREA_M2;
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

export type TrajectoryValues = Required<TrajectoryOverrides>;

export interface TrajectoryPoint {
  /** Years since the works start, 0–10 (fractional for monthly steps). */
  year: number;
  /** Only meaningful when tpAvailable; otherwise held at today's value (0 when none was entered). */
  tpNoAction: number;
  tpWithWorks: number;
  /** Null when BOD can't be projected. */
  bodNoAction: number | null;
  bodWithWorks: number | null;
}

export interface TrajectoryResult {
  /** Planner values the overrides fall back to. */
  defaults: TrajectoryValues;
  /** The values the projection used, after overrides and limits. */
  values: TrajectoryValues;
  /** Monthly points from year 0 to year 10 (121). */
  points: TrajectoryPoint[];
  /** False when no lake TP is known or the lake has no TP loss. Check before using the TP series. */
  tpAvailable: boolean;
  bodAvailable: boolean;
  /** Lake response time for TP (V / loss), days. Null when TP can't be projected. */
  tpResponseDays: number | null;
  warnings: string[];
}

/** Finite and not below zero; anything else becomes 0. */
const nonNegative = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

/** Whole islands, rounded up as fiCount is in calculateTreatment(). */
const wholeIslands = (count: number) => Math.max(0, Math.ceil(nonNegative(count) - 1e-9)); // max turns -0 into 0

/** Planner defaults: the wetland area and islands that are funded (the full design when there is no budget limit). */
export function trajectoryDefaults(inputs: PlannerInputs, r: TreatmentResult): TrajectoryValues {
  const hasInflow = inputs.qIn > 0;
  return {
    qIn: hasInflow ? nonNegative(inputs.qIn) : 0,
    tpIn: hasInflow ? nonNegative(inputs.tpIn) : 0,
    bodIn: hasInflow ? nonNegative(inputs.bodIn) : 0,
    cwAreaM2: hasInflow ? Math.round(nonNegative(r.budgetCwArea)) : 0,
    islandCount: wholeIslands(r.budgetFiArea / FI_AREA_M2),
    // Without inflow there is no inflow load to grow.
    loadGrowthPct: hasInflow ? DEFAULT_LOAD_GROWTH_PCT : 0,
    establishYears: DEFAULT_ESTABLISH_YEARS,
  };
}

/** Defaults with the valid overrides applied. Without inflow, the inflow and wetland overrides are ignored. */
function resolveValues(defaults: TrajectoryValues, overrides: TrajectoryOverrides, noInflow: boolean): TrajectoryValues {
  const pick = (key: TrajectoryKey) => {
    const v = overrides[key];
    return v !== undefined && Number.isFinite(v) ? v : defaults[key];
  };
  return {
    qIn: noInflow ? 0 : nonNegative(pick("qIn")),
    tpIn: noInflow ? 0 : nonNegative(pick("tpIn")),
    bodIn: noInflow ? 0 : nonNegative(pick("bodIn")),
    cwAreaM2: noInflow ? 0 : nonNegative(pick("cwAreaM2")),
    islandCount: wholeIslands(pick("islandCount")),
    // Below -100 % the load would turn negative.
    loadGrowthPct: Math.max(-100, pick("loadGrowthPct")),
    establishYears: nonNegative(pick("establishYears")),
  };
}

/** k-C* wetland outlet concentration; inflow at or below the background level passes through unchanged. */
function wetlandOutflow(cIn: number, background: number, decay: number, areaM2: number, flow: number): number {
  if (cIn <= background || areaM2 <= 0 || decay <= 0 || flow <= 0) return cIn;
  return background + (cIn - background) * Math.exp((-decay * areaM2) / flow);
}

/** One month of the mixed tank under a constant load. Needs loss > 0 and volume > 0. */
function stepMonth(c: number, load: number, loss: number, volumeM3: number): number {
  const css = load / loss;
  return css + (c - css) * Math.exp((-DAYS_PER_STEP * loss) / volumeM3);
}

interface PollutantModel {
  /** Lake concentration today, mg/L. */
  start: number;
  /** Concentration in the flow today, mg/L. */
  cIn: number;
  /** k·V + Qout, or percolation without inflow, m³/day. */
  loss: number;
  background: number;
  wetlandDecay: number;
  islandRemovalGPerDay: number;
}

/** Monthly concentrations for both scenarios, from year 0 to year 10. */
function projectPollutant(m: PollutantModel, flow: number, volumeM3: number, values: TrajectoryValues) {
  const growth = 1 + values.loadGrowthPct / 100;
  const noAction = [m.start];
  const withWorks = [m.start];
  for (let i = 0; i < TRAJECTORY_YEARS * STEPS_PER_YEAR; i++) {
    // Load and ramp for the month, taken at its midpoint.
    const mid = (i + 0.5) / STEPS_PER_YEAR;
    const ramp = values.establishYears > 0 ? Math.min(1, mid / values.establishYears) : 1;
    const cIn = m.cIn * Math.pow(growth, mid);
    const cOut = wetlandOutflow(cIn, m.background, m.wetlandDecay, values.cwAreaM2 * ramp, flow);
    const treatedLoad = Math.max(0, cOut * flow - values.islandCount * ramp * m.islandRemovalGPerDay);
    noAction.push(stepMonth(noAction[i], cIn * flow, m.loss, volumeM3));
    withWorks.push(stepMonth(withWorks[i], treatedLoad, m.loss, volumeM3));
  }
  return { noAction, withWorks };
}

export function projectTrajectory(
  inputs: PlannerInputs,
  r: TreatmentResult,
  overrides: TrajectoryOverrides = {},
): TrajectoryResult {
  const noInflow = !(inputs.qIn > 0);
  const defaults = trajectoryDefaults(inputs, r);
  const values = resolveValues(defaults, overrides, noInflow);

  const volumeM3 = nonNegative(inputs.volumeM3);
  const percolation = nonNegative(percolationM3PerDay(inputs.areaM2));
  const flow = noInflow ? percolation : values.qIn;
  const { KLTP, KLBOD, kCwTp, kCwBod } = r.values;

  const lakeTp = nonNegative(noInflow ? inputs.lakeTp : inputs.tpOut);
  const lakeBod = nonNegative(noInflow ? inputs.lakeBod : inputs.bodOut);
  // From the planner inputs, not the overrides: what-if loads don't change how the lake behaves.
  const tpLoss = noInflow ? percolation : KLTP * volumeM3 + inputs.qOut;
  const bodLoss = noInflow ? percolation : KLBOD * volumeM3 + inputs.qOut;

  const tpGiven = lakeTp > 0;
  const bodGiven = lakeBod > 0 && (noInflow || inputs.bodIn > 0);
  const canProject = (loss: number) => volumeM3 > 0 && Number.isFinite(loss) && loss > 0;
  const tpAvailable = tpGiven && canProject(tpLoss);
  const bodAvailable = bodGiven && canProject(bodLoss);

  const warnings: string[] = [];
  if (volumeM3 <= 0) {
    warnings.push("TP and BOD can't be projected: the lake volume is missing or zero.");
  } else {
    const noLoss = noInflow
      ? "the lake area is missing or zero, so no water is lost to percolation."
      : "with these inputs the lake has no loss (k·V + Qout is zero or negative). Check the inflow and outflow values.";
    // Loss first: it is the more basic problem, and applies whether or not a lake value was entered.
    if (!canProject(tpLoss)) warnings.push(`TP can't be projected: ${noLoss}`);
    else if (!tpGiven) warnings.push(`TP can't be projected: enter the ${noInflow ? "Lake TP" : "in-lake TP (Cout)"}.`);
    if (!bodGiven) warnings.push(`BOD can't be projected: enter the ${noInflow ? "Lake BOD" : "BOD inflow and outflow values"}.`);
    else if (!bodAvailable) warnings.push(`BOD can't be projected: ${noLoss}`);
  }

  const tp = tpAvailable
    ? projectPollutant(
        {
          start: lakeTp,
          cIn: noInflow ? lakeTp : values.tpIn,
          loss: tpLoss,
          background: tpBg,
          wetlandDecay: kCwTp,
          islandRemovalGPerDay: FI_TP_REMOVAL_G_PER_DAY,
        },
        flow, volumeM3, values,
      )
    : null;
  const bod = bodAvailable
    ? projectPollutant(
        {
          start: lakeBod,
          cIn: noInflow ? lakeBod : values.bodIn,
          loss: bodLoss,
          background: bodBg,
          wetlandDecay: kCwBod,
          islandRemovalGPerDay: FI_BOD_REMOVAL_G_PER_DAY,
        },
        flow, volumeM3, values,
      )
    : null;

  const points = Array.from({ length: TRAJECTORY_YEARS * STEPS_PER_YEAR + 1 }, (_, i): TrajectoryPoint => ({
    year: i / STEPS_PER_YEAR,
    tpNoAction: tp ? tp.noAction[i] : lakeTp,
    tpWithWorks: tp ? tp.withWorks[i] : lakeTp,
    bodNoAction: bod ? bod.noAction[i] : null,
    bodWithWorks: bod ? bod.withWorks[i] : null,
  }));

  return {
    defaults,
    values,
    points,
    tpAvailable,
    bodAvailable,
    tpResponseDays: tpAvailable ? volumeM3 / tpLoss : null,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Yearly table: years 0 to 10, no intervention / budget-limited / target-led
// ---------------------------------------------------------------------------

/** One year of the table, mg/L. Null when the value can't be worked out. */
export interface TrajectoryTableRow {
  year: number;
  tpNoIntervention: number | null;
  tpBudgetLimited: number | null;
  tpTargetLed: number | null;
  bodNoIntervention: number | null;
  bodBudgetLimited: number | null;
  bodTargetLed: number | null;
}

/** Table columns, in order. */
export const TRAJECTORY_TABLE_COLUMNS: { key: Exclude<keyof TrajectoryTableRow, "year">; label: string }[] = [
  { key: "tpNoIntervention", label: "No intervention TP, mg/L" },
  { key: "tpBudgetLimited", label: "Budget-limited TP, mg/L" },
  { key: "tpTargetLed", label: "Target-led TP, mg/L" },
  { key: "bodNoIntervention", label: "No intervention BOD, mg/L" },
  { key: "bodBudgetLimited", label: "Budget-limited BOD, mg/L" },
  { key: "bodTargetLed", label: "Target-led BOD, mg/L" },
];

/** Works out the rows for years 0 to 10. */
export type TrajectoryTableFormula = (inputs: PlannerInputs, overrides: TrajectoryOverrides) => TrajectoryTableRow[];

/**
 * The current formula: the monthly mixed-tank model above, read once a year. Both plans are run whichever one is
 * selected. Each uses its own wetland area and islands, so those two what-if values are left out.
 */
export const currentFormula: TrajectoryTableFormula = (inputs, overrides) => {
  const shared: TrajectoryOverrides = { ...overrides, cwAreaM2: undefined, islandCount: undefined };
  const project = (planMode: "budget" | "target") => {
    const outcome = calculateTreatment({ ...inputs, planMode });
    return outcome.ok ? projectTrajectory(inputs, outcome.result, shared) : null;
  };
  const budget = project("budget"); // null when no capital budget was entered
  const target = project("target");
  const either = target ?? budget; // no intervention is the same in both

  return Array.from({ length: TRAJECTORY_YEARS + 1 }, (_, year) => {
    const at = (t: TrajectoryResult | null) => t?.points[year * STEPS_PER_YEAR];
    const tp = (t: TrajectoryResult | null, key: "tpNoAction" | "tpWithWorks") =>
      t?.tpAvailable ? t.points[year * STEPS_PER_YEAR][key] : null;
    return {
      year,
      tpNoIntervention: tp(either, "tpNoAction"),
      tpBudgetLimited: tp(budget, "tpWithWorks"),
      tpTargetLed: tp(target, "tpWithWorks"),
      bodNoIntervention: at(either)?.bodNoAction ?? null,
      bodBudgetLimited: at(budget)?.bodWithWorks ?? null,
      bodTargetLed: at(target)?.bodWithWorks ?? null,
    };
  });
};

const YEARS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/**
 * trajectoryCalculations() from calculations.ts. The Qin, inflow TP and inflow BOD what-if values work as if they had
 * been entered in the planner; the other what-if values aren't part of these formulas. Without inflow: currentFormula.
 */
export const trajectoryFormula: TrajectoryTableFormula = (inputs, overrides) => {
  if (!(inputs.qIn > 0)) return currentFormula(inputs, overrides);
  const pick = (key: "qIn" | "tpIn" | "bodIn") => {
    const v = overrides[key];
    return v !== undefined && Number.isFinite(v) && v > 0 ? v : inputs[key];
  };
  const used: PlannerInputs = { ...inputs, qIn: pick("qIn"), tpIn: pick("tpIn"), bodIn: pick("bodIn") };
  const outcome = calculateTreatment(used, false);
  const t = outcome.ok ? calculateTrajectory(used, outcome.result) : null;
  const bodGiven = used.bodIn > 0 && used.bodOut > 0;
  return YEARS.map((year) => ({
    year,
    tpNoIntervention: t && t[`noInterventionTP_${year}` as const],
    // Year 0 is Cin even without a budget; leave the whole column out then.
    tpBudgetLimited: t && t.Budget_limited_TP_1 !== null ? t[`Budget_limited_TP_${year}` as const] : null,
    tpTargetLed: t && t.TargetLed_tp_1 !== null ? t[`TargetLed_tp_${year}` as const] : null,
    bodNoIntervention: t && bodGiven ? t[`noInterventionBOD_${year}` as const] : null,
    bodBudgetLimited: null, // trajectoryCalculations() has no budget-limited BOD formula yet
    bodTargetLed: t && bodGiven && t.TargetLed_BOD_1 !== null ? t[`TargetLed_BOD_${year}` as const] : null,
  }));
};

/** The formula the graph and table use. To go back to the old one, assign currentFormula here. */
export const tableFormula: TrajectoryTableFormula = trajectoryFormula;

/**
 * First year (to one decimal) the series is at or below the target, or null if never within 10 years.
 * A growing load can push it back above the target later. For TP, check tpAvailable first.
 */
export function yearTargetMet<P extends { year: number }>(
  points: P[],
  pick: (p: P) => number | null,
  target: number,
): number | null {
  const hit = points.find((p) => {
    const v = pick(p);
    return v !== null && v <= target;
  });
  return hit ? Math.round(hit.year * 10) / 10 : null;
}
