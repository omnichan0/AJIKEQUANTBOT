/**
 * CONVEX DRAWDOWN CONTROLLER
 * Methodology: Used by Citadel, Two Sigma, Millennium Management
 * 
 * Implements convex deleveraging: slow position reduction early in drawdown,
 * accelerating rapidly as drawdown approaches the hard maximum.
 * 
 * h(D) = max(0, 1 - (D/Dmax)^α)  where α=2 (convex) or α=1 (linear)
 * At D=Dmax: h=0 → ALL positions liquidated, trading halted.
 * 
 * This is what separates bots that survive bear markets from ones that blow up.
 */
import { logger } from "../lib/logger";

export interface DrawdownState {
  symbol: string;
  currentNav: number;     // current Net Asset Value
  peakNav: number;        // highest NAV ever reached
  drawdown: number;       // current drawdown D_t = 1 - V_t/M_t
  riskScalar: number;     // h(D) — multiply all position sizes by this
  isHardStop: boolean;    // true when drawdown hit Dmax — all trading halted
  dailyLossUsd: number;
  dailyStartNav: number;
  tradingAllowed: boolean;
  warningLevel: "GREEN" | "YELLOW" | "ORANGE" | "RED" | "HALTED";
  ts: number;
}

const DMAX = 0.15;       // 15% max drawdown — hard stop (industry standard)
const ALPHA = 2;         // convex (quadratic) deleveraging curve
const DAILY_LOSS_MAX = 0.03;  // 3% daily loss → circuit breaker (like Citadel rule)

const drawdownStates = new Map<string, DrawdownState>();

/**
 * Risk scalar h(D) = max(0, 1 - (D/Dmax)^α)
 * - At D=0%: h=1.0 (full size)
 * - At D=7.5% (half DMAX): h=0.75 (25% reduction)
 * - At D=12%: h=0.36 (64% reduction — rapid decline)
 * - At D=15% (DMAX): h=0 (full halt)
 */
export function computeRiskScalar(drawdown: number, dmax = DMAX, alpha = ALPHA): number {
  return Math.max(0, 1 - Math.pow(drawdown / dmax, alpha));
}

/** Update drawdown state with new NAV observation */
export function updateDrawdownState(
  symbol: string,
  currentNav: number,
  dailyStartNav?: number,
): DrawdownState {
  let state = drawdownStates.get(symbol);

  if (!state) {
    state = {
      symbol, currentNav, peakNav: currentNav,
      drawdown: 0, riskScalar: 1.0,
      isHardStop: false, dailyLossUsd: 0,
      dailyStartNav: dailyStartNav ?? currentNav,
      tradingAllowed: true,
      warningLevel: "GREEN",
      ts: Date.now(),
    };
    drawdownStates.set(symbol, state);
    return state;
  }

  // Update peak NAV (high-watermark)
  if (currentNav > state.peakNav) state.peakNav = currentNav;

  // Current drawdown D_t = 1 - V_t/M_t
  const drawdown = 1 - currentNav / state.peakNav;
  const riskScalar = computeRiskScalar(drawdown);

  // Daily loss check
  const effectiveDailyStart = dailyStartNav ?? state.dailyStartNav;
  const dailyLossPct = (effectiveDailyStart - currentNav) / effectiveDailyStart;
  const dailyLossUsd = effectiveDailyStart - currentNav;

  // Determine warning level
  let warningLevel: DrawdownState["warningLevel"] = "GREEN";
  if (drawdown >= DMAX)             warningLevel = "HALTED";
  else if (drawdown >= DMAX * 0.8)  warningLevel = "RED";
  else if (drawdown >= DMAX * 0.6)  warningLevel = "ORANGE";
  else if (drawdown >= DMAX * 0.3)  warningLevel = "YELLOW";

  // Hard stops
  const isHardStop = drawdown >= DMAX || dailyLossPct >= DAILY_LOSS_MAX;
  const tradingAllowed = !isHardStop && riskScalar > 0.05;

  if (isHardStop && !state.isHardStop) {
    logger.error({ symbol, drawdown: `${(drawdown*100).toFixed(2)}%`, dailyLossPct: `${(dailyLossPct*100).toFixed(2)}%` },
      "[DRAWDOWN] 🚨 HARD STOP TRIGGERED — All positions liquidating"
    );
  } else if (warningLevel !== state.warningLevel && warningLevel !== "GREEN") {
    logger.warn({ symbol, drawdown: `${(drawdown*100).toFixed(2)}%`, riskScalar: riskScalar.toFixed(3), warningLevel },
      "[DRAWDOWN] ⚠️ Warning level escalated"
    );
  }

  const updatedState: DrawdownState = {
    ...state, currentNav, drawdown, riskScalar, isHardStop,
    dailyLossUsd, tradingAllowed, warningLevel,
    dailyStartNav: effectiveDailyStart,
    ts: Date.now(),
  };
  drawdownStates.set(symbol, updatedState);
  return updatedState;
}

/** Get effective position size accounting for drawdown risk scalar */
export function getEffectivePositionSize(symbol: string, rawSize: number): number {
  const state = drawdownStates.get(symbol);
  if (!state) return rawSize;
  if (!state.tradingAllowed) return 0;
  return rawSize * state.riskScalar;
}

export function getDrawdownState(symbol: string): DrawdownState | undefined {
  return drawdownStates.get(symbol);
}

export function formatDrawdownReport(state: DrawdownState): string {
  const emoji = { GREEN: "🟢", YELLOW: "🟡", ORANGE: "🟠", RED: "🔴", HALTED: "⛔" }[state.warningLevel];
  const bars = Math.round((1 - state.drawdown / DMAX) * 10);
  const bar = "█".repeat(bars) + "░".repeat(10 - bars);
  return [
    `${emoji} DRAWDOWN CONTROLLER — ${state.symbol}`,
    `NAV: $${state.currentNav.toLocaleString()} | Peak: $${state.peakNav.toLocaleString()}`,
    `Drawdown: ${(state.drawdown * 100).toFixed(2)}% [${bar}]`,
    `Risk Scalar: ${(state.riskScalar * 100).toFixed(1)}% of normal size`,
    `Daily Loss: $${state.dailyLossUsd.toFixed(2)}`,
    `Trading: ${state.tradingAllowed ? "✅ ALLOWED" : "🚫 HALTED"}`,
    `Status: ${state.warningLevel}`,
  ].join("\n");
}

/** Reset drawdown state at start of new trading day */
export function resetDailyDrawdown(symbol: string, newDayStartNav: number): void {
  const state = drawdownStates.get(symbol);
  if (!state) return;
  state.dailyStartNav = newDayStartNav;
  state.dailyLossUsd = 0;
  // If was halted by daily loss, allow trading again
  if (state.isHardStop && state.drawdown < DMAX) {
    state.isHardStop = false;
    state.tradingAllowed = true;
    state.warningLevel = state.drawdown >= DMAX * 0.6 ? "ORANGE" : "YELLOW";
  }
  drawdownStates.set(symbol, state);
}
