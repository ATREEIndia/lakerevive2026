"use client";

import { INFLOW_TYPES, OUTFLOW_TYPES, hasInflow, hasOutflow, useLake, type InflowType, type OutflowType } from "@/context/LakeContext";
import { POINT_TOLERANCE_M } from "@/lib/constants";
import type { FeatureKind } from "@/lib/types";
import { Alert, Button, Card, CollapsibleSection, StepFooter, StepHeading, formatArea } from "../ui";
import { div, h1 } from "framer-motion/client";
import { useEffect, useRef, useState } from "react";

type SectionId = "lake" | "inlet" | "outlet";

const TOOLS: { kind: FeatureKind; label: string; swatch: string; activeRing: string; description: string }[] = [
  {
    kind: "lake",
    label: " Manually draw Lake boundary",
    swatch: "bg-blue-600/40 border-2 border-blue-700 rounded-sm",
    activeRing: "border-blue-500 ring-blue-100",
    description: "Click around the shoreline, double-click to finish. Redrawing replaces it.",
  },
  {
    kind: "inlet",
    label: "Inlets",
    swatch: "bg-green-600 rounded-full ring-2 ring-white",
    activeRing: "border-green-500 ring-green-100",
    description: "Click to add water entry points.",
  },
  {
    kind: "outlet",
    label: "Outlets",
    swatch: "bg-red-600 rounded-full ring-2 ring-white",
    activeRing: "border-red-500 ring-red-100",
    description: "Click to add water exit points.",
  },
];

export default function MarkFeaturesStep() {
  const { state, dispatch } = useLake();
  const { features, activeTool, detectingLake, selected, measurements, history, pendingLake, lakeDepth } = state;
  const depthValue = Number(lakeDepth);
  const depthEmpty = lakeDepth.trim() === "";
  const depthValid = !depthEmpty && Number.isFinite(depthValue) && depthValue > 0;
  // "Required" only shows once the user has left the field empty; bad numbers show immediately.
  const [depthTouched, setDepthTouched] = useState(false);
  const depthError = depthEmpty ? (depthTouched ? "Required" : null) : depthValid ? null : "Must be greater than 0";

  // Fallbacks cover state carried over by Fast Refresh from before these fields existed.
  const inflowType = state.inflowType ?? "";
  const outflowType = state.outflowType ?? "";
  const dryInflow = state.dryInflow ?? "";
  const dryOutflow = state.dryOutflow ?? "";
  const lakeVolume = state.lakeVolume ?? "";
  // The type is picked first; points and the rate are asked for only when there is flow.
  const hasInflowHere = hasInflow(inflowType);
  const hasOutflowHere = hasOutflow(outflowType);
  const volumeError = numberError(lakeVolume);
  // Volume defaults to area × depth; an empty stored value means "use the default".
  // Uses the area as shown in the area box (2 decimals), so the default matches what the user sees.
  const shownAreaM2 = measurements.areaM2 !== null ? Number(measurements.areaM2.toFixed(2)) : null;
  const defaultVolume =
    shownAreaM2 !== null && shownAreaM2 > 0 && depthValid
      ? String(Math.round(shownAreaM2 * depthValue * 100) / 100)
      : "";
  const volumeEdited = lakeVolume.trim() !== "" && defaultVolume !== "" && Number(lakeVolume) !== Number(defaultVolume);
  // Draft keeps the box editable while focused, so clearing it doesn't snap back to the default mid-typing.
  const [volumeDraft, setVolumeDraft] = useState<string | null>(null);
  const volumeInput = volumeDraft ?? (lakeVolume.trim() !== "" ? lakeVolume : defaultVolume);
  // Dry weather rates are optional: an empty box counts as 0 in the calculations.
  const dryInflowOk = !hasInflowHere || numberError(dryInflow) === null;
  const dryOutflowOk = !hasOutflowHere || numberError(dryOutflow) === null;

  const counts: Record<FeatureKind, number> = {
    lake: features.lake ? 1 : 0,
    inlet: features.inlets.length,
    outlet: features.outlets.length,
  };
  // Picking an inflow/outflow type ends any active drawing, so the next map click doesn't add a point.
  const stopDrawing = () => {
    if (activeTool !== null) dispatch({ type: "SET_TOOL", tool: null });
  };
  const hasAnything =counts.lake + counts.inlet + counts.outlet > 0;

  // Sections unlock in order: lake boundary → inflow/inlets → outflow/outlets.
  const lakeDone = features.lake !== null && pendingLake === null;
  const inletDone = inflowType !== "" && (!hasInflowHere || features.inlets.length > 0) && dryInflowOk;
  const outletDone = outflowType !== "" && (!hasOutflowHere || features.outlets.length > 0) && dryOutflowOk;
  const unlocked: Record<SectionId, boolean> = { lake: true, inlet: lakeDone, outlet: lakeDone && inletDone };
  const firstIncomplete: SectionId = !lakeDone ? "lake" : !inletDone ? "inlet" : "outlet";
  const [openSection, setOpenSection] = useState<SectionId | null>(firstIncomplete);

  // Auto-advance when a section is completed; fall back if an open section becomes locked (e.g. Clear all).
  const prevDone = useRef({ lakeDone, inletDone });
  useEffect(() => {
    const prev = prevDone.current;
    if (!prev.lakeDone && lakeDone) setOpenSection(inletDone ? "outlet" : "inlet");
    // Don't jump away while the user is typing the dry weather inflow; the Next button handles that case.
    else if (!prev.inletDone && inletDone && lakeDone && !hasInflowHere) setOpenSection("outlet");
    else if (openSection && !unlocked[openSection]) setOpenSection(firstIncomplete);
    prevDone.current = { lakeDone, inletDone };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lakeDone, inletDone]);

  const toggleSection = (id: SectionId) => {
    if (!unlocked[id]) return;
    stopDrawing();
    if (detectingLake) dispatch({ type: "SET_DETECTING", detecting: false });
    setOpenSection((cur) => (cur === id ? null : id));
  };

  const sectionFinished: Record<SectionId, boolean> = {
    lake: lakeDone,
    inlet: inletDone,
    outlet: outletDone,
  };
  const collapseFinishedSection = () => {
    if (openSection && lakeDone && inletDone && sectionFinished[openSection]) {
      stopDrawing();
      setOpenSection(null);
    }
  };
  const canContinue =
    features.lake !== null && inletDone && outletDone && depthValid;

  const nameOf = (id: string) => {
    const inlet = features.inlets.findIndex((p) => p.id === id);
    if (inlet >= 0) return `Inlet ${inlet + 1}`;
    return `Outlet ${features.outlets.findIndex((p) => p.id === id) + 1}`;
  };
  const selectedName = selected && (selected.kind === "lake" ? "Lake boundary" : nameOf(selected.id));
  const area = measurements.areaM2 !== null ? formatArea(measurements.areaM2) : null;
  const measuredArea =
    measurements.measuredAreaM2 !== null
      ? `${measurements.measuredAreaM2.toLocaleString(undefined, { maximumFractionDigits: 2 })} m²`
      : null;
  const areaEdited =
    measurements.areaM2 !== null &&
    measurements.measuredAreaM2 !== null &&
    measurements.areaM2.toFixed(2) !== measurements.measuredAreaM2.toFixed(2);
  // Raw text while typing, so partial input like "" or "12." isn't overwritten.
  const [areaDraft, setAreaDraft] = useState<string | null>(null);
  const areaInput = areaDraft ?? (measurements.areaM2 !== null ? String((measurements.areaM2).toFixed(2)) : "");

  return (
    <div>
      <StepHeading title="Mark lake features">
        Pick a tool, then draw on the map. Click an existing feature to select it, then drag to move or reshape it.
      </StepHeading>

      <div className="space-y-2" role="group" aria-label="Drawing tools">

        <CollapsibleSection
          step={1}
          title="Lake Boundary"
          open={openSection === "lake"}
          done={lakeDone}
          locked={false}
          onToggle={() => toggleSection("lake")}
        >
          {pendingLake !== null && (
            <p className="text-xs font-medium text-blue-700">Confirm or redraw the boundary on the map.</p>
          )}
          <button
            type="button"
            aria-pressed={detectingLake}
            onClick={() => dispatch({ type: "SET_DETECTING", detecting: !detectingLake })}
            className={`w-full border-2 shadow rounded-2xl flex gap-2 px-2 items-center  ${detectingLake ? "border-blue-500 bg-blue-100 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300   hover:bg-slate-50 "}`}>
            <span aria-hidden className="text-xl text-blue-500">✦</span>
            <div className="flex flex-col gap-2 p-2 text-xs items-start">
              <span className="block font-medium text-slate-900 ">Detect from map topography</span>
              <span className="block text-slate-500">
                {detectingLake
                  ? "Click inside the lake on the map… click here to stop"
                  : "Click the lake's water to trace its boundary automatically."}
              </span>

            </div>

          </button>

          <p className="w-full text-center text-sm">OR</p>

          <button
            type="button"
            aria-pressed={activeTool === "lake"}
            onClick={() => dispatch({ type: "SET_TOOL", tool: activeTool === 'lake' ? null : 'lake' })}
            className={`w-full border-2 shadow rounded-2xl flex gap-2 px-2 items-center  ${activeTool === 'lake' ? "border-blue-500 bg-blue-100 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300   hover:bg-slate-50 "}`}>
            <span aria-hidden className="bg-blue-600/40 border-2 border-blue-700 rounded-sm w-4 h-4"></span>
            <div className="flex flex-col gap-2 p-2 text-xs items-start">
              <span className="block font-medium text-slate-900 ">Draw Manually</span>
              <span className="block text-xs font-medium text-slate-900 text-start">Click around the shoreline, double-click to finish. Redrawing replaces it.</span>
              {/* <span className={`block text-xs ${awaitingConfirm ? "font-medium text-blue-700" : "text-slate-500"}`}>
                      {awaitingConfirm
                        ? "Confirm or redraw the boundary on the map."
                        : active
                          ? "Drawing… click to stop"
                          : "tool.description"}
                    </span> */}

            </div>

          </button>
        </CollapsibleSection>

        {/* Inlet */}
        <CollapsibleSection
          step={2}
          title="Inflow and Inlets"
          open={openSection === "inlet"}
          done={inletDone}
          locked={!unlocked.inlet}
          lockedHint="Finish the lake boundary first"
          onToggle={() => toggleSection("inlet")}
        >
          <label htmlFor="inflow-type" className="text-xs font-medium text-slate-700">
              Inflow type
            </label>
          <div className={`w-full px-2 border p-2  rounded-xl ${inflowType.length<2?'border-blue-800 border-2 bg-blue-50':'border-gray-500'}`}>

              <select
                id="inflow-type"
                value={inflowType}
                onFocus={stopDrawing}
                onChange={(e) => {
                  const value = e.target.value as InflowType;
                  dispatch({ type: "SET_INFLOW_TYPE", value });
                  // Go straight to marking the inlets when there is inflow.
                  if (hasInflow(value) && features.inlets.length === 0) dispatch({ type: "SET_TOOL", tool: "inlet" });
                  // Nothing to mark without inflow, so move on.
                  if (!hasInflow(value)) setOpenSection("outlet");
                }}
                className="text-xs w-full px-4 ring-0 outline-0 "
              >
                <option value="" disabled>Select inflow type…</option>
                {INFLOW_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          {hasInflowHere && (
          <button
            type="button"
            aria-pressed={activeTool === "inlet"}
            onClick={() => dispatch({ type: "SET_TOOL", tool: activeTool === 'inlet' ? null : 'inlet' })}
            className={`w-full border-2 shadow rounded-2xl flex gap-2 px-2 items-center  ${activeTool === 'inlet' ? "border-blue-500 bg-blue-100 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300   hover:bg-slate-50 "}`}>
            <span aria-hidden className="bg-green-600 rounded-full ring-2 ring-white w-4 h-4"></span>
            <div className="flex flex-col gap-2 p-2 text-xs items-start">
              <span className="block font-bold text-slate-900 ">Inlet</span>
              <span className=" text-xs  text-slate-900 text-start flex-1   ">
                {activeTool === 'inlet' ? "Click the map where water enters. Click here to stop" : "Click to mark where water enters the lake."}
              </span>
            </div>
            <div className=" flex justify-end  flex-1 ">
              <span className="h-6 w-6 bg-gray-100 rounded-full text-xs text-center align-middle flex items-center justify-center">{counts['inlet']}</span>
            </div>

          </button>
          )}
          {counts['inlet'] > 0 && hasInflowHere && (
            <LabelledNumber
              id="dry-inflow"
              label="Dry weather inflow rate (0 if left empty)"
              unit="m³/d"
              value={dryInflow}
              onFocus={stopDrawing}
              onChange={(value) => dispatch({ type: "SET_LAKE_INPUT", key: "dryInflow", value })}
            />
          )}
          {counts['inlet'] > 0 && hasInflowHere && (
            <div className="flex justify-end pt-1">
              <Button variant="secondary" disabled={!inletDone} onClick={() => { stopDrawing(); setOpenSection("outlet"); }}>
                Next →
              </Button>
            </div>
          )}
        </CollapsibleSection>

        {/* Outlet */}
        <CollapsibleSection
          step={3}
          title="Outflow and Outlets"
          open={openSection === "outlet"}
          done={outletDone}
          locked={!unlocked.outlet}
          lockedHint="Finish the inflow section first"
          onToggle={() => toggleSection("outlet")}
        >
          <label htmlFor="outflow-type" className="text-xs font-medium text-slate-700">
              Outflow type
            </label>
          <div className={`w-full px-2 border p-2  rounded-xl ${outflowType === "" ? 'border-blue-800 border-2 bg-blue-50' : 'border-gray-500'}`}>

              <select
                id="outflow-type"
                value={outflowType}
                onFocus={stopDrawing}
                onChange={(e) => {
                  const value = e.target.value as OutflowType;
                  dispatch({ type: "SET_OUTFLOW_TYPE", value });
                  if (hasOutflow(value) && features.outlets.length === 0) dispatch({ type: "SET_TOOL", tool: "outlet" });
                }}
                className="text-xs w-full px-4 ring-0 outline-0 "
              >
                <option value="" disabled>Select outflow type…</option>
                {OUTFLOW_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          {hasOutflowHere && (
          <button
            type="button"
            aria-pressed={activeTool === "outlet"}
            onClick={() => dispatch({ type: "SET_TOOL", tool: activeTool === 'outlet' ? null : 'outlet' })}
            className={`w-full border-2 shadow rounded-2xl flex gap-2 px-2 items-center  ${activeTool === 'outlet' ? "border-blue-500 bg-blue-100 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300   hover:bg-slate-50 "}`}>
            <span aria-hidden className="bg-red-600 rounded-full ring-2 ring-white w-4 h-4"></span>
            <div className="flex flex-col gap-2 p-2 text-xs items-start">
              <span className="block font-bold text-slate-900 ">Outlet</span>
              <span className=" text-xs  text-slate-900 text-start flex-1   ">
                {activeTool === 'outlet' ? "Click the map where water leaves. Click here to stop" : "Click to mark where water leaves the lake."}
              </span>
            </div>
            <div className=" flex justify-end  flex-1 ">
              <span className="h-6 w-6 bg-gray-100 rounded-full text-xs text-center align-middle flex items-center justify-center">{counts['outlet']}</span>
            </div>

          </button>
          )}
          {counts['outlet'] > 0 && hasOutflowHere && (
            <LabelledNumber
              id="dry-outflow"
              label="Dry weather outflow rate (0 if left empty)"
              unit="m³/d"
              value={dryOutflow}
              onFocus={stopDrawing}
              onChange={(value) => dispatch({ type: "SET_LAKE_INPUT", key: "dryOutflow", value })}
            />
          )}
        </CollapsibleSection>

        {TOOLS.map((tool) => {
          const active = activeTool === tool.kind;
          const awaitingConfirm = tool.kind === "lake" && pendingLake !== null;
          return (
            <div key={tool.kind} className="space-y-2 hidden">

              <div className="p-2 border-2 border-gray-200 rounded-2xl space-y-1">
                {tool.kind === "lake" && (

                  <div>
                    <h1 className="text-sm font-semibold my-2">Lake Boundary</h1>


                    <button
                      type="button"
                      aria-pressed={detectingLake}
                      onClick={() => dispatch({ type: "SET_DETECTING", detecting: !detectingLake })}
                      className={` flex w-full bg-white items-center gap-2 rounded-lg border  px-3 py-2 text-left text-xs ring-blue-600 transition focus-visible:outline-2 focus-visible:outline-teal-600 ${detectingLake ? "border-blue-500 ring-1 ring-blue-100" : "border-slate-200 hover:border-slate-300   hover:bg-slate-50 mt-3"
                        }`}
                    >
                      <span aria-hidden className="text-xl text-blue-500">✦</span>
                      <span className="">
                        <span className="block font-medium text-slate-900 ">Detect from map topography</span>
                        <span className="block text-slate-500">
                          {detectingLake
                            ? "Click inside the lake on the map… click here to stop"
                            : "Click the lake's water to trace its boundary automatically."}
                        </span>
                      </span>
                    </button>
                    <p className="w-full text-center mt-2">or</p>
                  </div>
                )}

                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => dispatch({ type: "SET_TOOL", tool: active ? null : tool.kind })}
                  className={`flex w-full items-center gap-3 rounded-xl  bg-white px-3 py-3 text-left transition focus-visible:outline-2 focus-visible:outline-teal-600 ${active ? `${tool.activeRing} ring-4` : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                >
                  <span aria-hidden className={`h-4 w-4 shrink-0 ${tool.swatch}`} />
                  <span className="flex-1">
                    <span className="block text-xs font-medium text-slate-900">{tool.label}</span>
                    <span className={`block text-xs ${awaitingConfirm ? "font-medium text-blue-700" : "text-slate-500"}`}>
                      {awaitingConfirm
                        ? "Confirm or redraw the boundary on the map."
                        : active
                          ? "Drawing… click to stop"
                          : tool.description}
                    </span>
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                    {counts[tool.kind]}
                  </span>
                </button>
              </div>

            </div>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {/* <Button variant="secondary" disabled={history.length === 0} onClick={() => dispatch({ type: "UNDO" })}>
          ↶ Undo last
        </Button> */}
        <Button variant="danger" disabled={!hasAnything} onClick={() => dispatch({ type: "CLEAR_ALL" })}>
          Clear all
        </Button>
      </div>

      {selected && selectedName && (
        <Card className="mt-4 flex items-center justify-between gap-3 py-3">
          <p className="text-sm text-slate-700">
            Selected: <span className="font-medium text-slate-900">{selectedName}</span>
            <span className="block text-xs text-slate-500">Drag on the map to move. Press Delete to remove.</span>
          </p>
          <Button variant="danger" onClick={() => dispatch({ type: "DELETE_FEATURE", feature: selected })}>
            Delete
          </Button>
        </Card>
      )}

      {/* Moving on to area/depth/volume folds away the section the user just finished. */}
      <div onFocusCapture={collapseFinishedSection}>
      <Card className="mt-4">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="lake-area" className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Lake area
          </label>
          {areaEdited && (
            <button
              type="button"
              onClick={() => dispatch({ type: "SET_MEASUREMENTS", measurements: { areaM2: measurements.measuredAreaM2 } })}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset to map value
            </button>
          )}
        </div>
        {area ? (
          <div className="mt-1">
            <div className="flex items-baseline gap-2">
              <input
                id="lake-area"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={areaInput}
                onChange={(e) => {
                  setAreaDraft(e.target.value);
                  const value = Number(e.target.value);
                  if (e.target.value.trim() !== "" && Number.isFinite(value) && value > 0) {
                    dispatch({ type: "SET_MEASUREMENTS", measurements: { areaM2: value } });
                  }
                }}
                onBlur={() => setAreaDraft(null)}
                className="w-full min-w-0 rounded-lg border border-slate-300 px-2 py-1 text-2xl font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none"
              />
              <span className="text-2xl font-semibold text-slate-900">m²</span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {area.hectares}
              {areaEdited && measuredArea && <> · edited (map: {measuredArea})</>}
            </p>
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-500">
            {features.lake ? "Calculating…" : "Draw the lake boundary to see its area."}
          </p>
        )}
        <div className="mt-6"></div>

        <label htmlFor="lake-depth" className="text-xs font-medium tracking-wide  text-slate-500 uppercase ">
          Average lake depth <span className="text-red-600">*</span>
        </label>
        <div className=" flex items-baseline gap-2 mt-1">
          <input
            id="lake-depth"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            placeholder="e.g. 2.5"
            value={lakeDepth}
            onChange={(e) => dispatch({ type: "SET_DEPTH", depth: e.target.value })}
            onBlur={() => setDepthTouched(true)}
            required
            aria-required
            aria-invalid={depthError !== null}
            aria-describedby={depthError ? "lake-depth-error" : undefined}
            className={`w-full min-w-0 rounded-lg border px-2 py-1 text-2xl font-semibold text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
              depthError ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-blue-500 focus:ring-blue-100"
            }`}
          />
          <span className="text-2xl font-semibold text-slate-900">m</span>
        </div>
        

        <div className="mt-6"></div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="lake-volume" className="text-xs font-medium tracking-wide text-slate-500 uppercase">
            Volume of the lake <span className="font-normal normal-case text-slate-400">(optional)</span>
          </label>
          {volumeEdited && (
            <button
              type="button"
              onClick={() => dispatch({ type: "SET_LAKE_INPUT", key: "lakeVolume", value: "" })}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Reset to area × depth
            </button>
          )}
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <input
            id="lake-volume"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={volumeInput}
            onChange={(e) => {
              setVolumeDraft(e.target.value);
              dispatch({ type: "SET_LAKE_INPUT", key: "lakeVolume", value: e.target.value });
            }}
            onBlur={() => setVolumeDraft(null)}
            aria-invalid={volumeError !== null}
            aria-describedby={volumeError ? "lake-volume-error" : undefined}
            className={`w-full min-w-0 rounded-lg border px-2 py-1 text-2xl font-semibold text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
              volumeError ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-blue-500 focus:ring-blue-100"
            }`}
          />
          <span className="text-2xl font-semibold text-slate-900">m³</span>
        </div>
        {volumeError && (
          <p id="lake-volume-error" className="mt-1 text-xs text-red-600">{volumeError}</p>
        )}
        {!volumeError && (
          <p className="mt-1 text-sm text-slate-500">
            {defaultVolume === ""
              ? "Defaults to lake area × average depth."
              : volumeEdited
                ? `Edited (area × depth: ${Number(defaultVolume).toLocaleString()} m³)`
                : "Lake area × average depth."}
          </p>
        )}
      </Card>
      </div>

      {/* <Card className="mt-4">
        <label htmlFor="lake-depth" className="text-xs font-medium tracking-wide text-slate-500 uppercase">
          Average lake depth <span className="text-red-600">*</span>
        </label>
        <div className="mt-1 flex items-baseline gap-2">
          <input
            id="lake-depth"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            placeholder="e.g. 2.5"
            value={lakeDepth}
            onChange={(e) => dispatch({ type: "SET_DEPTH", depth: e.target.value })}
            onBlur={() => setDepthTouched(true)}
            required
            aria-required
            aria-invalid={depthError !== null}
            aria-describedby={depthError ? "lake-depth-error" : undefined}
            className={`w-full min-w-0 rounded-lg border px-2 py-1 text-2xl font-semibold text-slate-900 tabular-nums focus:ring-2 focus:outline-none ${
              depthError ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-blue-500 focus:ring-blue-100"
            }`}
          />
          <span className="text-2xl font-semibold text-slate-900">m</span>
        </div>
        {depthError ? (
          <p id="lake-depth-error" className="mt-1 text-xs text-red-600">{depthError}</p>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Mean water depth across the lake, used to estimate volume.</p>
        )}
      </Card> */}

      {measurements.farPointIds.length > 0 && (
        <div className="mt-4">
          <Alert tone="warning">
            {measurements.farPointIds.map(nameOf).join(", ")}{" "}
            {measurements.farPointIds.length === 1 ? "is" : "are"} more than {POINT_TOLERANCE_M} m from the lake
            boundary. Check that {measurements.farPointIds.length === 1 ? "it is" : "they are"} placed correctly.
          </Alert>
        </div>
      )}

      <StepFooter>
        <Button variant="ghost" onClick={() => dispatch({ type: "GO_TO_STEP", step: 1 })}>
          ← Back
        </Button>
        <div className="flex items-center gap-3">
          {!canContinue && (
            <span className="text-xs text-slate-500">
              {!features.lake
                ? "Draw the lake boundary"
                : inflowType === ""
                  ? "Select the inflow type"
                  : hasInflowHere && features.inlets.length === 0
                    ? "Mark at least one inlet"
                    : !dryInflowOk
                      ? "Check the dry weather inflow rate"
                      : outflowType === ""
                        ? "Select the outflow type"
                        : hasOutflowHere && features.outlets.length === 0
                          ? "Mark at least one outlet"
                          : !dryOutflowOk
                            ? "Check the dry weather outflow rate"
                            : "Enter the lake depth"}
            </span>
          )}
          <Button variant="primary" disabled={!canContinue} onClick={() => dispatch({ type: "GO_TO_STEP", step: 3 })}>
            Continue
          </Button>
        </div>
      </StepFooter>
    </div>
  );
}

/** Returns an error for a non-empty value that isn't a number ≥ 0. */
function numberError(raw: string): string | null {
  if (raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return "Enter a number";
  if (value < 0) return "Must be 0 or more";
  return null;
}

/** A small labelled number input with a unit suffix, used inside the inlet/outlet sections. */
function LabelledNumber(props: {
  id: string;
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
}) {
  const { id, label, unit, value, onChange, onFocus } = props;
  const error = numberError(value);
  return (
    <div className="text-xs">
      <label htmlFor={id} className="font-medium text-slate-700">
        {label}
      </label>
      <div
        className={`mt-1 flex rounded-xl border bg-white focus-within:ring-2 ${
          error ? "border-red-400 focus-within:ring-red-200" : "border-gray-500 focus-within:border-blue-500 focus-within:ring-blue-100"
        }`}
      >
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={value}
          onFocus={onFocus}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          className="w-full min-w-0 rounded-l-xl px-3 py-2 text-sm tabular-nums focus:outline-none"
        />
        <span className="flex items-center rounded-r-xl border-l border-slate-200 bg-slate-50 px-3 text-slate-500">{unit}</span>
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
