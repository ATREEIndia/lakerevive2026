"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  EMPTY_BUDGET_PLAN,
  EMPTY_HYDROLOGY,
  EMPTY_WETLAND,
  WETLAND_TYPES,
  type WetlandValues,
  SHORELINE_CONDITIONS,
  useLake,
  type BudgetPlan,
  type HydrologyKey,
  type PlanMode,
} from "@/context/LakeContext";
import { PARAMETER_FIELDS, validateParameter, type ParameterField } from "@/lib/parameters";
import { caretAfter, rupeesInWords, withIndianCommas } from "@/lib/rupeesInWords";
import type { LakeParameters } from "@/lib/types";
import ImageChoice from "../ImageChoice";
import { Button, Card, CollapsibleSection, StepFooter, StepHeading, formatArea } from "../ui";
import { MdMoney } from "react-icons/md";
import { FiTarget } from "react-icons/fi";
import type { IconType } from "react-icons";
import {
  collectPlannerInputs,
  isConstructedWetland,
  slrBudgetOf,
  WETLAND_DEPTH_RANGE_M,
} from "@/lib/calculations";

type RawValues = Record<keyof LakeParameters, string>;
type SectionId = "hydrology" | "plan";

type FieldDef = { key: HydrologyKey; label: string; unit: string; help: string };

// TODO: confirm units and wording with the domain team.
const FLOW_FIELDS: FieldDef[] = [
  { key: "qIn", label: "Inflow (Qin)", unit: "m³/day", help: "Volume of water entering the lake per day through all inlets combined." },
  { key: "qOut", label: "Outflow (Qout)", unit: "m³/day", help: "Volume of water leaving the lake per day through all outlets combined. If there is no outflow, enter evaporation + percolation losses." },
];

/** Concentration pairs shown side by side; the user fills at least one complete pair. */
const CONCENTRATION_GROUPS: { id: "bod" | "tp"; title: string; fields: [FieldDef, FieldDef] }[] = [
  {
    id: "bod",
    title: "BOD",
    fields: [
      { key: "bodIn", label: "Cin", unit: "mg/L", help: "Biochemical oxygen demand (BOD) of the water entering the lake." },
      { key: "bodOut", label: "Cout", unit: "mg/L", help: "Biochemical oxygen demand (BOD) of the water leaving the lake." },
    ],
  },
  {
    id: "tp",
    title: "TP",
    fields: [
      { key: "cIn", label: "Cin", unit: "mg/L", help: "Total phosphorus (TP) concentration of the water entering the lake." },
      { key: "cOut", label: "Cout", unit: "mg/L", help: "Total phosphorus (TP) concentration of the water leaving the lake." },
    ],
  },
];

/** Shown instead of the Cin/Cout pairs when there is no inflow. The model's Cout is the lake's own concentration. */
const LAKE_FIELDS: (FieldDef & { group: "bod" | "tp" })[] = [
  { key: "bodOut", group: "bod", label: "Lake BOD", unit: "mg/L", help: "Biochemical oxygen demand (BOD) of the water in the lake." },
  { key: "cOut", group: "tp", label: "Lake TP", unit: "mg/L", help: "Total phosphorus (TP) concentration of the water in the lake." },
];

const HYDROLOGY_KEYS: HydrologyKey[] = [...FLOW_FIELDS, ...CONCENTRATION_GROUPS.flatMap((g) => g.fields)].map((f) => f.key);

const PLAN_MODES: { mode: PlanMode; label: string; description: string; Icon: IconType }[] = [
  { mode: "budget", label: "Budget based", description: "Size the treatment to fit the money available.", Icon: MdMoney },
  { mode: "target", label: "Target based", description: "Size the treatment to reach a water-quality target.", Icon: FiTarget },
];

/** Returns an error for a non-empty, invalid hydrology value. */
function hydrologyError(raw: string): string | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return "Enter a number";
  if (value < 0) return "Must be 0 or more";
  return null;
}

export default function ParametersStep() {
  const { state, dispatch } = useLake();
  const { features, measurements, parameters, lakeDepth } = state;
  // Fallback covers state carried over by Fast Refresh from before this field existed.
  const hydrology = state.hydrology ?? EMPTY_HYDROLOGY;
  const planMode = state.planMode ?? "budget";
  const wetland = state.wetland ?? EMPTY_WETLAND;

  const [values, setValues] = useState<RawValues>(() => {
    const entries = PARAMETER_FIELDS.map((f) => [f.key, String(parameters?.[f.key] ?? f.defaultValue ?? "")]);
    const initial = Object.fromEntries(entries) as RawValues;
    // Depth entered on the Mark features step takes precedence.
    if (lakeDepth.trim() !== "") initial.depthM = lakeDepth;
    return initial;
  });
  const [touched, setTouched] = useState<Partial<Record<keyof LakeParameters, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const errors = Object.fromEntries(PARAMETER_FIELDS.map((f) => [f.key, validateParameter(f, values[f.key])])) as Record<
    keyof LakeParameters,
    string | null
  >;
  const isValid = Object.values(errors).every((e) => e === null);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!isValid) return;
    const parsed = Object.fromEntries(
      PARAMETER_FIELDS.map((f) => [f.key, values[f.key].trim() === "" ? (f.defaultValue ?? 0) : Number(values[f.key])]),
    ) as unknown as LakeParameters;
    dispatch({ type: "SET_PARAMETERS", parameters: parsed });
    dispatch({ type: "GO_TO_STEP", step: 4 });
  };

  const area = measurements.areaM2 !== null ? formatArea(measurements.areaM2) : null;

  // Sections unlock in order: hydrology → plan mode.
  // Each concentration pair is either complete (both filled) or skipped (both blank); at least one must be complete.
  const filled = (key: HydrologyKey) => (hydrology[key] ?? "").trim() !== "";
  const pairState = (g: (typeof CONCENTRATION_GROUPS)[number]) => {
    const n = g.fields.filter((f) => filled(f.key)).length;
    return n === 2 ? "complete" : n === 0 ? "skipped" : "partial";
  };
  const skippedGroups = state.skippedGroups ?? { bod: false, tp: false };
  const pairs = CONCENTRATION_GROUPS.map((g) => (skippedGroups[g.id] ? "skipped" : pairState(g)));
  // Every column must be filled or explicitly skipped, and at least one must be filled.
  // Qin/Qout aren't required here while their inputs are hidden.
  const noInflow = collectPlannerInputs(state).qIn <= 0;
  const hydrologyDone = noInflow
    ? LAKE_FIELDS.every((f) => hydrologyError(hydrology[f.key] ?? "") === null) &&
      LAKE_FIELDS.some((f) => Number(hydrology[f.key]) > 0)
    : HYDROLOGY_KEYS.every((k) => hydrologyError(hydrology[k] ?? "") === null) &&
    pairs.includes("complete") &&
    pairs.every((p, i) => p === "complete" || skippedGroups[CONCENTRATION_GROUPS[i].id]);
  const plan = state.budgetPlan ?? EMPTY_BUDGET_PLAN;
  const pctOk = (raw: string | undefined) => {
    const n = Number(raw);
    return (raw ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
  };
  const needsWetland = isConstructedWetland(wetland.type);
  const planDone =
    planMode === "target" ||
    (slrBudgetOf(plan) !== null &&
      pctOk(plan.islandAreaPct) &&
      // Without inflow only floating islands are considered, so there is no type to pick.
      (noInflow || wetland.type !== "") &&
      (noInflow ||
        !needsWetland ||
        (wetland.availableArea.trim() !== "" &&
          hydrologyError(wetland.availableArea) === null &&
          Number(wetland.depth) > 0 &&
          hydrologyError(wetland.depth) === null)));
  // Gate on the form itself, not on calculateTreatment(): the model's inputs are still being reworked.
  const formComplete = hydrologyDone && planDone;
  const unlocked: Record<SectionId, boolean> = { hydrology: true, plan: hydrologyDone };
  const firstIncomplete: SectionId = !hydrologyDone ? "hydrology" : "plan";
  const [openSection, setOpenSection] = useState<SectionId | null>(firstIncomplete);
  const toggleSection = (id: SectionId) => {
    if (unlocked[id]) setOpenSection((cur) => (cur === id ? null : id));
  };
  // If clearing a field locks the open section, fall back to the first unfinished one.
  useEffect(() => {
    if (openSection && !unlocked[openSection]) setOpenSection(firstIncomplete);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrologyDone]);


  return (
    // <form onSubmit={onSubmit} noValidate>
    //   <StepHeading title="Water-quality parameters">Enter the lake measurements used to size the treatment.</StepHeading>

    //   <div className="space-y-4">
    //     {PARAMETER_FIELDS.map((field) => (
    //       <ParameterInput
    //         key={field.key}
    //         field={field}
    //         value={values[field.key]}
    //         error={submitted || touched[field.key] ? errors[field.key] : null}
    //         onChange={(v) => {
    //           setValues((prev) => ({ ...prev, [field.key]: v }));
    //           if (field.key === "depthM") dispatch({ type: "SET_DEPTH", depth: v });
    //         }}
    //         onBlur={() => setTouched((prev) => ({ ...prev, [field.key]: true }))}
    //       />
    //     ))}
    //   </div>

    //   <Card className="mt-5 bg-slate-50">
    //     <p className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">From the map</p>
    //     <dl className="grid grid-cols-3 gap-2 text-center">
    //       <Summary label="Lake area" value={area?.hectares ?? "—"} sub={area?.squareMetres} />
    //       <Summary label="Inlets" value={String(features.inlets.length)} />
    //       <Summary label="Outlets" value={String(features.outlets.length)} />
    //     </dl>
    //   </Card>

    //   <StepFooter>
    //     <Button variant="ghost" onClick={() => dispatch({ type: "GO_TO_STEP", step: 2 })}>
    //       ← Back
    //     </Button>
    //     <Button type="submit" variant="primary" disabled={measurements.areaM2 === null}>
    //       Calculate results
    //     </Button>
    //   </StepFooter>
    // </form>
    <div>
      <StepHeading title="Water-quality parameters">
        {noInflow ? "Enter the water quality of the lake." : "Enter the lake's hydrology used to size the treatment."}
      </StepHeading>

      <div className="space-y-2">
      <CollapsibleSection
        step={1}
        title={noInflow ? "Lake water quality" : "Hydrology"}
        open={openSection === "hydrology"}
        done={hydrologyDone}
        locked={false}
        onToggle={() => toggleSection("hydrology")}
      >
        {/* {FLOW_FIELDS.map((field) => (
          <NumberField
            key={field.key}
            label={field.label}
            unit={field.unit}
            help={field.help}
            value={hydrology[field.key]}
            onChange={(value) => dispatch({ type: "SET_HYDROLOGY", key: field.key, value })}
          />
        ))} */}
        {noInflow ? (
        <>
        <p className="text-xs text-slate-500">
          No inflow rate was entered, so only the lake&apos;s own values are needed. Enter BOD, TP, or both.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {LAKE_FIELDS.map((field) => (
            <NumberField
              key={field.key}
              id={`field-lake-${field.key}`}
              label={field.label}
              unit={field.unit}
              help={field.help}
              value={hydrology[field.key] ?? ""}
              onChange={(value) => {
                // A value typed here means the pollutant is no longer skipped.
                if (skippedGroups[field.group]) dispatch({ type: "SET_GROUP_SKIPPED", group: field.group, skipped: false });
                dispatch({ type: "SET_HYDROLOGY", key: field.key, value });
              }}
            />
          ))}
        </div>
        </>
        ) : (
        <>
        <p className="text-xs text-slate-500">Enter Cin and Cout for BOD, TP, or both. Skip the one you don&apos;t have.</p>
        <div className="grid grid-cols-2 gap-2">
          {CONCENTRATION_GROUPS.map((group, i) => {
            const isSkipped = skippedGroups[group.id];
            // At least one column has to stay in use.
            const otherSkipped = CONCENTRATION_GROUPS.some((g) => g.id !== group.id && skippedGroups[g.id]);
            const setSkipped = (skipped: boolean) => dispatch({ type: "SET_GROUP_SKIPPED", group: group.id, skipped });
            return (
            <fieldset
              key={group.id}
              className={`min-w-0  rounded-xl border p-2 ${
                isSkipped
                  ? "border-dashed border-slate-300 bg-slate-50"
                  : pairs[i] === "partial"
                    ? "border-amber-400 bg-amber-50"
                    : "border-slate-200 bg-white"
              }`}
            >
              <legend className="px-1 text-xs font-bold text-slate-700">
                {group.title}
                {isSkipped && <span className="ml-1 font-normal text-slate-500">· Skipped</span>}
              </legend>
              {isSkipped ? (
                <div className="flex flex-col items-start gap-2 text-xs text-slate-500">
                  <p>{group.title} values won&apos;t be used.</p>
                  <button type="button" onClick={() => setSkipped(false)} className="font-medium text-blue-700 hover:underline">
                    Enter {group.title} values
                  </button>
                </div>
              ) : (
              <>
              <div className="w-full flex items-end justify-end">
                <button
                type="button"
                onClick={() => setSkipped(true)}
                disabled={otherSkipped}
                title={otherSkipped ? "Fill in at least one of BOD or TP" : undefined}
                className="text-xs font-medium  hover:underline disabled:cursor-not-allowed disabled:text-slate-300 disabled:no-underline border rounded-l text-amber-500 p-1 "
              >
                Skip {group.title}
              </button>

              </div>
              
              {group.fields.map((field) => (
                <NumberField
                  key={field.key}
                  id={`field-${field.key}`}
                  label={field.label}
                  unit={field.unit}
                  help={field.help}
                  value={hydrology[field.key] ?? ""}
                  onChange={(value) => dispatch({ type: "SET_HYDROLOGY", key: field.key, value })}
                />
              ))}
              {pairs[i] === "partial" && (
                <p className="text-xs text-amber-700">Enter both values, or skip {group.title}.</p>
              )}
              
              </>
              )}
            </fieldset>
            );
          })}
        </div>
        </>
        )}
        <NextButton disabled={!hydrologyDone} onClick={() => setOpenSection("plan")} />
      </CollapsibleSection>

      <CollapsibleSection
        step={2}
        title="Plan mode"
        open={openSection === "plan"}
        done={planDone}
        locked={!unlocked.plan}
        lockedHint={noInflow ? "Fill in the lake water quality first" : "Fill in the hydrology first"}
        onToggle={() => toggleSection("plan")}
      >
        <div role="radiogroup" aria-label="Plan mode" className="grid grid-cols-2 gap-3">
          {PLAN_MODES.map(({ mode, label, description, Icon }) => {
            const selected = planMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => dispatch({ type: "SET_PLAN_MODE", mode })}
                className={`flex flex-col items-center gap-2 rounded-xl border-2 bg-white p-3 text-center transition focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  selected ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <Icon aria-hidden size={36} className={selected ? "text-blue-600" : "text-slate-600"} />
                <span className="text-sm font-semibold text-slate-900">{label}</span>
                <span className="text-xs text-slate-500">{description}</span>
              </button>
            );
          })}
        </div>

        {planMode === "budget" && (
          <BudgetPlanFields
            islandsOnly={noInflow}
            plan={state.budgetPlan ?? EMPTY_BUDGET_PLAN}
            onChange={(changes) => dispatch({ type: "SET_BUDGET_PLAN", changes })}
            wetland={wetland}
            onWetlandChange={(changes) => dispatch({ type: "SET_WETLAND", changes })}
          />
        )}
      </CollapsibleSection>
      </div>

      <StepFooter>
        <Button variant="ghost" onClick={() => dispatch({ type: "GO_TO_STEP", step: 2 })}>
          ← Back
        </Button>
        <div className="flex items-center gap-3">
          {!formComplete && (
            <span className="max-w-48 text-right text-xs text-slate-500">
              {!hydrologyDone ? (noInflow ? "Enter Lake BOD or Lake TP" : "Complete the hydrology") : "Complete the plan"}
            </span>
          )}
          <Button variant="primary" disabled={!formComplete} onClick={() => dispatch({ type: "GO_TO_STEP", step: 4 })}>
            Calculate results
          </Button>
        </div>
      </StepFooter>
    </div>
  );
}

/** Moves to the next section once the current one is filled in. */
function NextButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <div className="flex justify-end pt-1">
      <Button variant="secondary" disabled={disabled} onClick={onClick}>
        Next →
      </Button>
    </div>
  );
}

/** Inputs shown under the plan-mode cards when "Budget based" is selected. */
function BudgetPlanFields({
  islandsOnly,
  plan,
  onChange,
  wetland,
  onWetlandChange,
}: {
  /** No inflow: floating islands are the only water intervention. */
  islandsOnly: boolean;
  plan: BudgetPlan;
  onChange: (changes: Partial<BudgetPlan>) => void;
  wetland: WetlandValues;
  onWetlandChange: (changes: Partial<WetlandValues>) => void;
}) {
  // TODO: confirm currency and what SLR stands for.
  const slr = slrBudgetOf(plan);
  const slrInWords = slr === null ? null : rupeesInWords(String(slr));
  return (
    <div className="space-y-3 border-t border-slate-200 pt-3">
      <NumberField
        label="Total capital budget"
        unit="₹"
        help="Total money available for the project: biodiversity enhancement plus shoreline restoration (SLR)."
        value={plan.capitalBudget}
        onChange={(capitalBudget) => onChange({ capitalBudget })}
        note={rupeesInWords(plan.capitalBudget)}
        commas
      />
      <PercentSlider
        label="Allocated for biodiversity enhancement"
        help="Share of the total capital budget set aside for biodiversity enhancement. The rest goes to SLR."
        value={plan.biodiversityPct ?? ""}
        onChange={(biodiversityPct) => onChange({ biodiversityPct })}
      />
      <div className="text-xs">
        <div className="flex items-center gap-1.5">
          <span id="slr-budget-label" className="font-medium text-slate-700">
           Budget to improve water quality
          </span>
          <HelpTip
            id="slr-budget-help"
            label="Budget for SLR"
            text="Calculated automatically: total capital budget minus the biodiversity enhancement share."
          />
        </div>
        <output
          aria-labelledby="slr-budget-label"
          aria-describedby="slr-budget-help"
          className="mt-1 flex rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-700"
        >
          <span className="w-full px-3 py-2 tabular-nums">
            {slr === null ? "—" : slr.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
          </span>
          <span className="flex items-center rounded-r-xl border-l border-slate-200 px-3 text-xs text-slate-500">₹</span>
        </output>
        {slrInWords && <p className="mt-1 text-slate-500">{slrInWords}</p>}
      </div>
      {/* <PercentSlider
        label="Water intervention coverage area"
        help="Share of the lake's water surface that the water intervention may cover."
        value={plan.islandAreaPct}
        onChange={(islandAreaPct) => onChange({ islandAreaPct })}
      /> */}
      <div className="text-xs">
        <p className="font-medium text-slate-700">Type of water intervention</p>
        {islandsOnly && (
          <p className="mt-0.5 text-slate-500">No inflow was entered, so only floating islands are considered.</p>
        )}
        <ImageChoice
          label="Type of water intervention"
          options={islandsOnly ? (["Floating islands"] as const) : WETLAND_TYPES}
          value={islandsOnly ? "Floating islands" : wetland.type}
          // The type picked earlier is kept for if an inflow is entered later.
          onChange={(type) => !islandsOnly && onWetlandChange({ type })}
        />
      </div>
      {!islandsOnly && isConstructedWetland(wetland.type) && (
        <>
          <NumberField
            label="Area available for Constructed Wetland"
            unit="m²"
            help="Land available next to the lake where the constructed wetland can be built."
            value={wetland.availableArea}
            onChange={(availableArea) => onWetlandChange({ availableArea })}
          />
          <NumberField
            label="Feasible depth of Constructed Wetland"
            unit="m"
            help={`Depth of the wetland bed that is feasible at the site, between ${WETLAND_DEPTH_RANGE_M.min} and ${WETLAND_DEPTH_RANGE_M.max} m.`}
            value={wetland.depth}
            onChange={(depth) => onWetlandChange({ depth })}
          />
        </>
      )}
      <div className="text-xs">
        <div className="flex items-center gap-1.5">
          <p className="font-medium text-slate-700">Shoreline condition</p>
          <HelpTip id="shoreline-condition-help" label="Shoreline condition" text="How the lake's edge is (or will be) protected." />
        </div>
        <ImageChoice
          label="Shoreline condition"
          options={SHORELINE_CONDITIONS}
          value={plan.shoreline}
          onChange={(shoreline) => onChange({ shoreline })}
          describedBy="shoreline-condition-help"
        />
      </div>
    </div>
  );
}

/** A 0–100% slider paired with a number box; either one updates the value. */
function PercentSlider(props: { label: string; help: string; value: string; onChange: (value: string) => void }) {
  const { label, help, value, onChange } = props;
  const id = `field-${label.replace(/\W+/g, "-").toLowerCase()}`;
  const numeric = Number(value);
  const sliderValue = value.trim() !== "" && Number.isFinite(numeric) ? Math.min(100, Math.max(0, numeric)) : 0;
  const error = value.trim() === "" || (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100) ? null : "Enter 0 to 100";
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="font-medium text-slate-700">
          {label}
        </label>
        <HelpTip id={`${id}-help`} label={label} text={help} />
      </div>
      <div className="mt-1 flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={sliderValue}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${label} slider`}
          aria-valuetext={`${sliderValue}%`}
          className="h-2 flex-1 cursor-pointer accent-blue-600"
        />
        <div
          className={`flex w-24 shrink-0 rounded-xl border bg-white focus-within:ring-2 ${
            error ? "border-red-400 focus-within:ring-red-200" : "border-slate-300 focus-within:border-blue-500 focus-within:ring-blue-100"
          }`}
        >
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="any"
            value={value}
            placeholder="0"
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : `${id}-help`}
            className="w-full min-w-0 rounded-l-xl px-2 py-2 text-sm tabular-nums focus:outline-none"
          />
          <span className="flex items-center rounded-r-xl border-l border-slate-200 bg-slate-50 px-2 text-slate-500">%</span>
        </div>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function NumberField(props: {
  /** Needed when two fields share a label (e.g. "Cin" under both BOD and TP). */
  id?: string;
  label: string;
  unit: string;
  help: string;
  value: string;
  onChange: (value: string) => void;
  /** Shown below the box while the value is valid. */
  note?: string | null;
  /** Show Indian digit grouping (12,34,567) while typing. onChange still gets the plain number. */
  commas?: boolean;
}) {
  const { label, unit, help, value, onChange, note, commas } = props;
  const id = props.id ?? `field-${label.replace(/\W+/g, "-").toLowerCase()}`;
  const error = hydrologyError(value);
  const handleCommaInput = (input: HTMLInputElement) => {
    const plain = input.value.replace(/[,\s₹]/g, "");
    // Ignore letters, minus signs and so on, as a number box would.
    const accepted = /^\d*\.?\d*$/.test(plain);
    const typedBeforeCaret = input.value.slice(0, input.selectionStart ?? input.value.length).replace(/[^\d.]/g, "").length;
    if (accepted) onChange(plain);
    // Commas shift the text, so put the caret back after the same digit.
    requestAnimationFrame(() => {
      const caret = caretAfter(input.value, typedBeforeCaret);
      input.setSelectionRange(caret, caret);
    });
  };
  return (
    <div className="text-xs">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="font-medium text-slate-700">
          {label}
        </label>
        <HelpTip id={`${id}-help`} label={label} text={help} />
      </div>
      <div
        className={`mt-1 flex rounded-xl border bg-white focus-within:ring-2 ${
          error ? "border-red-400 focus-within:ring-red-200" : "border-slate-300 focus-within:border-blue-500 focus-within:ring-blue-100"
        }`}
      >
        <input
          id={id}
          type={commas ? "text" : "number"}
          inputMode="decimal"
          min={0}
          step="any"
          value={commas ? withIndianCommas(value) : value}
          onChange={(e) => (commas ? handleCommaInput(e.target) : onChange(e.target.value))}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : note ? `${id}-help ${id}-note` : `${id}-help`}
          className="w-full min-w-0 rounded-l-xl px-3 py-2 text-sm tabular-nums focus:outline-none"
        />
        <span className="flex items-center rounded-r-xl border-l border-slate-200 bg-slate-50 px-3 text-slate-500">{unit}</span>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-red-600">
          {error}
        </p>
      )}
      {!error && note && (
        <p id={`${id}-note`} className="mt-1 text-slate-500">
          {note}
        </p>
      )}
    </div>
  );
}

/** A "?" badge that shows help text on hover or keyboard focus. */
function HelpTip({ id, label, text }: { id: string; label: string; text: string }) {
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={id}
        className="flex h-4 w-4 cursor-help items-center justify-center rounded-full bg-slate-800 text-[10px] font-bold text-white focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        ?
      </button>
      {/* Anchored to the left edge so it never spills out of the narrow side panel. */}
      <span
        id={id}
        role="tooltip"
        className="invisible absolute bottom-full left-0 z-20 mb-2 w-56 rounded-lg bg-slate-900 px-3 py-2 text-xs font-normal text-white opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function ParameterInput(props: {
  field: ParameterField;
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const { field, value, error, onChange, onBlur } = props;
  const id = `param-${field.key}`;
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="text-sm font-medium text-slate-700">
          {field.label}
          {field.required ? <span className="text-red-600"> *</span> : <span className="font-normal text-slate-400"> (optional)</span>}
        </label>
        <span className="group relative">
          <button
            type="button"
            aria-label={`About ${field.label}`}
            aria-describedby={`${id}-help`}
            className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600 focus-visible:outline-2 focus-visible:outline-teal-600"
          >
            ?
          </button>
          <span
            id={`${id}-help`}
            role="tooltip"
            className="invisible absolute bottom-full left-1/2 z-10 mb-2 w-56 -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
          >
            {field.help}
          </span>
        </span>
      </div>
      <div
        className={`mt-1 flex rounded-lg border shadow-sm focus-within:ring-2 ${
          error ? "border-red-400 focus-within:ring-red-200" : "border-slate-300 focus-within:border-teal-500 focus-within:ring-teal-200"
        }`}
      >
        <input
          id={id}
          inputMode="decimal"
          value={value}
          placeholder={field.defaultValue !== undefined ? String(field.defaultValue) : undefined}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={Boolean(error)}
          aria-required={field.required}
          aria-describedby={error ? `${id}-error` : `${id}-help`}
          className="w-full min-w-0 rounded-l-lg px-3 py-2 text-sm focus:outline-none"
        />
        <span className="flex items-center rounded-r-lg border-l border-slate-200 bg-slate-50 px-3 text-xs text-slate-500">
          {field.unit}
        </span>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function Summary({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-base font-semibold text-slate-900">{value}</dd>
      {sub && <dd className="text-[11px] text-slate-500">{sub}</dd>}
    </div>
  );
}
