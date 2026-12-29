// Planner inputs and treatment results. Pure functions only: no React, no ArcGIS.
// All formulas and constants the app uses are here. calculations2.tsx is only for testing; nothing depends on it.

import type {
  BudgetPlan,
  InflowType,
  LakeState,
  OutflowType,
  PlanMode,
  ShorelineCondition,
  WetlandType,
} from "@/context/LakeContext";
import { input } from "framer-motion/client";

/** Water-quality targets for the lake, mg/L. */
export const TARGET_TP = 0.8;
export const TARGET_BOD = 3;
export { TARGET_BOD as TARGET_LAKE_BOD_MG_L, TARGET_TP as TARGET_LAKE_TP_MG_L };
/** Removed by floating islands, g per m² per day. */
export const FI_TP_RATE_G_PER_M2_DAY = 0.43;
export const FI_BOD_RATE_G_PER_M2_DAY = 1;
export const bodBg = 5; // background BOD, mg/L
export const tpBg = 0.02; // background TP, mg/L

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
  /** Lake BOD, mg/L: entered instead of Cin/Cout when there is no inflow. 0 when not provided or when there is inflow. */
  lakeBod: number;
  /** Lake TP, mg/L: entered instead of Cin/Cout when there is no inflow. 0 when not provided or when there is inflow. */
  lakeTp: number;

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
  // 2 decimals, as shown in the Lake area box (also when the user typed more).
  const areaM2 = Number((measurements.areaM2 ?? 0).toFixed(2));
  // Same default as the volume box: area × depth, rounded to 2 decimals.
  const defaultVolumeM3 = Math.round(areaM2 * depthM * 100) / 100;
  const enteredVolumeM3 = toNumber(state.lakeVolume);
  // Qin is the dry weather inflow rate from the Mark features step. Empty or "No inflow" means 0.
  const qIn = state.inflowType === "No inflow" ? 0 : (toNumber(state.dryInflow) ?? 0);
  return {
    areaM2,
    measuredAreaM2: measurements.measuredAreaM2,
    depthM,
    volumeM3: enteredVolumeM3 !== null && enteredVolumeM3 > 0 ? enteredVolumeM3 : defaultVolumeM3,
    inletCount: features.inlets.length,
    outletCount: features.outlets.length,
    inflowType: state.inflowType || null,
    outflowType: state.outflowType || null,

    qIn,
    // Qout: the dry weather outflow rate; empty, or no functional outlet, means 0.
    qOut:
      features.outlets.length === 0 || state.outflowType === "No surface discharge"
        ? 0
        : (toNumber(state.dryOutflow) ?? 0),
    // With no inflow the Cin boxes are hidden, so a value left in them isn't used. Cout is then the lake's own value.
    tpIn: qIn > 0 ? (toNumber(hydrology?.cIn) ?? 0) : 0,
    tpOut: toNumber(hydrology?.cOut) ?? 0,
    bodIn: qIn > 0 ? (toNumber(hydrology?.bodIn) ?? 0) : 0,
    bodOut: toNumber(hydrology?.bodOut) ?? 0,
    // The Lake BOD / Lake TP boxes share storage with Cout, so tpOut and bodOut hold the same values here.
    lakeBod: qIn > 0 ? 0 : (toNumber(hydrology?.bodOut) ?? 0),
    lakeTp: qIn > 0 ? 0 : (toNumber(hydrology?.cOut) ?? 0),

    // Without inflow only floating islands are considered, whatever type was picked before.
    // Floating islands only: no constructed wetland, so no land or bed depth.
    wetlandDepthM: qIn > 0 && isConstructedWetland(wetland?.type) ? toNumber(wetland?.depth) : null,
    wetlandType: qIn > 0 ? wetland?.type || null : "Floating islands",
    cwAvailableAreaM2: qIn > 0 && isConstructedWetland(wetland?.type) ? (toNumber(wetland?.availableArea) ?? 0) : 0,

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

/** Water lost through the lake bed, mm/day (= L/m²/day). With no inflow this is the only way water leaves. */
export const PERCOLATION_MM_PER_DAY = 12;

/** Water lost by percolation over the whole lake, m³/day. */
export function percolationM3PerDay(areaM2: number): number {
  return (areaM2 * PERCOLATION_MM_PER_DAY) / 1000;
}

/** Area of one floating island (2 m × 2 m), m². */
export const FI_AREA_M2 = 4;

/** Capital cost of constructed wetland, ₹ per m². */
export const CW_COST_PER_M2 = 6500;
/** Capital cost of floating islands, ₹ per m². */
export const FI_COST_PER_M2 = 12500;
/** Annual O&M as a share of funded capital cost. */
export const OM_FRACTION = 0.1;

// ---------------------------------------------------------------------------
// Treatment formulas (with inflow). biodiversityPct: share of the capital budget for biodiversity, 0–100 %.
// ---------------------------------------------------------------------------





function runCalculations(inputs: PlannerInputs, biodiversityPct: number) {
    const {
        areaM2, volumeM3, qIn, qOut, tpIn, tpOut, bodIn, bodOut, wetlandType, cwAvailableAreaM2,
    } = inputs;
    const { capital } = inputs.budget;

    //Lake self assimilation factor, KLTP  [K] 

    const KLTP =
        volumeM3 > 0 && tpOut > 0
            ? (qIn * tpIn - tpOut * qOut) / (volumeM3 * tpOut)
            : 0;

    // New load to the lake to bring down lake's outflow TP to target TP, LnTP
    const LnTP = KLTP * volumeM3 * TARGET_TP + TARGET_TP * qOut;

    // Actual incoming load before interventions, LaTP
    const LaTP = tpIn * qIn;

    // Load that CW should remove to meet target TP, LcwTP
    const LcwTP = LaTP - LnTP;

    // CW outlet concentration, CcwoutTP [Ce]
    const CcwoutTP = qIn > 0 ? LnTP / qIn : 0;

    // Constructed wetland decay constant, KcwTP
    const kCwTp =
        wetlandType === "Horizontal subsurface wetland"
            ? 0.1
            : wetlandType === "Vertical subsurface wetland"
                ? 0.15
                : wetlandType === "Free water surface wetland"
                    ? 0.03
                    : 0;

    // Constructed wetland outflow TP based on area available at site, Ccwout1TP
    const Ccwout1TP =
        qIn > 0
            ? tpBg + Math.max(0, tpIn - tpBg) * Math.exp(-(kCwTp * cwAvailableAreaM2) / qIn)
            : tpIn;

    // Load removed by CW of available area, LcwraaTP [Lcwr]
    const LcwraaTP = Math.max(0, (tpIn - Ccwout1TP) * qIn);

    // Actual area of CW required, CWaTP
    const CWaTP =
        kCwTp > 0 && tpIn > tpBg && CcwoutTP > tpBg
            ? (qIn * (Math.log(tpIn - tpBg) - Math.log(CcwoutTP - tpBg))) / kCwTp
            : 0;


    //Load for FI, LremTP
    const LremTP = Math.max(0, LcwTP - LcwraaTP);
    //Floating island area, FIaTP
    const FIaTP = LremTP / FI_TP_RATE_G_PER_M2_DAY;





    ////////////////////////BOD////////////////////////////////////////

    //Lake self assimilation factor, KLBOD
    const KLBOD =
        volumeM3 > 0 && bodOut > 0
            ? (qIn * bodIn - bodOut * qOut) / (volumeM3 * bodOut)
            : 0;

    //New load to the lake to bring down lake's outflow BOD to 3 ppm, LnBOD 
    const LnBOD = KLBOD * volumeM3 * TARGET_BOD + TARGET_BOD * qOut;

    //Actual incoming load before interventions, LaBOD
    const LaBOD = bodIn * qIn;

    //Load that CW should remove to meet target BOD of 3 ppm, LcwBOD
    const LcwBOD = LaBOD - LnBOD;

    //CW outlet concentration, CcwoutBOD
    const CcwoutBOD = qIn > 0 ? LnBOD / qIn : 0;

    //Constucted wetland decay constant, KcwBOD
    const kCwBod =
        wetlandType === "Horizontal subsurface wetland"
            ? 0.15
            : wetlandType === "Vertical subsurface wetland"
                ? 0.45 // verify against your BOD wetland-type table if needed
                : wetlandType === "Free water surface wetland"
                    ? 0.093
                    : 0;

    //Constructed wetland outflow BOD based on area available at site, Ccwout1BOD
    const Ccwout1BOD =
        qIn > 0
            ? bodBg + Math.max(0, bodIn - bodBg) * Math.exp(-(kCwBod * cwAvailableAreaM2) / qIn)
            : bodIn;


    //Load removed by CW of available area, LcwraaBOD 
    const LcwraaBOD = Math.max(0, (bodIn - Ccwout1BOD) * qIn);


    //Actual area of CW required, CWaBOD
    const CWaBOD =
        kCwBod > 0 && bodIn > bodBg && CcwoutBOD > bodBg
            ? (qIn * (Math.log(bodIn - bodBg) - Math.log(CcwoutBOD - bodBg))) / kCwBod
            : 0;

    //Load for FI, LremBOD
    const LremBOD = Number((Math.max(0, LcwBOD - LcwraaBOD)).toFixed(0));

    //Floating island area, FIaBOD
    const FIaBOD = LremBOD / FI_BOD_RATE_G_PER_M2_DAY;

    // --- 3. Budget splits (rows 52–53) ---
    //Water interventions budget
    const waterBudget = capital! * (1 - biodiversityPct / 100); // or slr if pre-computed

    //Biodiversity interventions budget
    const biodiversityBudget = capital! - waterBudget;

    //Area of constructed wetland  with minimum area requirement
    const requiredCwArea = Math.max(CWaTP, CWaBOD);

    //CW area based on budget available and area available
    const cwAreaBudgetLed =
        cwAvailableAreaM2 > 0 ? Math.min(cwAvailableAreaM2, requiredCwArea) : requiredCwArea;


    const cwAreaTargetLed = requiredCwArea;
    //CW  % area covered
    const cwPctBudgetLed = areaM2 > 0 ? (cwAreaBudgetLed / areaM2) * 100 : 0;

    //Area required FI
    const fiAreaRequired = Math.max(FIaTP, FIaBOD);
    const fiAreaBudgetLed = fiAreaRequired;
    const fiAreaTargetLed = fiAreaRequired;
    //% area covered
    const fiPctBudgetLed = areaM2 > 0 ? (fiAreaBudgetLed / areaM2) * 100 : 0;

    const totalAreaBudgetLed = cwAreaBudgetLed + fiAreaBudgetLed;
    const nbsSufficient =
        cwAreaBudgetLed >= requiredCwArea * 0.25 && waterBudget >= 0; // adjust threshold to match your policy

    return {
        KLTP, LnTP, LaTP, LcwTP, CcwoutTP: CcwoutTP, kCwTp, Ccwout1TP,
        LcwraaTP, CWaTP, LremTP, FIaTP, KLBOD, LnBOD, LaBOD, LcwBOD, CcwoutBOD,
        kCwBod, Ccwout1BOD, LcwraaBOD, CWaBOD, LremBOD, FIaBOD, waterBudget, biodiversityBudget, cwPctBudgetLed, fiAreaRequired,
        fiPctBudgetLed, nbsSufficient,
        requiredCwArea, cwAreaBudgetLed, cwAreaTargetLed, fiAreaBudgetLed, fiAreaTargetLed
    };
}

///C58/////////////////////////////////////////////

export interface FiBudgetCurveConfig {
  cwRefAreaM2: number;
  cwRefCostInr: number;
  cwCostExponent?: number;
  fiCostPerM2?: number;
}

export const CALCULATIONS_FI_CURVE: FiBudgetCurveConfig = {
  cwRefAreaM2: 250,
  cwRefCostInr: 4_500_000,
  cwCostExponent: 0.85,
  fiCostPerM2: 10_000,
};

export interface FiBudgetAreaInput {
  isNoInflow: boolean;
  isBudgetLed: boolean;
  /** C20 in Excel (or pass v.waterBudget if you enforce the water-pool split before C58). */
  budgetInr: number | null | undefined;
  /** Equivalent to 'No inflow condition'!V5 (your fiArea_without_Qin max). */
  noInflowAreaRequiredM2: number;
  /** Equivalent to C54 (numeric m² when feasible, else status/null). */
  cwMinAreaM2: number | null | undefined;
  /** Equivalent to C55 status ("NbS is not sufficient" | "CW is not feasible" | numeric). */
  cwBudgetStatus: string;
  /** Equivalent to MAX(C37, C49). */
  maxRequiredCwAreaM2: number;
  /** Equivalent to C31 (LcwTP) and C43 (LcwBOD). */
  LcwTP: number;
  LcwBOD: number;
  /** Equivalent to C39 (FIaTP) and C51 (FIaBOD). */
  FIaTP: number;
  FIaBOD: number;
  fiTpRateGPerM2Day?: number;
  fiBodRateGPerM2Day?: number;
  curve?: FiBudgetCurveConfig;
}

export function computeFiAreaBudgetLed(input: FiBudgetAreaInput): {
  fiAreaBudgetLed: number;
  committedCwAreaM2: number;
  requiredFiAreaM2: number;
  remainingBudgetInr: number;
  isNbSInsufficientFallback: boolean;
} {
  const curve = input.curve ?? CALCULATIONS_FI_CURVE;
  const exp = curve.cwCostExponent ?? 0.85;
  const fiCostPerM2 = curve.fiCostPerM2 ?? 10_000;
  const tpRate = input.fiTpRateGPerM2Day ?? FI_TP_RATE_G_PER_M2_DAY;
  const bodRate = input.fiBodRateGPerM2Day ?? FI_BOD_RATE_G_PER_M2_DAY;

  const safeBudget = Math.max(0, input.budgetInr ?? 0);
  const noInflowReq = Math.max(0, input.noInflowAreaRequiredM2);

  const fullLoadFi = Math.max(
    tpRate > 0 ? Math.max(0, input.LcwTP) / tpRate : 0,
    bodRate > 0 ? Math.max(0, input.LcwBOD) / bodRate : 0
  );
  const residualFi = Math.max(0, input.FIaTP, input.FIaBOD);
  const isNbSInsufficientFallback = input.cwBudgetStatus === "NbS is not sufficient";

  // Branch 1: C10 = "No inflow"
  if (input.isNoInflow) {
    const area = input.isBudgetLed
      ? Math.min(noInflowReq, safeBudget / fiCostPerM2)
      : noInflowReq;
    return {
      fiAreaBudgetLed: area,
      committedCwAreaM2: 0,
      requiredFiAreaM2: noInflowReq,
      remainingBudgetInr: Math.max(0, safeBudget - area * fiCostPerM2),
      isNbSInsufficientFallback: false,
    };
  }

  // Branch 2: Target-led (with inflow)
  if (!input.isBudgetLed) {
    const requiredFi = isNbSInsufficientFallback ? fullLoadFi : residualFi;
    return {
      fiAreaBudgetLed: requiredFi,
      committedCwAreaM2: 0,
      requiredFiAreaM2: requiredFi,
      remainingBudgetInr: safeBudget,
      isNbSInsufficientFallback,
    };
  }

  // Branch 3: Budget-led (with inflow, LET block in C58)
  const cwCostAt = (areaM2: number) =>
    areaM2 > 0 ? curve.cwRefCostInr * Math.pow(areaM2 / curve.cwRefAreaM2, exp) : 0;

  const affordableCw =
    safeBudget > 0
      ? curve.cwRefAreaM2 * Math.pow(safeBudget / curve.cwRefCostInr, 1 / exp)
      : 0;

  const c54 =
    typeof input.cwMinAreaM2 === "number" && Number.isFinite(input.cwMinAreaM2)
      ? input.cwMinAreaM2
      : null;

  const cwEligible =
    c54 !== null &&
    !isNbSInsufficientFallback &&
    input.cwBudgetStatus !== "CW is not feasible";

  const committedCwAreaM2 =
    cwEligible &&
    safeBudget >= 0.5 * cwCostAt(c54) &&
    affordableCw >= 0.3 * Math.max(0, input.maxRequiredCwAreaM2)
      ? Math.min(c54, affordableCw)
      : 0;

  const requiredFiAreaM2 = committedCwAreaM2 === 0 ? fullLoadFi : residualFi;
  const remainingBudgetInr = Math.max(0, safeBudget - cwCostAt(committedCwAreaM2));
  const fiAreaBudgetLed = Math.min(requiredFiAreaM2, remainingBudgetInr / fiCostPerM2);

 /// summery 




  return {
    fiAreaBudgetLed,
    committedCwAreaM2,
    requiredFiAreaM2,
    remainingBudgetInr,
    isNbSInsufficientFallback,
  };
}

// ---------------------------------------------------------------------------
// Summary: rows 65–81 of `Copy of Calculations`, budget-led and target-led side by side.
// For now only shown in the debug panel; nothing else uses it.
// ---------------------------------------------------------------------------

export const CW_POWER_LAW_EXPONENT = 0.85;
export const CW_POWER_LAW_UNIT_RATE_INR = 6500;
export const CW_BUDGET_REF_AREA_M2 = 1200;
export const CW_TARGET_REF_AREA_M2 = 200;
export const FI_SHEET_COST_PER_M2_INR = 10000;
export const SHEET_OM_FRACTION = 0.1;
export const TP_BENEFIT_INR_PER_KG = 1500;

export interface SummaryColumn {
  cwAreaM2: number;
  fiAreaM2: number;
  newInflowConcTpMgL: number;
  newInflowConcBodMgL: number;
  cwCapexInr: number;
  fiBudgetInr: number;
  cwTpRemovalGPerDay: number;
  fiTpRemovalGPerDay: number;
  totalTpRemovalGPerDay: number;
  cwBodRemovalGPerDay: number;
  fiBodRemovalGPerDay: number;
  totalBodRemovalGPerDay: number;
  totalCapexInr: number;
  annualOmInrPerYear: number;
  tpRemovalKgPerYear: number;
  co2RemovalKgPerYear: number | null;
  annualBenefitTpInrPerYear: number;
}

export interface SummaryComparison {
  budgetLed: SummaryColumn;
  targetLed: SummaryColumn;
}

/** The parts of a TreatmentResult the summary needs. */
type SummarySource = Pick<TreatmentResult, "values" | "cwArea" | "fiArea">;

function cwPowerLawCapexInr(areaM2: number, refAreaM2: number): number {
  if (areaM2 <= 0 || refAreaM2 <= 0) return 0;
  return CW_POWER_LAW_UNIT_RATE_INR * refAreaM2 * Math.pow(areaM2 / refAreaM2, CW_POWER_LAW_EXPONENT);
}

/** Set `preserveSheetRow72Quirk = true` only for exact workbook parity. */
export function calculateSummaryComparison(
  inputs: PlannerInputs,
  budgetResult: SummarySource,
  targetResult: SummarySource,
  options?: { preserveSheetRow72Quirk?: boolean },
): SummaryComparison {
  //const preserveRow72 = options?.preserveSheetRow72Quirk ?? false;
  const qInSafe = inputs.qIn > 0 ? inputs.qIn : 0;

  const buildColumn = (r: SummarySource, mode: "budget" | "target"): SummaryColumn => {
    const v = r.values;
    const cwNumeric = Number.isFinite(r.cwArea) && r.cwArea > 0;

    const cwAreaM2 = mode === "budget" ? r.cwArea : v.requiredCwArea;
    const fiAreaM2 = Number(r.fiArea.toFixed(0));

    const newInflowConcTpMgL = cwNumeric
      ? mode === "budget"
        ? v.Ccwout1TP
        : v.CcwoutTP
      : qInSafe > 0
        ? (fiAreaM2 * FI_TP_RATE_G_PER_M2_DAY) / qInSafe
        : inputs.tpIn;

    const newInflowConcBodMgL = cwNumeric
      ? mode === "budget"
        ? v.Ccwout1BOD
        : v.CcwoutBOD
      : qInSafe > 0
        ? (fiAreaM2 * FI_BOD_RATE_G_PER_M2_DAY) / qInSafe
        : inputs.bodIn;

    const refArea = mode === "budget" ? CW_BUDGET_REF_AREA_M2 : CW_TARGET_REF_AREA_M2;
    const cwCapexInr = cwNumeric ? cwPowerLawCapexInr(cwAreaM2, refArea) : 0;
    const fiBudgetInr = fiAreaM2 * FI_SHEET_COST_PER_M2_INR;

    const cwTpRemovalGPerDay = cwNumeric ? (mode === "budget" ? v.LcwraaTP : v.LcwTP) : 0;
    const fiTpRemovalGPerDay =  mode === "budget"
        ? v.LcwraaBOD
        : v.LcwBOD
      
    const totalTpRemovalGPerDay = cwTpRemovalGPerDay + fiTpRemovalGPerDay;

    const cwBodRemovalGPerDay = cwNumeric ? (mode === "budget" ? v.LcwraaBOD : v.LcwBOD) : 0;
    const fiBodRemovalGPerDay = fiAreaM2 * FI_BOD_RATE_G_PER_M2_DAY;
    const totalBodRemovalGPerDay = cwBodRemovalGPerDay + fiBodRemovalGPerDay;

    const totalCapexInr = cwCapexInr + fiBudgetInr;
    const annualOmInrPerYear = totalCapexInr * SHEET_OM_FRACTION;
    const tpRemovalKgPerYear = (totalTpRemovalGPerDay * 365) / 1000;
    const co2RemovalKgPerYear: number | null = null;
    const annualBenefitTpInrPerYear = tpRemovalKgPerYear * TP_BENEFIT_INR_PER_KG;

    return {
      cwAreaM2, fiAreaM2, newInflowConcTpMgL, newInflowConcBodMgL, cwCapexInr, fiBudgetInr,
      cwTpRemovalGPerDay, fiTpRemovalGPerDay, totalTpRemovalGPerDay,
      cwBodRemovalGPerDay, fiBodRemovalGPerDay, totalBodRemovalGPerDay,
      totalCapexInr, annualOmInrPerYear, tpRemovalKgPerYear, co2RemovalKgPerYear, annualBenefitTpInrPerYear,
    };
  };

  return {
    budgetLed: buildColumn(budgetResult, "budget"),
    targetLed: buildColumn(targetResult, "target"),
  };
}

/** The summary for both plans. `own` is the selected plan's result; the other plan is worked out here. */
function summaryForBothPlans(inputs: PlannerInputs, own: SummarySource) {
  const isBudgetLed = inputs.planMode === "budget";
  const other = calculateTreatment({ ...inputs, planMode: isBudgetLed ? "target" : "budget" }, false);
  const otherResult = other.ok ? other.result : null;
  const budgetResult = isBudgetLed ? own : otherResult; // null when no capital budget was entered
  const targetResult = isBudgetLed ? otherResult : own;
  const summary = calculateSummaryComparison(inputs, budgetResult ?? own, targetResult ?? own);
  return {
    budgetLed: budgetResult ? summary.budgetLed : null,
    targetLed: targetResult ? summary.targetLed : null,
    all: summary,
  };
}

/** Every summary variable for the debug panel; null for a plan that couldn't be worked out. */
function summaryDebugValues({ budgetLed, targetLed, all }: ReturnType<typeof summaryForBothPlans>): DebugValues {
  const values: DebugValues = {
    CW_POWER_LAW_EXPONENT, CW_POWER_LAW_UNIT_RATE_INR, CW_BUDGET_REF_AREA_M2, CW_TARGET_REF_AREA_M2,
    FI_SHEET_COST_PER_M2_INR, SHEET_OM_FRACTION, TP_BENEFIT_INR_PER_KG,
  };
  for (const [name, value] of Object.entries(all.budgetLed)) values[`budgetLed.${name}`] = budgetLed ? value : null;
  for (const [name, value] of Object.entries(all.targetLed)) values[`targetLed.${name}`] = targetLed ? value : null;
  return values;
}



///trgetory calciulation water quality

/** Yearly TP growth with no intervention (0.05 = 5 %). */
export const NO_INTERVENTION_TP_GROWTH = 0.05;
export const NO_INTERVENTION_BOD_GROWTH = 0.05;

/** KLTP: from runCalculations(). budgetLed: the budget-led summary, null when no capital budget was entered. */
function trajectoryCalculations(inputs: PlannerInputs, KLTP: number, budgetLed: SummaryColumn | null,  targetLed: SummaryColumn | null) {
  const { tpIn, bodIn } = inputs;


  ////No intervention TP mg/L////////////////////////////////////////////////////////////////

  // Year 0
  const noInterventionTP_0 = tpIn; // entered inflow TP (Cin), mg/L  

  // Years 1 to 10: previous year × (1 + growth)^1
  const noInterventionTP_1 = noInterventionTP_0 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_2 = noInterventionTP_1 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_3 = noInterventionTP_2 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_4 = noInterventionTP_3 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_5 = noInterventionTP_4 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_6 = noInterventionTP_5 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_7 = noInterventionTP_6 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_8 = noInterventionTP_7 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_9 = noInterventionTP_8 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;
  const noInterventionTP_10 = noInterventionTP_9 * (1 + NO_INTERVENTION_TP_GROWTH) ** 1;


  //Optimistic - Budget-limited TP mg/L
  const Optimistic_budgetled_TP=tpIn

  //Budget-limited TP mg/L
  const Budget_limited_TP_0=tpIn

  // Budget-limited TP, years 1 to 10: only the year changes. Null without a capital budget, or when KLTP is 0
  // (as with no inflow), where the formula would be 0 / 0.
  const budgetLimitedTP = (year: number) => {
    if (!budgetLed || KLTP === 0) return null;
    const { newInflowConcTpMgL } = budgetLed;
    return (
      newInflowConcTpMgL -
      (newInflowConcTpMgL - TARGET_TP) * ((1 - Math.exp(-KLTP * 365 * year)) / (1 - Math.exp(-KLTP * 365 * 10)))
    );
  };
  const Budget_limited_TP_1 = budgetLimitedTP(1);
  const Budget_limited_TP_2 = budgetLimitedTP(2);
  const Budget_limited_TP_3 = budgetLimitedTP(3);
  const Budget_limited_TP_4 = budgetLimitedTP(4);
  const Budget_limited_TP_5 = budgetLimitedTP(5);
  const Budget_limited_TP_6 = budgetLimitedTP(6);
  const Budget_limited_TP_7 = budgetLimitedTP(7);
  const Budget_limited_TP_8 = budgetLimitedTP(8);
  const Budget_limited_TP_9 = budgetLimitedTP(9);
  const Budget_limited_TP_10 = budgetLimitedTP(10);

  //Conservative - Budget-limited TP mg/L
  const conservative_Budget_limited_TP= tpIn

  //Target-led TP mg/L
  const TargetLed_tp_0=tpIn

   const TargetLedTP = (year: number) => {
    if (!targetLed || KLTP === 0) return null;
    const { newInflowConcTpMgL } = targetLed;
    return (
      newInflowConcTpMgL -
      (newInflowConcTpMgL - TARGET_TP) * ((1 - Math.exp(-KLTP * 365 * year)) / (1 - Math.exp(-KLTP * 365 * 10)))
    );
  };


  const TargetLed_tp_1=TargetLedTP(1)
  const TargetLed_tp_2=TargetLedTP(2)
  const TargetLed_tp_3=TargetLedTP(3)
  const TargetLed_tp_4=TargetLedTP(4)
  const TargetLed_tp_5=TargetLedTP(5)
  const TargetLed_tp_6=TargetLedTP(6)
  const TargetLed_tp_7=TargetLedTP(7)
  const TargetLed_tp_8=TargetLedTP(8)
  const TargetLed_tp_9=TargetLedTP(9)
  const TargetLed_tp_10=TargetLedTP(10)

//No intervention BOD, mg/L

 const noInterventionBOD_0 = bodIn; 
  const noInterventionBOD_1 = noInterventionBOD_0 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_2 = noInterventionBOD_1 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_3 = noInterventionBOD_2 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_4 = noInterventionBOD_3 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_5 = noInterventionBOD_4 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_6 = noInterventionBOD_5 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_7 = noInterventionBOD_6 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_8 = noInterventionBOD_7 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_9 = noInterventionBOD_8 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;
  const noInterventionBOD_10 = noInterventionBOD_9 * (1 + NO_INTERVENTION_BOD_GROWTH) ** 1;

  
  //Target-led BOD mg/L
  const TargetLed_BOD_0=bodIn

   const TargetLedBOD = (year: number) => {
    if (!targetLed || KLTP === 0) return null;
    const { newInflowConcBodMgL } = targetLed;
    return (
      newInflowConcBodMgL -
      (newInflowConcBodMgL - TARGET_BOD) * ((1 - Math.exp(-KLTP * 365 * year)) / (1 - Math.exp(-KLTP * 365 * 10)))
    );
  };

  const TargetLed_BOD_1=TargetLedBOD(1)
  const TargetLed_BOD_2=TargetLedBOD(2)
  const TargetLed_BOD_3=TargetLedBOD(3)
  const TargetLed_BOD_4=TargetLedBOD(4)
  const TargetLed_BOD_5=TargetLedBOD(5)
  const TargetLed_BOD_6=TargetLedBOD(6)
  const TargetLed_BOD_7=TargetLedBOD(7)
  const TargetLed_BOD_8=TargetLedBOD(8)
  const TargetLed_BOD_9=TargetLedBOD(9)
  const TargetLed_BOD_10=TargetLedBOD(10)
  











  
  
  // Everything returned here is listed in the debug panel automatically.
  return {
    noInterventionTP_0, noInterventionTP_1, noInterventionTP_2, noInterventionTP_3, noInterventionTP_4, noInterventionTP_5,
    noInterventionTP_6, noInterventionTP_7, noInterventionTP_8, noInterventionTP_9, noInterventionTP_10,
    Optimistic_budgetled_TP,
    Budget_limited_TP_0, Budget_limited_TP_1, Budget_limited_TP_2, Budget_limited_TP_3, Budget_limited_TP_4, Budget_limited_TP_5,
    Budget_limited_TP_6, Budget_limited_TP_7, Budget_limited_TP_8, Budget_limited_TP_9, Budget_limited_TP_10,
    conservative_Budget_limited_TP,
    TargetLed_tp_0, TargetLed_tp_1, TargetLed_tp_2, TargetLed_tp_3, TargetLed_tp_4, TargetLed_tp_5,
    TargetLed_tp_6, TargetLed_tp_7, TargetLed_tp_8, TargetLed_tp_9, TargetLed_tp_10,
    noInterventionBOD_0, noInterventionBOD_1, noInterventionBOD_2, noInterventionBOD_3, noInterventionBOD_4, noInterventionBOD_5,
    noInterventionBOD_6, noInterventionBOD_7, noInterventionBOD_8, noInterventionBOD_9, noInterventionBOD_10,
    TargetLed_BOD_0, TargetLed_BOD_1, TargetLed_BOD_2, TargetLed_BOD_3, TargetLed_BOD_4, TargetLed_BOD_5,
    TargetLed_BOD_6, TargetLed_BOD_7, TargetLed_BOD_8, TargetLed_BOD_9, TargetLed_BOD_10,
  };
}

/** trajectoryCalculations() for the graph and yearly table. `r` must be the result worked out from the same inputs. */
export function calculateTrajectory(inputs: PlannerInputs, r: SummarySource) {
  const { budgetLed, targetLed } = summaryForBothPlans(inputs, r);
  return trajectoryCalculations(inputs, r.values.KLTP, budgetLed, targetLed);
}





























// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export interface TreatmentResult {
  /** Every value from the with-inflow formulas. */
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
  /** Island area needed for TP and for BOD alone, m²; fiArea is the larger. */
  fiAreaTp: number;
  fiAreaBod: number;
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
  /** Lake BOD with the funded islands, mg/L. Only worked out here when there is no inflow, else null. */
  budgetLakeBod: number | null;
  /** TP removed per year by the funded interventions, kg/year. */
  tpRemovedKgPerYear: number;

  warnings: string[];
}

/** Named intermediate values for debugging; shown as-is on the results page. */
export type DebugValues = Record<string, number | string | null>;

export type TreatmentOutcome =
  | { ok: true; result: TreatmentResult; debug: DebugValues }
  | { ok: false; missing: string[]; debug: DebugValues };

/** Runs the formulas. Returns the list of missing inputs if it can't. */
export function calculateTreatment(inputs: PlannerInputs, withSummary = true): TreatmentOutcome {
  const { areaM2, depthM, volumeM3, qIn, qOut, tpIn, tpOut, bodIn, lakeBod, lakeTp, wetlandType, cwAvailableAreaM2 } = inputs;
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
    "Lake BOD, mg/L": lakeBod,
    "Lake TP, mg/L": lakeTp,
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
  // Without inflow the islands are sized from whichever lake values were entered.
  if (qIn > 0 && tpIn <= 0) missing.push("Inflow TP (Cin)");
  if (qIn > 0 && tpOut <= 0) missing.push("In-lake TP (Cout)");
  if (qIn <= 0 && lakeTp <= 0 && lakeBod <= 0) missing.push("Lake BOD or Lake TP");
  if (hasWetland && wetlandDepthM <= 0) missing.push("Wetland depth");
  if (isBudgetLed && capital === null) missing.push("Capital budget");
  if (missing.length > 0) return { ok: false, missing, debug };

  // --- Areas --------------------------------------------------------------------

  const fiArea_without_Qin=()=>{
    const REMOVAL_PER_TP_sqm=FI_TP_RATE_G_PER_M2_DAY
    const REMOVAL_PER_BOD_sqm=FI_BOD_RATE_G_PER_M2_DAY
    const volumeL=depthM *areaM2 *1000
    const percolation_lost=PERCOLATION_MM_PER_DAY
    const outflow=areaM2 * percolation_lost
    const HRT=Number((volumeL / outflow).toFixed(0))
    const TARGET_SECHI_CONC=TARGET_TP
    const load_in_lake_TP=lakeTp *volumeL /1000
    const required_load_in_healthy_lake_TP=volumeL *TARGET_SECHI_CONC /1000
    const removal_required_TP=load_in_lake_TP- required_load_in_healthy_lake_TP
    const removal_perDay_TP=removal_required_TP / HRT
    const fiArea_TP=removal_perDay_TP/REMOVAL_PER_TP_sqm

    const TARGET_CLASS_B_CONC=TARGET_BOD
    const load_in_lake_BOD=lakeBod *volumeL /1000
    const required_load_in_healthy_lake_BOD=volumeL *TARGET_CLASS_B_CONC /1000
    const removal_required_BOD=load_in_lake_BOD- required_load_in_healthy_lake_BOD
    const removal_perDay_BOD=removal_required_BOD / HRT
    const fiArea_BOD=removal_perDay_BOD/REMOVAL_PER_BOD_sqm

    // DEBUG: every variable above, under its own name, in the order it is worked out.
    Object.assign(debug, {
      "REMOVAL_PER_TP_sqm, g/m²/day": REMOVAL_PER_TP_sqm,
      "REMOVAL_PER_BOD_sqm, g/m²/day": REMOVAL_PER_BOD_sqm,
      "volumeL, L": volumeL,
      "percolation_lost, mm/day": percolation_lost,
      "outflow, L/day": outflow,
      "HRT, days": HRT,
      "TARGET_SECHI_CONC (TP), mg/L": TARGET_SECHI_CONC,
      "load_in_lake_TP, g": load_in_lake_TP,
      "required_load_in_healthy_lake_TP, g": required_load_in_healthy_lake_TP,
      "removal_required_TP, g": removal_required_TP,
      "removal_perDay_TP, g/day": removal_perDay_TP,
      "fiArea_TP, m²": fiArea_TP,
      "TARGET_CLASS_B_CONC (BOD), mg/L": TARGET_CLASS_B_CONC,
      "load_in_lake_BOD, g": load_in_lake_BOD,
      "required_load_in_healthy_lake_BOD, g": required_load_in_healthy_lake_BOD,
      "removal_required_BOD, g": removal_required_BOD,
      "removal_perDay_BOD, g/day": removal_perDay_BOD,
      "fiArea_BOD, m²": fiArea_BOD,
    });

    // Negative means the lake is already below the target (or the value wasn't entered): no islands needed for it.
    return { tp: Math.max(0,fiArea_TP), bod: Math.max(0,fiArea_BOD) };

  }

  const fiNeeded = qIn > 0 ? { tp: v.FIaTP, bod: v.FIaBOD } : fiArea_without_Qin();
const noInflowMax = Math.max(fiNeeded.tp, fiNeeded.bod);
const maxRequiredCwAreaM2 = Math.max(v.CWaTP, v.CWaBOD);
const cwMinAreaM2: number | null =
  !hasWetland || cwAvailableAreaM2 < 0.3 * maxRequiredCwAreaM2
    ? null
    : Math.min(cwAvailableAreaM2, maxRequiredCwAreaM2);

const cwBudgetStatus: string =
  cwMinAreaM2 === null ? "NbS is not sufficient" : "OK";

  const c58 = computeFiAreaBudgetLed({
  isNoInflow: qIn <= 0,
  isBudgetLed,
  budgetInr: capital, // or v.waterBudget if you want water-pool gating
  noInflowAreaRequiredM2: noInflowMax,
  cwMinAreaM2,
  cwBudgetStatus,
  maxRequiredCwAreaM2: Math.max(v.CWaTP, v.CWaBOD),
  LcwTP: v.LcwTP,
  LcwBOD: v.LcwBOD,
  FIaTP: v.FIaTP,
  FIaBOD: v.FIaBOD,
});

const fiArea_withQin = isBudgetLed ? c58.fiAreaBudgetLed : v.fiAreaTargetLed;
const fiArea = qIn > 0 ? fiArea_withQin : c58.fiAreaBudgetLed;
   

  const cwArea = isBudgetLed ? v.cwAreaBudgetLed : v.cwAreaTargetLed;
  //const fiArea_withQin = isBudgetLed ? v.fiAreaBudgetLed : v.fiAreaTargetLed;
  //const fiNeeded = qIn > 0 ? { tp: v.FIaTP, bod: v.FIaBOD } : fiArea_without_Qin();
  //const fiArea = qIn > 0 ? fiArea_withQin : Math.max(fiNeeded.tp, fiNeeded.bod);

  const cwAreaPct = (cwArea / areaM2) * 100;
  const fiAreaPct = (fiArea / areaM2) * 100;
  const totalAreaPct = cwAreaPct + fiAreaPct;
  const fiCount = Math.max(0, Math.ceil(fiArea / FI_AREA_M2 - 1e-9)); // max also turns -0 into 0
  const nbsPossible = islandAreaPct === null ? null : totalAreaPct <= islandAreaPct;

  // --- Wetland design checks ------------------------------------------------------
  const cellCount = Math.ceil(cwArea / MAX_CW_CELL_AREA_M2);
  const cellArea = cellCount === 0 ? 0 : cwArea / cellCount;
  const cellsValid = cellArea <= MAX_CW_CELL_AREA_M2;
  // Parallel cells share the flow, so the HRT is the same as for the whole bed.
  const hrtDays = qIn > 0 ? (cwArea * wetlandDepthM * CW_POROSITY) / qIn : 0;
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
    qIn > 0 && tpIn > tpBg ? tpBg + (tpIn - tpBg) * Math.exp((-v.kCwTp * budgetCwArea) / qIn) : tpIn;
  const lakeInflowLoad = Math.max(0, budgetCwOutflowTp * qIn - budgetFiArea * FI_TP_RATE_G_PER_M2_DAY);
  // With no inflow, today's level would hold without works, and the islands lower it by what they remove per
  // m³ lost to percolation. The full island area gives exactly the target, as in fiArea_without_Qin().
  const lakeAfterIslands = (today: number, ratePerM2: number) =>
    Math.max(0, today - (budgetFiArea * ratePerM2) / percolationM3PerDay(areaM2));
  const budgetLakeOutflowTp =
    qIn > 0 ? lakeInflowLoad / (v.KLTP * volumeM3 + qOut) : lakeAfterIslands(lakeTp, FI_TP_RATE_G_PER_M2_DAY);
  const budgetLakeBod = qIn > 0 ? null : lakeAfterIslands(lakeBod, FI_BOD_RATE_G_PER_M2_DAY);
  if (qIn <= 0) {
    Object.assign(debug, {
      "fiArea used, m²": fiArea,
      "fiCount": fiCount,
      "budgetFiArea (funded), m²": budgetFiArea,
      "Lake TP after works, mg/L": lakeTp > 0 ? budgetLakeOutflowTp : null,
      "Lake BOD after works, mg/L": lakeBod > 0 ? budgetLakeBod : null,
    });
  }
  const tpRemovedGPerDay =
    qIn > 0 ? v.LaTP - lakeInflowLoad : (lakeTp - budgetLakeOutflowTp) * percolationM3PerDay(areaM2);
  const tpRemovedKgPerYear = (tpRemovedGPerDay * 365) / 1000;

  const warnings: string[] = [];
  if (qIn > 0 && v.KLTP <= 0) {
    warnings.push("The lake self-assimilation factor is zero or negative: check the inflow and outflow values.");
  }
  if (qIn > 0 && v.LcwTP <= 0 && v.LcwBOD <= 0) {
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

  // DEBUG: the summary variables. Off when the summary itself asks for the other plan, so it can't loop.
  if (withSummary) {
    const summary = summaryForBothPlans(inputs, { values: v, cwArea, fiArea });
    Object.assign(debug, summaryDebugValues(summary), trajectoryCalculations(inputs, v.KLTP, summary.budgetLed, summary.targetLed));
  }

  return {
    ok: true,
    debug,
    result: {
      values: v,
      cwArea, cellCount, cellArea, hrtDays, cellsValid, hrtValid, cwValid: cellsValid && hrtValid, cwAreaPct,
      fiCount, fiArea, fiAreaTp: fiNeeded.tp, fiAreaBod: fiNeeded.bod, fiAreaPct, totalAreaPct, nbsPossible,
      cwCost, fiCost, budget, fundedCapex, annualOm: OM_FRACTION * fundedCapex,
      budgetCwArea, budgetFiArea, budgetCwOutflowTp, budgetLakeOutflowTp, budgetLakeBod, tpRemovedKgPerYear,
      warnings,
    },
  };
}
