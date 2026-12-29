"use client";

import { createContext, useContext, useReducer, useRef, type ReactNode, type RefObject } from "react";
import type {
  Basemap,
  FeatureKind,
  LakeFeatures,
  LakeMeasurements,
  LakeParameters,
  LocationInfo,
  PlacementResult,
  Ring,
  SelectedFeature,
  Step,
} from "@/lib/types";
import type { TrajectoryKey } from "@/lib/trajectory2";

/** cIn/cOut are total phosphorus (TP); bodIn/bodOut are biochemical oxygen demand (BOD). */
export type HydrologyKey = "qIn" | "qOut" | "cIn" | "cOut" | "bodIn" | "bodOut";
export type HydrologyValues = Record<HydrologyKey, string>;
/** Water-quality measures the user can skip on the Parameters step. */
export type ConcentrationGroup = "bod" | "tp";

/** The trajectories the side panel can show. */
export type TrajectoryView = "water" | "budget";

export type PlanMode = "budget" | "target";

export const SHORELINE_CONDITIONS = [
  "Stone pitching", 
  "Bioengineering", 
  "Stone pitching+Bioengineering"] as const;
export type ShorelineCondition = (typeof SHORELINE_CONDITIONS)[number];

/** Raw inputs for the budget-based plan, kept as typed. */
export interface BudgetPlan {
  /** Total capital budget, ₹. */
  capitalBudget: string;
  /** Share of the capital budget allocated to biodiversity enhancement, 0–100. The rest is the SLR budget. */
  biodiversityPct: string;
  /** Water intervention coverage: share of the lake surface the intervention may cover, 0–100. */
  islandAreaPct: string;
  shoreline: ShorelineCondition | "";
}

export const EMPTY_BUDGET_PLAN: BudgetPlan = { capitalBudget: "", biodiversityPct: "", islandAreaPct: "100", shoreline: "" };

export const INFLOW_TYPES = [
  
  "Primary treated wastewater after screening and sedimenatation",
  'Secondary treated effluent which are in compliant with pollution control board discharge standards',
  "No inflow",
] as const;
export type InflowType = (typeof INFLOW_TYPES)[number];

export const OUTFLOW_TYPES = [
  "Year-round outflow through surface discharge", 
  "Seasonal outflow through surface discharge", 
  "No surface discharge"] as const;


export type OutflowType = (typeof OUTFLOW_TYPES)[number];

/** True once a type with actual flow is picked; only then are inlets/outlets marked on the map. */
export const hasInflow = (type: InflowType | "" | undefined) => !!type && type !== "No inflow";
export const hasOutflow = (type: OutflowType | "" | undefined) => !!type && type !== "No surface discharge";

/** Types of water intervention. All but floating islands are constructed wetlands that need land. */
export const WETLAND_TYPES = [
  "Horizontal subsurface wetland",
  "Vertical subsurface wetland",
  "Free water surface wetland",
  "Floating islands",
] as const;
export type WetlandType = (typeof WETLAND_TYPES)[number];

/** Raw constructed-wetland inputs, kept as typed. */
export interface WetlandValues {
  /** Feasible wetland depth at the site, m (0.4–1.5). */
  depth: string;
  type: WetlandType | "";
  /** Land available next to the lake for the constructed wetland, m². */
  availableArea: string;
}

export const EMPTY_WETLAND: WetlandValues = { depth: "", type: "Horizontal subsurface wetland", availableArea: "" };

export const EMPTY_HYDROLOGY: HydrologyValues = { qIn: "", qOut: "", cIn: "", cOut: "", bodIn: "", bodOut: "" };

export interface LakeState {
  step: Step;
  location: LocationInfo | null;
  features: LakeFeatures;
  /** Previous feature snapshots for "Undo last". */
  history: LakeFeatures[];
  activeTool: FeatureKind | null;
  /** Waiting for a click inside water on the map to detect the lake boundary. */
  detectingLake: boolean;
  /** A just-drawn lake polygon awaiting the user's confirmation. */
  pendingLake: Ring[] | null;
  /** Whether the pending lake came from detection (so "Redraw" detects again). */
  pendingDetected: boolean;
  selected: SelectedFeature | null;
  measurements: LakeMeasurements;
  /** Raw average-depth input (m) from the Mark features step; prefills Parameters. */
  lakeDepth: string;
  /** Type of water entering the lake (one choice for all inlets). */
  inflowType: InflowType | "";
  /** How the lake's outlets behave (one choice for all outlets). */
  outflowType: OutflowType | "";
  /** Dry weather inflow rate in m³/day, as typed (shown unless the inflow type is "No inflow"). */
  dryInflow: string;
  /** Dry weather outflow rate in m³/day, as typed (shown when there is a functional outlet). */
  dryOutflow: string;
  /** Optional lake volume in m³, as typed. */
  lakeVolume: string;
  /** Raw Hydrology inputs from the Parameters step, kept as typed. */
  hydrology: HydrologyValues;
  /** BOD/TP columns the user chose to skip on the Parameters step. */
  skippedGroups: Record<ConcentrationGroup, boolean>;
  /** How the treatment is sized: to fit a budget, or to reach a water-quality target. */
  planMode: PlanMode | null;
  wetland: WetlandValues;
  budgetPlan: BudgetPlan;
  parameters: LakeParameters | null;
  placement: PlacementResult | null;
  /** What-if values typed on the water quality trajectory; empty means "use the planner value". */
  trajectoryOverrides: Partial<Record<TrajectoryKey, string>>;
  /** Which trajectory the side panel shows. */
  trajectoryView: TrajectoryView;
  /** Whether the trajectory side panel is expanded. */
  trajectoryOpen: boolean;
  /** Whether the trajectory panel covers the whole map area (desktop). */
  trajectoryMaximized: boolean;
  basemap: Basemap;
}

export type LakeAction =
  | { type: "GO_TO_STEP"; step: Step }
  | { type: "SET_LOCATION"; location: LocationInfo }
  | { type: "SET_TOOL"; tool: FeatureKind | null }
  | { type: "SET_DETECTING"; detecting: boolean }
  /** Replaces the lake directly (used when reshaping an existing boundary). */
  | { type: "SET_LAKE"; rings: Ring[] }
  /** A newly drawn boundary; it is only applied once confirmed. */
  | { type: "PROPOSE_LAKE"; rings: Ring[]; detected?: boolean }
  | { type: "CONFIRM_LAKE" }
  | { type: "DISCARD_LAKE"; redraw: boolean }
  | { type: "ADD_POINT"; kind: "inlet" | "outlet"; id: string; lng: number; lat: number }
  | { type: "MOVE_POINT"; kind: "inlet" | "outlet"; id: string; lng: number; lat: number }
  | { type: "DELETE_FEATURE"; feature: SelectedFeature }
  | { type: "UNDO" }
  | { type: "CLEAR_ALL" }
  | { type: "SELECT"; feature: SelectedFeature | null }
  | { type: "SET_MEASUREMENTS"; measurements: Partial<LakeMeasurements> }
  | { type: "SET_DEPTH"; depth: string }
  | { type: "SET_INFLOW_TYPE"; value: InflowType | "" }
  | { type: "SET_OUTFLOW_TYPE"; value: OutflowType | "" }
  | { type: "SET_LAKE_INPUT"; key: "dryInflow" | "dryOutflow" | "lakeVolume"; value: string }
  | { type: "SET_HYDROLOGY"; key: HydrologyKey; value: string }
  | { type: "SET_GROUP_SKIPPED"; group: ConcentrationGroup; skipped: boolean }
  | { type: "SET_PLAN_MODE"; mode: PlanMode }
  | { type: "SET_WETLAND"; changes: Partial<WetlandValues> }
  | { type: "SET_BUDGET_PLAN"; changes: Partial<BudgetPlan> }
  | { type: "SET_PARAMETERS"; parameters: LakeParameters }
  | { type: "SET_PLACEMENT"; placement: PlacementResult | null }
  /** A null value removes the override, so the field follows the planner value again. */
  | { type: "SET_TRAJECTORY_OVERRIDE"; key: TrajectoryKey; value: string | null }
  | { type: "SET_TRAJECTORY_OPEN"; open: boolean; view?: TrajectoryView }
  | { type: "SET_TRAJECTORY_MAXIMIZED"; maximized: boolean }
  | { type: "RESET_TRAJECTORY_OVERRIDES" }
  | { type: "SET_BASEMAP"; basemap: Basemap }
  | { type: "RESET" };

const EMPTY_FEATURES: LakeFeatures = { lake: null, inlets: [], outlets: [] };
const MAX_HISTORY = 50;

const initialState: LakeState = {
  step: 1,
  location: null,
  features: EMPTY_FEATURES,
  history: [],
  activeTool: null,
  detectingLake: false,
  pendingLake: null,
  pendingDetected: false,
  selected: null,
  measurements: { areaM2: null, measuredAreaM2: null, farPointIds: [] },
  lakeDepth: "",
  inflowType: "",
  outflowType: "",
  dryInflow: "",
  dryOutflow: "",
  lakeVolume: "",
  hydrology: EMPTY_HYDROLOGY,
  skippedGroups: { bod: false, tp: false },
  planMode: "budget",
  wetland: EMPTY_WETLAND,
  budgetPlan: EMPTY_BUDGET_PLAN,
  parameters: null,
  placement: null,
  trajectoryOverrides: {},
  trajectoryView: "water",
  trajectoryOpen: false,
  trajectoryMaximized: false,
  basemap: "arcgis/imagery",
};

const pointsKey = (kind: "inlet" | "outlet") => (kind === "inlet" ? "inlets" : "outlets");

/** Applies a feature edit, recording the previous state for undo. */
function editFeatures(state: LakeState, features: LakeFeatures): LakeState {
  return {
    ...state,
    features,
    history: [...state.history, state.features].slice(-MAX_HISTORY),
    selected: null,
    placement: null,
  };
}

function reducer(state: LakeState, action: LakeAction): LakeState {
  switch (action.type) {
    case "GO_TO_STEP":
      return { ...state, step: action.step, activeTool: null, detectingLake: false, selected: null, pendingLake: null };
    case "SET_LOCATION":
      return { ...state, location: action.location };
    case "SET_TOOL":
      return { ...state, activeTool: action.tool, detectingLake: false, selected: null, pendingLake: null };
    case "SET_DETECTING":
      // Detection reads water colour, which only the topographic basemap shows clearly.
      return {
        ...state,
        detectingLake: action.detecting,
        activeTool: null,
        selected: null,
        pendingLake: null,
        basemap: action.detecting ? "arcgis/topographic" : state.basemap,
      };
    case "SET_LAKE":
      return editFeatures(state, { ...state.features, lake: action.rings });
    case "PROPOSE_LAKE":
      return {
        ...state,
        activeTool: null,
        detectingLake: false,
        pendingLake: action.rings,
        pendingDetected: Boolean(action.detected),
      };
    case "CONFIRM_LAKE":
      if (!state.pendingLake) return state;
      return {
        ...editFeatures(state, { ...state.features, lake: state.pendingLake }),
        pendingLake: null,
        // Detection switched to topographic; return to imagery for adjusting the boundary.
        basemap: state.pendingDetected ? "arcgis/imagery" : state.basemap,
      };
    case "DISCARD_LAKE":
      return {
        ...state,
        pendingLake: null,
        activeTool: action.redraw && !state.pendingDetected ? "lake" : null,
        detectingLake: action.redraw && state.pendingDetected,
      };
    case "ADD_POINT": {
      const key = pointsKey(action.kind);
      const point = { id: action.id, lng: action.lng, lat: action.lat };
      return editFeatures(state, { ...state.features, [key]: [...state.features[key], point] });
    }
    case "MOVE_POINT": {
      const key = pointsKey(action.kind);
      const moved = state.features[key].map((p) =>
        p.id === action.id ? { ...p, lng: action.lng, lat: action.lat } : p,
      );
      return editFeatures(state, { ...state.features, [key]: moved });
    }
    case "DELETE_FEATURE": {
      const { kind, id } = action.feature;
      if (kind === "lake") return editFeatures(state, { ...state.features, lake: null });
      const key = pointsKey(kind);
      return editFeatures(state, { ...state.features, [key]: state.features[key].filter((p) => p.id !== id) });
    }
    case "UNDO": {
      if (state.history.length === 0) return state;
      return {
        ...state,
        features: state.history[state.history.length - 1],
        history: state.history.slice(0, -1),
        selected: null,
        placement: null,
      };
    }
    case "CLEAR_ALL":
      return {
        ...editFeatures(state, EMPTY_FEATURES),
        inflowType: "",
        outflowType: "",
        dryInflow: "",
        dryOutflow: "",
      };
    case "SELECT":
      return { ...state, selected: action.feature };
    case "SET_MEASUREMENTS":
      return { ...state, measurements: { ...state.measurements, ...action.measurements } };
    case "SET_BUDGET_PLAN":
      return { ...state, budgetPlan: { ...EMPTY_BUDGET_PLAN, ...state.budgetPlan, ...action.changes } };
    case "SET_WETLAND":
      return { ...state, wetland: { ...EMPTY_WETLAND, ...state.wetland, ...action.changes } };
    case "SET_PLAN_MODE":
      return { ...state, planMode: action.mode };
    case "SET_HYDROLOGY":
      return { ...state, hydrology: { ...EMPTY_HYDROLOGY, ...state.hydrology, [action.key]: action.value } };
    case "SET_GROUP_SKIPPED": {
      // Skipping clears the column so stale numbers aren't used later.
      const keys: HydrologyKey[] = action.group === "bod" ? ["bodIn", "bodOut"] : ["cIn", "cOut"];
      const hydrology = { ...EMPTY_HYDROLOGY, ...state.hydrology };
      if (action.skipped) for (const k of keys) hydrology[k] = "";
      return {
        ...state,
        hydrology,
        skippedGroups: { ...(state.skippedGroups ?? { bod: false, tp: false }), [action.group]: action.skipped },
      };
    }
    case "SET_INFLOW_TYPE": {
      const next = { ...state, inflowType: action.value, activeTool: null };
      // No inflow means no inlets, so any marked earlier are removed.
      return hasInflow(action.value) || state.features.inlets.length === 0
        ? next
        : editFeatures(next, { ...state.features, inlets: [] });
    }
    case "SET_OUTFLOW_TYPE": {
      const next = { ...state, outflowType: action.value, activeTool: null };
      return hasOutflow(action.value) || state.features.outlets.length === 0
        ? next
        : editFeatures(next, { ...state.features, outlets: [] });
    }
    case "SET_LAKE_INPUT":
      return { ...state, [action.key]: action.value };
    case "SET_DEPTH":
      return { ...state, lakeDepth: action.depth };
    case "SET_PARAMETERS":
      return { ...state, parameters: action.parameters, placement: null };
    case "SET_PLACEMENT":
      return { ...state, placement: action.placement };
    case "SET_TRAJECTORY_OVERRIDE": {
      const trajectoryOverrides = { ...state.trajectoryOverrides, [action.key]: action.value ?? undefined };
      if (action.value === null) delete trajectoryOverrides[action.key];
      return { ...state, trajectoryOverrides };
    }
    case "SET_TRAJECTORY_OPEN":
      // Closing also restores the panel, so it reopens beside the map.
      return {
        ...state,
        trajectoryOpen: action.open,
        trajectoryView: action.view ?? state.trajectoryView,
        trajectoryMaximized: action.open && state.trajectoryMaximized,
      };
    case "SET_TRAJECTORY_MAXIMIZED":
      return { ...state, trajectoryMaximized: action.maximized };
    case "RESET_TRAJECTORY_OVERRIDES":
      return { ...state, trajectoryOverrides: {} };
    case "SET_BASEMAP":
      return { ...state, basemap: action.basemap };
    case "RESET":
      return { ...initialState, basemap: state.basemap };
  }
}

/** Imperative map helpers, registered by MapView once the view is ready. */
export interface MapHandle {
  zoomToLake(): void;
  zoomToIslands(inletIndex?: number): void;
  /** PNG data URL of the current map view. */
  takeScreenshot(): Promise<string>;
}

interface LakeContextValue {
  state: LakeState;
  dispatch: React.Dispatch<LakeAction>;
  mapHandle: RefObject<MapHandle | null>;
}

const LakeContext = createContext<LakeContextValue | null>(null);

export function LakeProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const mapHandle = useRef<MapHandle | null>(null);
  return <LakeContext.Provider value={{ state, dispatch, mapHandle }}>{children}</LakeContext.Provider>;
}

export function useLake(): LakeContextValue {
  const value = useContext(LakeContext);
  if (!value) throw new Error("useLake must be used inside <LakeProvider>");
  return value;
}

/** Which steps the user may jump to from the stepper. */
export function canVisitStep(state: LakeState, step: Step): boolean {
  const { location, features, parameters } = state;
  // Inlets and outlets are needed only when there is flow through them.
  const mapped =
    features.lake !== null &&
    !!state.inflowType &&
    !!state.outflowType &&
    (!hasInflow(state.inflowType) || features.inlets.length > 0) &&
    (!hasOutflow(state.outflowType) || features.outlets.length > 0);
  switch (step) {
    case 1:
      return true;
    case 2:
      return location !== null || features.lake !== null;
    case 3:
      return mapped;
    case 4:
      return mapped && parameters !== null;
  }
}
