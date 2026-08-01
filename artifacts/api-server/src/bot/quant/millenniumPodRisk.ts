/**
 * MILLENNIUM POD RISK ALLOCATION (USA — Quant Hunt #26)
 * Millennium Management — $70B+ AUM, multi-manager pod platform.
 * 
 * Core: Algorithmic risk allocation with hard drawdown triggers:
 * - 5% drawdown from allocated capital → 50% capital reduction
 * - 7.5% drawdown → pod terminated (capital fully withdrawn)
 * - Risk budget dynamically reallocated to winning pods
 * - Correlation-aware: reduce allocation to correlated pods
 * 
 * Formula: alloc_i = base_alloc_i × max(0, 1 - (DD_i / DD_limit)²)
 * Reallocation: freed capital → pods with highest IC × available risk
 * 
 * Key insight: This is the risk management LAYER that sits above all pods.
 */
import { logger } from "../../lib/logger";

export interface PodRiskState {
  podId: string;
  currentDrawdown: number;   // current DD from peak
  baseAllocation: number;    // base capital fraction (0-1)
  currentIC: number;          // rolling information coefficient
  currentSharpe: number;     // rolling Sharpe ratio
  correlation: number;        // avg correlation with other pods
}

export interface MillenniumSignal {
  action: "INCREASE" | "HOLD" | "REDUCE" | "TERMINATE";
  strength: number;
  podActions: Array<{
    podId: string;
    newAllocation: number;
    action: string;
    drawdownPct: number;
    riskMultiplier: number;
  }>;
  totalRiskDeployed: number;
  freedCapital: number;
  ts: number;
}

const DD_50_CUT = 0.05;  // 5% DD → 50% capital cut
const DD_TERMINATE = 0.075; // 7.5% DD → terminate

export function computeMillenniumRisk(
  pods: PodRiskState[],
): MillenniumSignal {
  let freedCapital = 0;
  const podActions = pods.map(pod => {
    let riskMultiplier: number;
    let action: string;
    let newAllocation: number;

    if (pod.currentDrawdown >= DD_TERMINATE) {
      riskMultiplier = 0;
      action = "TERMINATE";
      newAllocation = 0;
      freedCapital += pod.baseAllocation;
    } else if (pod.currentDrawdown >= DD_50_CUT) {
      // Convex reduction: h(DD) = max(0, 1 - (DD/DD_limit)²)
      riskMultiplier = Math.max(0, 1 - (pod.currentDrawdown / DD_TERMINATE) ** 2);
      action = "REDUCE";
      newAllocation = pod.baseAllocation * riskMultiplier;
      freedCapital += pod.baseAllocation * (1 - riskMultiplier);
    } else {
      // No DD issue: adjust by IC × Sharpe × (1 - correlation)
      riskMultiplier = Math.max(0.5, Math.min(1.5,
        (1 + pod.currentIC * 0.5) * Math.max(0.5, pod.currentSharpe / 2) * (1 - pod.correlation * 0.5)
      ));
      action = riskMultiplier > 1.1 ? "INCREASE" : "HOLD";
      newAllocation = pod.baseAllocation * riskMultiplier;
    }

    return {
      podId: pod.podId,
      newAllocation,
      action,
      drawdownPct: pod.currentDrawdown * 100,
      riskMultiplier,
    };
  });

  // Reallocation: distribute freed capital to best performers
  if (freedCapital > 0) {
    const survivors = podActions.filter(a => a.action !== "TERMINATE" && a.action !== "REDUCE");
    if (survivors.length > 0) {
      const bestIC = Math.max(...survivors.map(s => {
        const pod = pods.find(p => p.podId === s.podId);
        return pod?.currentIC ?? 0;
      }));
      for (const action of podActions) {
        if (action.action !== "TERMINATE" && action.action !== "REDUCE") {
          const pod = pods.find(p => p.podId === action.podId);
          const icShare = bestIC > 0 ? (pod?.currentIC ?? 0) / bestIC : 1 / survivors.length;
          action.newAllocation += freedCapital * icShare;
        }
      }
    }
  }

  const totalRiskDeployed = podActions.reduce((s, a) => s + a.newAllocation, 0);

  // Overall signal
  const activePods = podActions.filter(a => a.action !== "TERMINATE").length;
  const action: "INCREASE" | "HOLD" | "REDUCE" | "TERMINATE" =
    freedCapital > 0.1 ? "INCREASE" :
    totalRiskDeployed < 0.5 ? "REDUCE" :
    activePods > 0 ? "HOLD" : "TERMINATE";
  const strength = Math.min(1, totalRiskDeployed);

  logger.debug({ totalRiskDeployed, freedCapital, activePods }, "[millenniumRisk] signal");
  return {
    action, strength, podActions, totalRiskDeployed, freedCapital, ts: Date.now(),
  };
}
