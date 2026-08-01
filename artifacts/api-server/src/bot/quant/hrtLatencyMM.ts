/**
 * HUDSON RIVER TRADING LATENCY MM (USA — Quant Hunt #20)
 * HRT — $8B+ annual revenue, distributed system on Pareto frontier of latency/throughput.
 * 
 * Core: Low-latency market making with predictive microstructure signals.
 * - Quote both sides of the book with tight spreads
 * - Predict next-tick direction from order flow + queue dynamics
 * - Adjust quote aggressiveness based on adverse selection risk
 * - Inventory management with skew based on position
 * 
 * Formula: bid = fair - (half_spread + inventory_skew + adverse_selection_penalty)
 *          ask = fair + (half_spread - inventory_skew + adverse_selection_penalty)
 * 
 * Predictive signal: α = f(OFI, queue_ratio, tick_speed, spread_imbalance)
 */
import { logger } from "../../lib/logger";

export interface HrtSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  fairPrice: number;
  bidQuote: number;
  askQuote: number;
  spread: number;
  inventorySkew: number;
  adverseSelection: number;
  predictedTickDir: number;
  ts: number;
}

export function computeHrtMM(
  symbol: string,
  midPrice: number,
  orderBookImbalance: number,  // -1 to 1, positive = more bids
  currentInventory: number,     // -1 to 1, positive = long
  tickSpeed: number,            // ticks per second
  recentAdverseSelection: number, // 0 to 1, how often we get run over
): HrtSignal {
  // Predicted tick direction from order flow imbalance
  const predictedTickDir = Math.max(-1, Math.min(1, orderBookImbalance * 1.5 + tickSpeed * 0.01));

  // Fair price adjustment: shift fair toward predicted direction
  const fairPrice = midPrice * (1 + predictedTickDir * 0.0002);

  // Base half-spread (in bps)
  const baseSpread = 2; // 2 bps minimum

  // Inventory skew: discourage adding to existing position
  const inventorySkew = currentInventory * 3; // bps

  // Adverse selection penalty: widen spread when likely to get run over
  const adverseSelection = recentAdverseSelection * 4; // bps

  // Final quotes
  const halfSpread = baseSpread + adverseSelection;
  const bidQuote = fairPrice * (1 - (halfSpread + inventorySkew) / 10000);
  const askQuote = fairPrice * (1 + (halfSpread - inventorySkew) / 10000);
  const spread = (askQuote - bidQuote) / fairPrice * 10000;

  // Signal direction: lean toward the side with less inventory
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";
  let strength = 0;
  if (predictedTickDir > 0.3 && currentInventory < 0.5) {
    direction = "LONG";
    strength = Math.min(1, Math.abs(predictedTickDir) * 2 * (1 - currentInventory));
  } else if (predictedTickDir < -0.3 && currentInventory > -0.5) {
    direction = "SHORT";
    strength = Math.min(1, Math.abs(predictedTickDir) * 2 * (1 + currentInventory));
  }

  logger.debug({ symbol, fairPrice, bidQuote, askQuote, spread, predictedTickDir }, "[hrtLatencyMM] signal");
  return {
    symbol, direction, strength, fairPrice, bidQuote, askQuote,
    spread, inventorySkew, adverseSelection, predictedTickDir, ts: Date.now(),
  };
}
