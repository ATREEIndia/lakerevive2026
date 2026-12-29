// Run with: npx tsx --test lib/trajectory2.test.ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FI_AREA_M2,
  TARGET_BOD,
  TARGET_TP,
  calculateTreatment,
  type PlannerInputs,
  type TreatmentResult,
} from "./calculations";
import {
  TRAJECTORY_TABLE_COLUMNS,
  currentFormula,
  projectTrajectory,
  tableFormula,
  trajectoryFormula,
  trajectoryDefaults,
  yearTargetMet,
  type TrajectoryPoint,
  type TrajectoryResult,
} from "./trajectory2";

const near = (actual: number | null, expected: number, tolerance = 1e-9) => {
  assert.ok(actual !== null && Math.abs(actual - expected) <= tolerance, `expected ${expected} ± ${tolerance}, got ${actual}`);
};

const WITH_INFLOW: PlannerInputs = {
  areaM2: 28_000, measuredAreaM2: 28_000, depthM: 3, volumeM3: 84_000,
  inletCount: 1, outletCount: 1, inflowType: null, outflowType: null,
  qIn: 500, qOut: 400, tpIn: 4, tpOut: 2, bodIn: 60, bodOut: 20, lakeBod: 0, lakeTp: 0,
  wetlandDepthM: 0.6, wetlandType: "Vertical subsurface wetland", cwAvailableAreaM2: 5_000,
  planMode: "budget",
  budget: { capital: 10_000_000, slr: 10_000_000, islandAreaPct: 100, shoreline: null },
};
const TARGET_LED: PlannerInputs = { ...WITH_INFLOW, planMode: "target" };
const NO_INFLOW: PlannerInputs = {
  ...WITH_INFLOW,
  inletCount: 0, qIn: 0, qOut: 0, tpIn: 0, bodIn: 0, tpOut: 5, bodOut: 20, lakeTp: 5, lakeBod: 20,
  wetlandDepthM: null, wetlandType: "Floating islands", cwAvailableAreaM2: 0,
};
const withCapital = (inputs: PlannerInputs, capital: number): PlannerInputs => ({
  ...inputs, budget: { ...inputs.budget, capital, slr: capital },
});

function treat(inputs: PlannerInputs): TreatmentResult {
  const outcome = calculateTreatment(inputs);
  assert.ok(outcome.ok, outcome.ok ? "" : `missing: ${outcome.missing.join(", ")}`);
  return outcome.result;
}
const last = (t: TrajectoryResult) => t.points[t.points.length - 1];

function assertAllFinite(t: TrajectoryResult) {
  for (const p of t.points) {
    for (const [key, v] of Object.entries(p)) assert.ok(v === null || (Number.isFinite(v) && v >= 0), `${key} = ${v} at year ${p.year}`);
  }
  for (const [key, v] of Object.entries(t.values)) assert.ok(Number.isFinite(v), `${key} = ${v}`);
}

describe("model", () => {
  const r = treat(WITH_INFLOW);

  it("gives 121 monthly points from today's values to year 10", () => {
    const t = projectTrajectory(WITH_INFLOW, r);
    assert.equal(t.points.length, 121);
    assert.deepEqual(t.points[0], { year: 0, tpNoAction: 2, tpWithWorks: 2, bodNoAction: 20, bodWithWorks: 20 });
    near(t.points[1].year, 1 / 12);
    assert.equal(last(t).year, 10);
    assertAllFinite(t);
  });

  it("stays at today's level with no growth and no works", () => {
    const t = projectTrajectory(WITH_INFLOW, r, { loadGrowthPct: 0, cwAreaM2: 0, islandCount: 0 });
    for (const p of t.points) {
      near(p.tpNoAction, 2);
      near(p.tpWithWorks, 2);
      near(p.bodNoAction, 20);
      near(p.bodWithWorks, 20);
    }
  });

  it("matches the closed-form solution for a constant load", () => {
    // Loss = Qin × Cin / Cout: 500 × 4 / 2 = 1000 m³/day. 100 islands remove 172 g/day of the 2000 g/day load.
    const t = projectTrajectory(WITH_INFLOW, r, { loadGrowthPct: 0, establishYears: 0, cwAreaM2: 0, islandCount: 100 });
    for (const p of t.points) near(p.tpWithWorks, 1.828 + 0.172 * Math.exp((-p.year * 365.25 * 1000) / 84_000));
    near(t.tpResponseDays, 84);
  });

  it("applies the k-C* wetland to the inflow", () => {
    const t = projectTrajectory(WITH_INFLOW, r, { loadGrowthPct: 0, establishYears: 0, cwAreaM2: 1000, islandCount: 0 });
    // Vertical wetland: k = 0.15 for TP and 0.45 for BOD; BOD loss is 500 × 60 / 20 = 1500 m³/day.
    near(last(t).tpWithWorks, ((0.02 + 3.98 * Math.exp(-0.3)) * 500) / 1000, 1e-6);
    near(last(t).bodWithWorks, ((5 + 55 * Math.exp(-0.9)) * 500) / 1500, 1e-6);
  });

  it("compounds the load every year, 2 % by default", () => {
    const t = projectTrajectory(WITH_INFLOW, r);
    assert.equal(t.values.loadGrowthPct, 2);
    near(last(t).tpNoAction / t.points[108].tpNoAction, 1.02, 1e-6);
  });

  it("ramps the works up linearly over the establishment period", () => {
    const at = (establishYears: number) =>
      projectTrajectory(WITH_INFLOW, r, { loadGrowthPct: 0, cwAreaM2: 0, islandCount: 100, establishYears });
    const day = 365.25 / 12;
    // First month: the ramp is taken at mid-month, 1/24 year of 2 years.
    const css = 2 - (0.172 / 24) * 0.5;
    near(at(2).points[1].tpWithWorks, css + (2 - css) * Math.exp((-day * 1000) / 84_000));
    assert.ok(at(2).points[12].tpWithWorks > at(0).points[12].tpWithWorks);
    near(last(at(2)).tpWithWorks, last(at(0)).tpWithWorks, 1e-6);
  });
});

describe("budget-led and target-led plans with inflow", () => {
  it("budget-led starts from the funded works", () => {
    const r = treat(WITH_INFLOW);
    const d = trajectoryDefaults(WITH_INFLOW, r);
    assert.equal(d.cwAreaM2, Math.round(r.budgetCwArea));
    assert.equal(d.islandCount, Math.max(0, Math.ceil(r.budgetFiArea / FI_AREA_M2 - 1e-9)));
    assert.ok(r.budgetCwArea > 0 && r.budgetCwArea < r.cwArea, "this budget should pay for part of the wetland");
  });

  it("target-led starts from the full design, with the summary's island count", () => {
    // Too little land for the wetland to do it all, so islands are needed as well.
    const inputs = { ...TARGET_LED, cwAvailableAreaM2: 500 };
    const r = treat(inputs);
    assert.equal(r.budget, null);
    const d = trajectoryDefaults(inputs, r);
    assert.equal(d.cwAreaM2, Math.round(r.cwArea));
    assert.ok(r.fiCount > 0);
    assert.equal(d.islandCount, r.fiCount);
  });

  it("target-led ends at least as clean as a partly funded plan", () => {
    const budget = last(projectTrajectory(WITH_INFLOW, treat(WITH_INFLOW)));
    const target = last(projectTrajectory(TARGET_LED, treat(TARGET_LED)));
    assert.ok(target.tpWithWorks < budget.tpWithWorks);
    assert.ok(target.bodWithWorks! < budget.bodWithWorks!);
    assert.ok(budget.tpWithWorks < budget.tpNoAction);
    near(target.tpNoAction, budget.tpNoAction);
  });

  it("settles at the summary's lake TP when the load doesn't grow", () => {
    const r = treat(WITH_INFLOW);
    const t = projectTrajectory(WITH_INFLOW, r, { loadGrowthPct: 0 });
    near(last(t).tpWithWorks, r.budgetLakeOutflowTp, 0.005); // whole m² and whole islands
  });

  it("rounds part islands up, but not floating-point noise", () => {
    const r = treat(TARGET_LED);
    const count = (budgetFiArea: number) => trajectoryDefaults(TARGET_LED, { ...r, budgetFiArea }).islandCount;
    assert.equal(count(400), 100);
    assert.equal(count(400 + 1e-10), 100);
    assert.equal(count(401), 101);
    assert.ok(Object.is(count(0), 0));
  });
});

describe("zero-flow lakes", () => {
  it("uses percolation, holds the no-action line and has no wetland", () => {
    const t = projectTrajectory(NO_INFLOW, treat(NO_INFLOW));
    assert.equal(t.values.cwAreaM2, 0);
    assert.equal(t.values.loadGrowthPct, 0);
    near(t.tpResponseDays, 250); // 3 m / 12 mm per day
    for (const p of t.points) {
      near(p.tpNoAction, 5);
      near(p.bodNoAction, 20);
    }
    assert.ok(last(t).tpWithWorks < 5 && last(t).bodWithWorks! < 20);
    assert.deepEqual(t.warnings, []);
    assertAllFinite(t);
  });

  it("ignores inflow and wetland overrides", () => {
    const r = treat(NO_INFLOW);
    const t = projectTrajectory(NO_INFLOW, r, { qIn: 900, tpIn: 9, bodIn: 90, cwAreaM2: 5000 });
    assert.deepEqual(t, projectTrajectory(NO_INFLOW, r));
  });

  it("full island area settles at the target", () => {
    const inputs = withCapital(NO_INFLOW, 1_000_000_000);
    const t = projectTrajectory(inputs, treat(inputs));
    near(last(t).bodWithWorks, TARGET_BOD, 0.05);
  });

  it("projects BOD alone when only Lake BOD is entered", () => {
    const inputs = { ...NO_INFLOW, lakeTp: 0, tpOut: 0 };
    const t = projectTrajectory(inputs, treat(inputs));
    assert.equal(t.tpAvailable, false);
    assert.equal(t.tpResponseDays, null);
    assert.equal(t.bodAvailable, true);
    assert.ok(t.warnings.some((w) => w.includes("Lake TP")));
    assertAllFinite(t);
  });

  it("projects TP alone when only Lake TP is entered", () => {
    const inputs = { ...NO_INFLOW, lakeBod: 0, bodOut: 0 };
    const t = projectTrajectory(inputs, treat(inputs));
    assert.equal(t.tpAvailable, true);
    assert.equal(t.bodAvailable, false);
    assert.ok(t.points.every((p) => p.bodNoAction === null && p.bodWithWorks === null));
    assert.ok(t.warnings.some((w) => w.includes("Lake BOD")));
    assertAllFinite(t);
  });

  it("stays finite with no lake values at all", () => {
    const t = projectTrajectory({ ...NO_INFLOW, lakeTp: 0, lakeBod: 0, tpOut: 0, bodOut: 0 }, treat(NO_INFLOW));
    assert.equal(t.tpAvailable || t.bodAvailable, false);
    assert.equal(t.warnings.length, 2);
    assertAllFinite(t);
  });
});

describe("zero budget and zero area", () => {
  for (const [name, inputs] of [["with inflow", WITH_INFLOW], ["no inflow", NO_INFLOW]] as const) {
    it(`zero budget (${name}): the works change nothing`, () => {
      const zero = withCapital(inputs, 0);
      const t = projectTrajectory(zero, treat(zero));
      assert.equal(t.defaults.cwAreaM2, 0);
      assert.ok(Object.is(t.defaults.islandCount, 0));
      for (const p of t.points) {
        near(p.tpWithWorks, p.tpNoAction);
        near(p.bodWithWorks, p.bodNoAction!);
      }
      assertAllFinite(t);
    });
  }

  it("zero lake area without inflow: nothing to project, and it says so", () => {
    const r = treat(NO_INFLOW);
    for (const zero of [{ areaM2: 0 }, { areaM2: 0, volumeM3: 0 }]) {
      const t = projectTrajectory({ ...NO_INFLOW, ...zero }, r);
      assert.equal(t.tpAvailable || t.bodAvailable, false);
      assert.ok(t.warnings.length > 0);
      assertAllFinite(t);
    }
  });
});

describe("guards", () => {
  const r = treat(WITH_INFLOW);

  it("warns and holds TP at today's value when the loss is not positive", () => {
    for (const KLTP of [-1, -400 / 84_000]) {
      const t = projectTrajectory(WITH_INFLOW, { ...r, values: { ...r.values, KLTP } });
      assert.equal(t.tpAvailable, false);
      assert.ok(t.warnings.some((w) => w.startsWith("TP can't be projected")));
      assert.ok(t.points.every((p) => p.tpWithWorks === 2 && p.tpNoAction === 2));
      assert.equal(t.bodAvailable, true);
      assertAllFinite(t);
    }
  });

  it("returns null BOD and warns when the loss is not positive or a value is missing", () => {
    const noLoss = projectTrajectory(WITH_INFLOW, { ...r, values: { ...r.values, KLBOD: -1 } });
    const skipped = { ...WITH_INFLOW, bodIn: 0, bodOut: 0 };
    for (const t of [noLoss, projectTrajectory(skipped, treat(skipped))]) {
      assert.equal(t.bodAvailable, false);
      assert.ok(t.points.every((p) => p.bodNoAction === null && p.bodWithWorks === null));
      assert.ok(t.warnings.some((w) => w.startsWith("BOD can't be projected")));
      assert.equal(t.tpAvailable, true);
    }
  });

  it("limits or ignores bad overrides", () => {
    const t = projectTrajectory(WITH_INFLOW, r, {
      qIn: NaN, tpIn: Infinity, cwAreaM2: -5, islandCount: -3, loadGrowthPct: -250, establishYears: -1,
    });
    assert.deepEqual(t.values, { qIn: 500, tpIn: 4, bodIn: 60, cwAreaM2: 0, islandCount: 0, loadGrowthPct: -100, establishYears: 0 });
    assertAllFinite(t);
    assertAllFinite(projectTrajectory(WITH_INFLOW, r, { qIn: 0 }));
  });
});

describe("trajectoryCalculations in the graph and table", () => {
  const rows = tableFormula(WITH_INFLOW, {});

  it("is the formula in use, for years 0 to 10", () => {
    assert.equal(tableFormula, trajectoryFormula);
    assert.deepEqual(rows.map((r) => r.year), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("starts every column from Cin and grows no intervention by 5 % a year", () => {
    const { tpNoIntervention, tpBudgetLimited, tpTargetLed, bodNoIntervention, bodTargetLed } = rows[0];
    assert.deepEqual([tpNoIntervention, tpBudgetLimited, tpTargetLed, bodNoIntervention, bodTargetLed], [4, 4, 4, 60, 60]);
    for (const r of rows) {
      near(r.tpNoIntervention, 4 * 1.05 ** r.year);
      near(r.bodNoIntervention, 60 * 1.05 ** r.year);
    }
  });

  it("follows the decay formula to the target in year 10", () => {
    // KLTP = (500·4 − 2·400) / (84,000·2). Wetland outlets: available area for budget-led, needed for the target if target-led.
    const k = 1200 / 168_000;
    const curve = (start: number, target: number, year: number) =>
      start - (start - target) * ((1 - Math.exp(-k * 365 * year)) / (1 - Math.exp(-k * 365 * 10)));
    const { Ccwout1TP, CcwoutTP, CcwoutBOD } = treat(WITH_INFLOW).values;
    for (const r of rows.slice(1)) {
      near(r.tpBudgetLimited, curve(Ccwout1TP, TARGET_TP, r.year));
      near(r.tpTargetLed, curve(CcwoutTP, TARGET_TP, r.year));
      near(r.bodTargetLed, curve(CcwoutBOD, TARGET_BOD, r.year));
      assert.equal(r.bodBudgetLimited, null);
    }
    near(rows[10].tpTargetLed, TARGET_TP);
  });

  it("is the same whichever plan is selected, and leaves out what can't be worked out", () => {
    assert.deepEqual(rows, tableFormula(TARGET_LED, {}));
    const noBudget = { ...TARGET_LED, budget: { ...TARGET_LED.budget, capital: null, slr: null } };
    assert.ok(tableFormula(noBudget, {}).every((r) => r.tpBudgetLimited === null && r.tpTargetLed !== null));
    const noBod = { ...WITH_INFLOW, bodIn: 0, bodOut: 0 };
    assert.ok(tableFormula(noBod, {}).every((r) => r.bodNoIntervention === null && r.bodTargetLed === null));
  });

  it("treats Qin, inflow TP and inflow BOD what-if values as planner entries", () => {
    const what = { qIn: 700, tpIn: 6, bodIn: 80 };
    assert.deepEqual(tableFormula(WITH_INFLOW, what), tableFormula({ ...WITH_INFLOW, ...what }, {}));
    assert.deepEqual(tableFormula(WITH_INFLOW, { qIn: 0, tpIn: NaN, bodIn: -1 }), rows);
  });

  it("keeps the monthly model for a lake with no inflow", () => {
    assert.deepEqual(tableFormula(NO_INFLOW, {}), currentFormula(NO_INFLOW, {}));
  });
});

describe("currentFormula (the earlier model)", () => {
  it("has years 0 to 10 and the six columns, starting from today's values", () => {
    const rows = currentFormula(WITH_INFLOW, {});
    assert.deepEqual(rows.map((r) => r.year), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(TRAJECTORY_TABLE_COLUMNS.length, 6);
    assert.deepEqual(TRAJECTORY_TABLE_COLUMNS.map(({ key }) => rows[0][key]), [2, 2, 2, 20, 20, 20]);
  });

  it("matches the projection of each plan, whichever plan is selected", () => {
    const rows = currentFormula(WITH_INFLOW, {});
    assert.deepEqual(rows, currentFormula(TARGET_LED, {}));
    const budget = last(projectTrajectory(WITH_INFLOW, treat(WITH_INFLOW)));
    const target = last(projectTrajectory(TARGET_LED, treat(TARGET_LED)));
    assert.deepEqual(rows[10], {
      year: 10,
      tpNoIntervention: budget.tpNoAction, tpBudgetLimited: budget.tpWithWorks, tpTargetLed: target.tpWithWorks,
      bodNoIntervention: budget.bodNoAction, bodBudgetLimited: budget.bodWithWorks, bodTargetLed: target.bodWithWorks,
    });
  });

  it("leaves out what can't be worked out", () => {
    const noBudget = { ...TARGET_LED, budget: { ...TARGET_LED.budget, capital: null, slr: null } };
    const a = currentFormula(noBudget, {})[10];
    assert.equal(a.tpBudgetLimited, null);
    assert.equal(a.bodBudgetLimited, null);
    assert.ok(a.tpTargetLed !== null && a.tpNoIntervention !== null);
    const b = currentFormula({ ...NO_INFLOW, lakeTp: 0, tpOut: 0 }, {})[10];
    assert.deepEqual([b.tpNoIntervention, b.tpBudgetLimited, b.tpTargetLed], [null, null, null]);
    assert.ok(b.bodTargetLed !== null);
  });
});

describe("yearTargetMet", () => {
  const tp = (p: TrajectoryPoint) => p.tpWithWorks;

  it("is 0 when the lake is already at the target", () => {
    const { points } = projectTrajectory(WITH_INFLOW, treat(WITH_INFLOW));
    assert.equal(yearTargetMet(points, tp, 2), 0);
  });

  it("is null when the target is never met, or the series is null", () => {
    const { points } = projectTrajectory(WITH_INFLOW, treat(WITH_INFLOW));
    assert.equal(yearTargetMet(points, (p) => p.tpNoAction, TARGET_TP), null);
    assert.equal(yearTargetMet(points, () => null, TARGET_TP), null);
    assert.equal(yearTargetMet([], tp, TARGET_TP), null);
  });

  it("finds the first month at or below the target", () => {
    // 1000 islands remove 1720 of 2000 g/day: C = 0.28 + 1.72·e^(−t/84), at 0.8 after 100.5 days, so month 4.
    const { points } = projectTrajectory(WITH_INFLOW, treat(WITH_INFLOW), {
      loadGrowthPct: 0, establishYears: 0, cwAreaM2: 0, islandCount: 1000,
    });
    assert.equal(yearTargetMet(points, tp, TARGET_TP), 0.3);
  });
});
