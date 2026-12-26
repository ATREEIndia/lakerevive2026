// Planner inputs and treatment results. Pure functions only: no React, no ArcGIS.
// The treatment formulas themselves are in calculations2.tsx.

import type {
  BudgetPlan,
  InflowType,
  LakeState,
  OutflowType,
  PlanMode,
  ShorelineCondition,
  WetlandType,
} from "@/context/LakeContext";
import { FI_TP_RATE_G_PER_M2_DAY, bodBg, runCalculations, tpBg } from "./calculations2";

// Re-exported (not copied) so the targets are defined once, in calculations2.tsx.
export { TARGET_BOD as TARGET_LAKE_BOD_MG_L, TARGET_TP as TARGET_LAKE_TP_MG_L } from "./calculations2";

/**
 * Every value the user enters in the planner, parsed and in one place.
 * Numbers are null when the field is empty or not a valid number.
 */
export interface PlannerInputs {
  // Step 2 — Mark lake features
  /** A — lake area used for calculations (user-edited or measured from the map), m². 0 when not provided. */
  areaM2: number;
  /** Area measured from the drawn boundary, m². */
  measuredAreaM2: number | null;
  /** d — average lake depth, m. 0 when not provided. */
  depthM: number;
  /** V — lake volume, m³: the user's entry, else area × depth (as shown on the Mark features step). */
  volumeM3: number;
  inletCount: number;
  outletCount: number;
  inflowType: InflowType | null;
  outflowType: OutflowType | null;

  // Step 3 — Hydrology
  /** Qin — dry weather inflow, m³/day. 0 when not provided. */
  qIn: number;
  /** Qout — dry weather outflow, m³/day. 0 when not provided. */
  qOut: number;
  /** TP Cin — inflow total phosphorus concentration, mg/L. 0 when not provided or skipped. */
  tpIn: number;
  /** TP Cout — outflow total phosphorus concentration, mg/L. 0 when not provided or skipped. */
  tpOut: number;
  /** BOD Cin — inflow biochemical oxygen demand, mg/L. 0 when not provided or skipped. */
  bodIn: number;
  /** BOD Cout — outflow biochemical oxygen demand, mg/L. 0 when not provided or skipped. */
  bodOut: number;

  // Step 3 — Constructed wetland
  /** Feasible wetland depth at the site, m (0.4–1.5). */
  wetlandDepthM: number | null;
  wetlandType: WetlandType | null;
  /** Land available for the constructed wetland, m². 0 when not provided. */
  cwAvailableAreaM2: number;

  // Step 3 — Plan mode
  planMode: PlanMode | null;
  /** Budget-based plan only. */
  budget: {
    /** Capital budget, ₹. */
    capital: number | null;
    /** Shoreline restoration (SLR) budget, ₹. */
    slr: number | null;
    /** Share of lake surface to cover with floating islands, 0–100 %. */
    islandAreaPct: number | null;
    shoreline: ShorelineCondition | null;
  };
}

/** All intervention types except floating islands are constructed wetlands that need land and a bed depth. */
export function isConstructedWetland(type: WetlandType | "" | null | undefined): boolean {
  return !!type && type !== "Floating islands";
}

/** SLR budget = capital budget minus the biodiversity share. Null until both are valid. */
export function slrBudgetOf(plan: BudgetPlan | null | undefined): number | null {
  const capital = toNumber(plan?.capitalBudget);
  const pct = toNumber(plan?.biodiversityPct);
  if (capital === null || pct === null || capital < 0 || pct < 0 || pct > 100) return null;
  return capital * (1 - pct / 100);
}

/** Parses a raw text input; empty or invalid gives null. */
function toNumber(raw: string | undefined | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Gathers every user input from the planner state into one parsed object. */
export function collectPlannerInputs(state: LakeState): PlannerInputs {
  const { features, measurements, hydrology, budgetPlan, wetland } = state;
  const depthM = toNumber(state.lakeDepth) ?? 0;
  // Same default as the volume box: whole-m² area × depth, rounded to 2 decimals.
  const defaultVolumeM3 = Math.round(Math.round(measurements.areaM2 ?? 0) * depthM * 100) / 100;
  const enteredVolumeM3 = toNumber(state.lakeVolume);
  return {
    areaM2: measurements.areaM2 ?? 0,
    measuredAreaM2: measurements.measuredAreaM2,
    depthM,
    volumeM3: enteredVolumeM3 !== null && enteredVolumeM3 > 0 ? enteredVolumeM3 : defaultVolumeM3,
    inletCount: features.inlets.length,
    outletCount: features.outlets.length,
    inflowType: state.inflowType || null,
    outflowType: state.outflowType || null,

    // Qin/Qout are the dry weather inflow/outflow rates from the Mark features step.
    // Not provided (empty, "No inflow", or no functional outlet) means a flow of 0.
    qIn: state.inflowType === "No inflow" ? 0 : (toNumber(state.dryInflow) ?? 0),
    qOut:
      features.outlets.length === 0 || state.outflowType === "No surface discharge"
        ? 0
        : (toNumber(state.dryOutflow) ?? 0),
    tpIn: toNumber(hydrology?.cIn) ?? 0,
    tpOut: toNumber(hydrology?.cOut) ?? 0,
    bodIn: toNumber(hydrology?.bodIn) ?? 0,
    bodOut: toNumber(hydrology?.bodOut) ?? 0,

    // Floating islands only: no constructed wetland, so no land or bed depth.
    wetlandDepthM: isConstructedWetland(wetland?.type) ? toNumber(wetland?.depth) : null,
    wetlandType: wetland?.type || null,
    cwAvailableAreaM2: isConstructedWetland(wetland?.type) ? (toNumber(wetland?.availableArea) ?? 0) : 0,

    planMode: state.planMode ?? "budget",
    budget: {
      capital: toNumber(budgetPlan?.capitalBudget),
      slr: slrBudgetOf(budgetPlan),
      islandAreaPct: toNumber(budgetPlan?.islandAreaPct),
      shoreline: budgetPlan?.shoreline || null,
    },
  };
}

export function lakeSelfAssimilation(inputs: PlannerInputs): number | null {
  const { tpIn, qIn, tpOut, qOut, volumeM3 } = inputs;

  // Each value may be null (field left empty), so check before using it.
  if (tpIn === null || qIn === null || tpOut === null || qOut === null || volumeM3 === null) {
    return null;
  }
  // Avoid dividing by zero when the volume or outflow concentration is missing.
  if (volumeM3 <= 0 || tpOut === 0) return null;

  return (tpIn * qIn - tpOut * qOut) / (volumeM3 * tpOut);
}

// ---------------------------------------------------------------------------
// Design and cost constants (from the spreadsheet). Units: m, m², m³/day, mg/L = g/m³, g/day.
// ---------------------------------------------------------------------------

/** "Time required to reach target CW outflow TP" — the minimum HRT, days. */
export const MIN_HRT_DAYS = 3;
/** ASSUMPTION: largest single CW cell, m². The sheet splits 5000 m² into 2 × 2500 m² but gives no rule. */
export const MAX_CW_CELL_AREA_M2 = 2500;
/** ASSUMPTION: porosity of the wetland gravel bed. 0.3 reproduces the sheet's HRT of 0.9 days. */
export const CW_POROSITY = 0.3;
/** Allowed range for the feasible wetland depth, m. */
export const WETLAND_DEPTH_RANGE_M = { min: 0.4, max: 1.5 } as const;

/** Area of one floating island (2 m × 2 m), m². */
export const FI_AREA_M2 = 4;

/** Capital cost of constructed wetland, ₹ per m². */
export const CW_COST_PER_M2 = 6500;
/** Capital cost of floating islands, ₹ per m². */
export const FI_COST_PER_M2 = 12500;
/** Annual O&M as a share of funded capital cost. */
export const OM_FRACTION = 0.1;

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface TreatmentResult {
  /** Every value from the formulas in calculations2.tsx. */
  values: ReturnType<typeof runCalculations>;

  // Constructed wetland
  /** CW area used, m²: budget-led or target-led, depending on the plan mode. */
  cwArea: number;
  cellCount: number;
  cellArea: number;
  /** Hydraulic retention time, days. */
  hrtDays: number;
  /** Every cell is within the maximum size. */
  cellsValid: boolean;
  hrtValid: boolean;
  /** Both the cell check and the HRT check pass. */
  cwValid: boolean;
  /** CW area as % of lake area. */
  cwAreaPct: number;

  // Floating islands
  /** Number of 2 m × 2 m islands that make up fiArea (whole islands). */
  fiCount: number;
  /** Floating island area, m². */
  fiArea: number;
  fiAreaPct: number;
  /** CW + floating islands as % of lake area. */
  totalAreaPct: number;
  /** Total area is within the coverage limit; null when no limit was given. */
  nbsPossible: boolean | null;

  // Cost and budget
  cwCost: number;
  fiCost: number;
  /** Water interventions budget, ₹ (null when not budget-led). */
  budget: number | null;
  fundedCapex: number;
  annualOm: number;
  budgetCwArea: number;
  budgetFiArea: number;
  budgetCwOutflowTp: number;
  /** Lake outflow TP with the funded interventions, keeping KLTP constant, mg/L. */
  budgetLakeOutflowTp: number;
  /** TP removed per year by the funded interventions, kg/year. */
  tpRemovedKgPerYear: number;

  warnings: string[];
}

/** Named intermediate values for debugging; shown as-is on the results page. */
export type DebugValues = Record<string, number | string | null>;

export type TreatmentOutcome =
  | { ok: true; result: TreatmentResult; debug: DebugValues }
  | { ok: false; missing: string[]; debug: DebugValues };

/** Runs the formulas in calculations2.tsx. Returns the list of missing inputs if it can't. */
export function calculateTreatment(inputs: PlannerInputs): TreatmentOutcome {
  const { areaM2, volumeM3, qIn, qOut, tpIn, tpOut, bodIn, wetlandType, cwAvailableAreaM2 } = inputs;
  const { capital, slr, islandAreaPct } = inputs.budget;
  const isBudgetLed = inputs.planMode === "budget";

  const biodiversityPct = capital !== null && capital > 0 && slr !== null ? (1 - slr / capital) * 100 : 0;
  const v = runCalculations(inputs, biodiversityPct);

  // DEBUG: shown in the "Debug values" panel on the results page. Everything
  // returned by runCalculations() is listed automatically.
  const debug: DebugValues = {
    "Intervention type": wetlandType,
    "Lake area, m²": areaM2,
    "Lake volume, m³": volumeM3,
    "Qin, m³/day": qIn,
    "Qout, m³/day": qOut,
    "TP Cin, mg/L": tpIn,
    "TP Cout, mg/L": tpOut,
    "BOD Cin, mg/L": bodIn,
    "BOD Cout, mg/L": inputs.bodOut,
    "CW available area, m²": cwAvailableAreaM2,
  };
  for (const [name, value] of Object.entries(v)) {
    debug[name] = typeof value === "boolean" ? String(value) : value;
  }

  const hasWetland = isConstructedWetland(wetlandType);
  const wetlandDepthM = hasWetland ? (inputs.wetlandDepthM ?? 0) : 0;

  const missing: string[] = [];
  if (areaM2 <= 0) missing.push("Lake area");
  if (volumeM3 <= 0) missing.push("Average lake depth or volume");
  if (qIn <= 0) missing.push("Inflow (Qin)");
  if (tpOut <= 0) missing.push("In-lake TP (Cout)");
  if (hasWetland && wetlandDepthM <= 0) missing.push("Wetland depth");
  if (isBudgetLed && capital === null) missing.push("Capital budget");
  if (missing.length > 0) return { ok: false, missing, debug };

  // --- Areas --------------------------------------------------------------------
  const cwArea = isBudgetLed ? v.cwAreaBudgetLed : v.cwAreaTargetLed;
  const fiArea = isBudgetLed ? v.fiAreaBudgetLed : v.fiAreaTargetLed;
  const cwAreaPct = (cwArea / areaM2) * 100;
  const fiAreaPct = (fiArea / areaM2) * 100;
  const totalAreaPct = cwAreaPct + fiAreaPct;
  const fiCount = Math.ceil(fiArea / FI_AREA_M2 - 1e-9);
  const nbsPossible = islandAreaPct === null ? null : totalAreaPct <= islandAreaPct;

  // --- Wetland design checks ------------------------------------------------------
  const cellCount = Math.ceil(cwArea / MAX_CW_CELL_AREA_M2);
  const cellArea = cellCount === 0 ? 0 : cwArea / cellCount;
  const cellsValid = cellArea <= MAX_CW_CELL_AREA_M2;
  // Parallel cells share the flow, so the HRT is the same as for the whole bed.
  const hrtDays = (cwArea * wetlandDepthM * CW_POROSITY) / qIn;
  // No wetland built means there is no retention time to check.
  const hrtValid = cwArea === 0 || hrtDays >= MIN_HRT_DAYS;

  // --- Cost and budget --------------------------------------------------------------
  const cwCost = CW_COST_PER_M2 * cwArea;
  const fiCost = FI_COST_PER_M2 * fiArea;
  const budget = isBudgetLed ? v.waterBudget : null;
  const fundedCapex = budget === null ? cwCost + fiCost : Math.min(budget, cwCost + fiCost);
  // The budget is spent on the wetland first, then on floating islands.
  const budgetCwArea = Math.min(cwArea, fundedCapex / CW_COST_PER_M2);
  const budgetFiArea = Math.min(fiArea, Math.max(0, fundedCapex - budgetCwArea * CW_COST_PER_M2) / FI_COST_PER_M2);

  // --- Lake TP with the funded works --------------------------------------------------
  const budgetCwOutflowTp =
    tpIn > tpBg ? tpBg + (tpIn - tpBg) * Math.exp((-v.kCwTp * budgetCwArea) / qIn) : tpIn;
  const lakeInflowLoad = Math.max(0, budgetCwOutflowTp * qIn - budgetFiArea * FI_TP_RATE_G_PER_M2_DAY);
  const budgetLakeOutflowTp = lakeInflowLoad / (v.KLTP * volumeM3 + qOut);
  const tpRemovedKgPerYear = ((v.LaTP - lakeInflowLoad) * 365) / 1000;

  const warnings: string[] = [];
  if (v.KLTP <= 0) {
    warnings.push("The lake self-assimilation factor is zero or negative: check the inflow and outflow values.");
  }
  if (v.LcwTP <= 0 && v.LcwBOD <= 0) {
    warnings.push("The incoming load already meets the targets; no treatment is needed.");
  }
  if (hasWetland) {
    // In these cases the formulas give a required wetland area of 0, which would read as "none needed".
    if (v.LcwTP > 0 && v.CcwoutTP <= tpBg) {
      warnings.push(`The wetland alone can't reach the TP target: it would have to go below the ${tpBg} mg/L background level.`);
    }
    if (v.LcwBOD > 0 && v.CcwoutBOD <= bodBg) {
      warnings.push(`The wetland alone can't reach the BOD target: it would have to go below the ${bodBg} mg/L background level.`);
    }
    if (cwArea > cwAvailableAreaM2) {
      warnings.push("The wetland area is larger than the land available for it.");
    }
    if (wetlandDepthM < WETLAND_DEPTH_RANGE_M.min || wetlandDepthM > WETLAND_DEPTH_RANGE_M.max) {
      warnings.push(`Wetland depth should be between ${WETLAND_DEPTH_RANGE_M.min} and ${WETLAND_DEPTH_RANGE_M.max} m.`);
    }
  }

  return {
    ok: true,
    debug,
    result: {
      values: v,
      cwArea, cellCount, cellArea, hrtDays, cellsValid, hrtValid, cwValid: cellsValid && hrtValid, cwAreaPct,
      fiCount, fiArea, fiAreaPct, totalAreaPct, nbsPossible,
      cwCost, fiCost, budget, fundedCapex, annualOm: OM_FRACTION * fundedCapex,
      budgetCwArea, budgetFiArea, budgetCwOutflowTp, budgetLakeOutflowTp, tpRemovedKgPerYear,
      warnings,
    },
  };
}
