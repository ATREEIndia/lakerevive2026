"use client";

import { useEffect, useState } from "react";
import { useLake, type TrajectoryView } from "@/context/LakeContext";
import { calculateTreatment, collectPlannerInputs } from "@/lib/calculations";
import { distributeIslands, type IslandResult } from "@/lib/islandSizing";
import { Alert, Button, CardTitle, CollapsibleCard, StepHeading } from "../ui";
import TreatmentResults from "./TreatmentResults";
import { TrendIcon } from "../TrajectoryChart";

export default function ResultsStep() {
  const { state, dispatch, mapHandle } = useLake();
  const { features, measurements, placement } = state;
  const [placementError, setPlacementError] = useState<string | null>(null);
  const [imageState, setImageState] = useState<"idle" | "busy" | "error">("idle");

  const outcome = calculateTreatment(collectPlannerInputs(state));
  const treatment = outcome.ok ? outcome.result : null;

  const trajectories: { view: TrajectoryView; label: string }[] = [];
  if (treatment) trajectories.push({ view: "water", label: "Water quality trajectory" });
  if (treatment && treatment.budget !== null) trajectories.push({ view: "budget", label: "Budget trajectory" });

  // Islands go on the map only when the model needs some and they fit the
  // coverage limit (nbsPossible is null when no limit was given).
  const islandsPossible = treatment !== null && treatment.fiCount > 0 && treatment.nbsPossible !== false;
  // Without inflow there are no inlets, so the islands go in one group in the middle of the lake.
  const noInlets = features.inlets.length === 0;
  const islands: IslandResult | null =
    islandsPossible && treatment
      ? {
          totalIslands: treatment.fiCount,
          islandsPerInlet: noInlets ? [treatment.fiCount] : distributeIslands(treatment.fiCount, features.inlets.length),
          coverageM2: treatment.fiArea,
          coveragePercent: treatment.fiAreaPct,
          notes: [],
        }
      : null;

  // Re-place islands whenever the lake, the inlets or the island counts change.
  // Parameter edits don't reset the placement in the reducer, so this effect
  // always recomputes rather than waiting for placement to be cleared.
  const lake = features.lake;
  const inlets = features.inlets;
  const perInletKey = islands?.islandsPerInlet.join(",") ?? "";
  useEffect(() => {
    if (!lake || !perInletKey) {
      dispatch({ type: "SET_PLACEMENT", placement: null });
      return;
    }
    let stale = false;
    import("@/lib/placement")
      .then(({ placeIslands }) => {
        const next = placeIslands(lake, inlets, perInletKey.split(",").map(Number));
        if (!stale) {
          setPlacementError(null);
          dispatch({ type: "SET_PLACEMENT", placement: next });
        }
      })
      .catch(() => !stale && setPlacementError("Could not place islands on the map."));
    return () => {
      stale = true;
    };
  }, [lake, inlets, perInletKey, dispatch]);

  const unplacedTotal = placement?.unplacedPerInlet.reduce((a, b) => a + b, 0) ?? 0;

  const exportImage = async () => {
    const map = mapHandle.current;
    if (!map || !islands || measurements.areaM2 === null) return;
    setImageState("busy");
    try {
      const [{ buildPlanImage }, screenshot] = await Promise.all([import("@/lib/planImage"), map.takeScreenshot()]);
      const blob = await buildPlanImage(screenshot, {
        result: islands,
        areaM2: measurements.areaM2,
        inletCount: features.inlets.length,
        outletCount: features.outlets.length,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ATREE-LakeRevive-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      URL.revokeObjectURL(url);
      setImageState("idle");
    } catch {
      setImageState("error");
    }
  };

  const startOver = () => {
    if (window.confirm("Start over? This clears the lake, features and parameters.")) dispatch({ type: "RESET" });
  };

  return (
    <div>
      <StepHeading title="Treatment plan" />

      <TreatmentResults />

      {trajectories.map(({ view, label }) => {
        const open = state.trajectoryOpen && state.trajectoryView === view;
        return (
        <Button
          key={view}
          variant="secondary"
          className="mt-4 w-full justify-between"
          aria-expanded={open}
          onClick={() => dispatch({ type: "SET_TRAJECTORY_OPEN", open: !open, view })}
        >
          <span className="flex items-center gap-2">
            <TrendIcon />
            {label}
          </span>
          <span className="text-xs text-slate-500">{open ? "Hide" : "Show"} →</span>
        </Button>
        );
      })}

      {treatment && !islandsPossible && (
        <div className="mt-4">
          <Alert tone="info">
            {treatment.fiCount === 0
              ? "No floating islands are needed, so none are shown on the map."
              : "The floating islands exceed the allowed share of the lake, so they are not shown on the map."}
          </Alert>
        </div>
      )}

      {islands && (
        <>
          <CollapsibleCard className="mt-4" header={<CardTitle>{noInlets ? "Islands on the map" : "Islands per inlet"}</CardTitle>}>
            <table className="w-full text-sm">
              <caption className="sr-only">{noInlets ? "Islands on the map" : "Islands per inlet"}</caption>
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                  <th scope="col" className="px-4 py-2 font-medium">{noInlets ? "Location" : "Inlet"}</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Assigned</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Placed</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Map</span></th>
                </tr>
              </thead>
              <tbody>
                {islands.islandsPerInlet.map((count, i) => {
                  const unplaced = placement?.unplacedPerInlet[i];
                  const placed = unplaced === undefined ? null : count - unplaced;
                  return (
                    <tr key={features.inlets[i]?.id ?? i} className="border-b border-slate-50 last:border-0">
                      <th scope="row" className="px-4 py-2 text-left font-medium text-slate-800">
                        {noInlets ? (
                          "Middle of the lake"
                        ) : (
                          <>
                            <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full bg-green-600" aria-hidden />
                            Inlet {i + 1}
                          </>
                        )}
                      </th>
                      <td className="px-4 py-2 text-right tabular-nums">{count.toLocaleString()}</td>
                      <td className={`px-4 py-2 text-right tabular-nums ${placed !== null && placed < count ? "text-amber-700" : ""}`}>
                        {placed?.toLocaleString() ?? "…"}
                      </td>
                      <td className="px-2 py-1 text-right">
                        <Button
                          variant="ghost"
                          className="px-2 py-1 text-xs"
                          disabled={!placed}
                          onClick={() => mapHandle.current?.zoomToIslands(i)}
                          aria-label={noInlets ? "Zoom to islands" : `Zoom to islands for inlet ${i + 1}`}
                        >
                          Zoom
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CollapsibleCard>

          <div className="mt-3 space-y-2">
            {!placement && !placementError && <Alert tone="info">Placing islands on the map…</Alert>}
            {placementError && <Alert tone="error">{placementError}</Alert>}
            {imageState === "error" && <Alert tone="error">Could not create the map image. Please try again.</Alert>}
            {unplacedTotal > 0 && (
              <Alert tone="warning">
                {unplacedTotal.toLocaleString()} island{unplacedTotal === 1 ? "" : "s"} could not fit inside the lake
                {noInlets
                  ? ". Consider redrawing the boundary."
                  : " near their inlet. Consider redrawing the boundary or adjusting the inlets."}
              </Alert>
            )}
            {placement && placement.islands.length > 0 && (
              <p className="text-xs text-slate-500">Click an island on the map to see its details.</p>
            )}
          </div>
        </>
      )}

      <div className="mt-6 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
        <Button onClick={() => dispatch({ type: "GO_TO_STEP", step: 3 })}>Edit parameters</Button>
        <Button onClick={() => dispatch({ type: "GO_TO_STEP", step: 2 })}>Edit map</Button>
        <Button variant="ghost" onClick={startOver}>
          Start over
        </Button>
        {islands && (
          <Button
            variant="primary"
            className="col-span-2"
            onClick={exportImage}
            disabled={!placement || imageState === "busy"}
          >
            {imageState === "busy" ? "Preparing image…" : "⤓ Download map image (PNG)"}
          </Button>
        )}
      </div>
    </div>
  );
}
