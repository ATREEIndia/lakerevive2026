// The treatment formulas. The app's results page uses these (through calculateTreatment
// in calculations.ts), so edits here show up in the app.
// To test with the dummy inputs: npx tsx watch lib/calculations2.run.ts

import type { LakeState } from "@/context/LakeContext";
import { collectPlannerInputs, lakeSelfAssimilation, type PlannerInputs } from "@/lib/calculations";

// Dummy inputs, used when testCalculations() is called without a state. Edit freely.
const DUMMY_INPUTS: PlannerInputs = {
    areaM2: 509448.47974,
    measuredAreaM2: 509448.47974,
    depthM: 3,
    volumeM3: 84000, // area × depth; update it if you change either
    inletCount: 1,
    outletCount: 1,
    inflowType: 'Primary treated wastewater after screening and sedimenatation',
    outflowType: 'Seasonal outflow through surface discharge',
    qIn: 0,
    qOut: 0,
    tpIn: 12,
    tpOut: 5,
    bodIn: 50,
    bodOut: 20,
    lakeBod: 30, // used only when qIn is 0
    lakeTp: 2, // used only when qIn is 0
    wetlandType: "Floating islands",
    wetlandDepthM: 1,
    cwAvailableAreaM2: 1500,
    planMode: "budget",
    budget: {
        capital: 10000000,
        slr: 8000000, // capital minus the biodiversity share below
        islandAreaPct: 5,
        shoreline: "Stone pitching",
    },
};
const DUMMY_BIODIVERSITY_PCT = 20;

export const TARGET_TP = 0.8;
export const TARGET_BOD = 3;
export const TP_RECOVERY_RATE_INR_PER_KG_YR = 1500;
export const FI_TP_RATE_G_PER_M2_DAY = 0.43;
export const FI_BOD_RATE_G_PER_M2_DAY = 1;
export const bodBg = 5; // background BOD, mg/L
export const tpBg = 0.02; // background TP, mg/L

/** With a state: uses the real app inputs. Without: uses the dummy inputs above. */
export function testCalculations(state?: LakeState) {
    return state
        ? runCalculations(collectPlannerInputs(state), Number(state.budgetPlan.biodiversityPct) || 0)
        : runCalculations(DUMMY_INPUTS, DUMMY_BIODIVERSITY_PCT);
}

/** biodiversityPct: share of the capital budget for biodiversity, 0–100 %. */
export function runCalculations(inputs: PlannerInputs, biodiversityPct: number) {
    const {
        // Step 2: Mark lake features
        areaM2, // lake area, m²
        measuredAreaM2, // area measured from the drawn boundary, m² (or null)
        depthM, // average lake depth, m
        volumeM3, // lake volume, m³ (entered, else area × depth)
        inletCount,
        outletCount,
        inflowType, // or null
        outflowType, // or null
        qIn, // dry weather inflow, m³/day
        qOut, // dry weather outflow, m³/day

        // Step 3: Water quality, mg/L (0 when empty or skipped)
        tpIn,
        tpOut,
        bodIn,
        bodOut,
        lakeBod, // lake BOD, entered only when there is no inflow (else 0)
        lakeTp, // lake TP, entered only when there is no inflow (else 0)

        // Step 3: Water intervention
        wetlandType, // or null
        wetlandDepthM, // m (null for floating islands)
        cwAvailableAreaM2, // land available for the wetland, m²

        // Step 3: Plan
        planMode, // "budget" | "target"
        budget,
    } = inputs;

    const {
        capital, // total capital budget, ₹ (or null)
        slr, // capital minus the biodiversity share, ₹ (or null)
        islandAreaPct, // water intervention coverage, 0–100 % (or null)
        shoreline, // or null
    } = budget;

    // calculations below and return what want to check.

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

 const PERCOLATION_MM_PER_DAY = 12;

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
            const required_load_in_healthy_lake_BOD=load_in_lake_BOD *TARGET_CLASS_B_CONC /1000
            const removal_required_BOD=load_in_lake_BOD- required_load_in_healthy_lake_BOD
            const removal_perDay_BOD=removal_required_BOD / HRT
            const fiArea_BOD=removal_perDay_BOD/REMOVAL_PER_BOD_sqm

           

            return {
                volumeL, percolation_lost, outflow, HRT,
                REMOVAL_PER_TP_sqm, TARGET_SECHI_CONC, load_in_lake_TP, required_load_in_healthy_lake_TP,
                removal_required_TP, removal_perDay_TP, fiArea_TP,
                REMOVAL_PER_BOD_sqm, TARGET_CLASS_B_CONC, load_in_lake_BOD, required_load_in_healthy_lake_BOD,
                removal_required_BOD, removal_perDay_BOD, fiArea_BOD,
                fiArea: Math.max(fiArea_BOD,fiArea_TP), // the area used: the larger of the two
            }
        }

        





    return {
        fiArea_without_Qin:fiArea_without_Qin()
    };
}
