// How the results change with the total capital budget. Pure functions only.
// Reruns the treatment model at a range of budgets; everything else stays as entered.

import {
  FI_BOD_RATE_G_PER_M2_DAY,
  TARGET_LAKE_BOD_MG_L,
  TARGET_LAKE_TP_MG_L,
  bodBg,
  calculateTreatment,
  type PlannerInputs,
} from "./calculations";

const STEPS = 100;
/** mg/L */
const TARGET_TOLERANCE = 0.004;

export interface BudgetPoint {
  /** Total capital budget, ₹. */
  capital: number;
  /** Long-term lake concentrations with the works this budget pays for, mg/L. */
  tp: number;
  /** Null when no BOD values were entered. */
  bod: number | null;
  /** Areas this budget pays for, m². */
  wetlandM2: number;
  islandsM2: number;
  tpRemovedKgPerYear: number;
}

export interface BudgetSweep {
  /** No inflow: only floating islands are considered. */
  noInflow: boolean;
  /** False when there is no inflow and no lake TP was entered; tp values are then meaningless. */
  hasTp: boolean;
  /** The budget entered in the plan, ₹. */
  planned: number;
  /** Largest budget shown, ₹. Can be less than the planned budget. */
  max: number;
  points: BudgetPoint[];
  /** Total budget that pays for all the works; more than this changes nothing. Null when none of it goes to water. */
  fullBudget: number | null;
  /** Smallest total budget that meets the target; null when no budget does. */
  tpTargetBudget: number | null;
  bodTargetBudget: number | null;
  /** The model's warnings about the planned design. */
  warnings: string[];
  /** Results at any budget. */
  at: (capital: number) => BudgetPoint;
}

/** Null unless this is a budget-based plan with a budget above 0 and valid inputs. */
export function sweepBudget(inputs: PlannerInputs): BudgetSweep | null {
  const { capital: planned, slr } = inputs.budget;
  if (inputs.planMode !== "budget" || planned === null || planned <= 0) return null;
  // The biodiversity share stays the same at every budget.
  const waterShare = slr === null ? 1 : slr / planned;

  const run = (capital: number) => {
    const outcome = calculateTreatment({ ...inputs, budget: { ...inputs.budget, capital, slr: capital * waterShare } });
    return outcome.ok ? outcome.result : null;
  };
  const plan = run(planned);
  if (!plan || !Number.isFinite(plan.budgetLakeOutflowTp) || plan.budgetLakeOutflowTp < 0) return null;

  const { bodIn, bodOut, qIn, qOut, volumeM3, lakeTp, lakeBod } = inputs;
  const noInflow = qIn <= 0;
  const hasTp = !noInflow || lakeTp > 0;
  const { KLBOD, kCwBod } = plan.values;
  const bodLoss = KLBOD * volumeM3 + qOut;
  const hasBod = noInflow ? lakeBod > 0 : bodIn > 0 && bodOut > 0 && bodLoss > 0;

  const at = (capital: number): BudgetPoint => {
    const r = run(capital) ?? plan;
    // With inflow: the same steady-state balance the model uses for TP. Without: the model gives lake BOD itself.
    const wetlandOut = bodIn > bodBg ? bodBg + (bodIn - bodBg) * Math.exp((-kCwBod * r.budgetCwArea) / qIn) : bodIn;
    const bodLoad = Math.max(0, wetlandOut * qIn - r.budgetFiArea * FI_BOD_RATE_G_PER_M2_DAY);
    return {
      capital,
      tp: r.budgetLakeOutflowTp,
      bod: !hasBod ? null : (r.budgetLakeBod ?? bodLoad / bodLoss),
      wetlandM2: r.budgetCwArea,
      islandsM2: r.budgetFiArea,
      tpRemovedKgPerYear: r.tpRemovedKgPerYear,
    };
  };

  const fullBudget = waterShare > 0 ? (plan.cwCost + plan.fiCost) / waterShare : null;
  // Nothing changes above fullBudget, so stop a little past it; the plan's own budget may be beyond the end.
  const max = fullBudget ? fullBudget * 1.15 : planned * 2;

  /** More budget never makes the lake worse, so the threshold can be found by halving. */
  const smallestBudget = (meets: (p: BudgetPoint) => boolean): number | null => {
    if (!meets(at(max))) return null;
    if (meets(at(0))) return 0;
    let low = 0;
    let high = max;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (meets(at(mid))) high = mid;
      else low = mid;
    }
    return high;
  };
  // Met when it matches the target at the two decimals shown; the model rounds some loads.
  const tpTargetBudget = !hasTp ? null : smallestBudget((p) => p.tp <= TARGET_LAKE_TP_MG_L + TARGET_TOLERANCE);
  const bodTargetBudget = hasBod ? smallestBudget((p) => (p.bod ?? Infinity) <= TARGET_LAKE_BOD_MG_L + TARGET_TOLERANCE) : null;

  return {
    noInflow,
    hasTp,
    planned,
    max,
    points: Array.from({ length: STEPS + 1 }, (_, i) => at((max * i) / STEPS)),
    fullBudget,
    tpTargetBudget,
    bodTargetBudget,
    warnings: plan.warnings,
    at,
  };
}
