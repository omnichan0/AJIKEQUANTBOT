/**
 * AVELLANEDA-STOIKOV MARKET MAKER + GLFT INVENTORY SKEW DETECTOR
 * Source: Wintermute, GSR Markets, Jump Crypto (confirmed production use)
 * 
 * Two uses for AJIKE:
 * 1. Detect when large market makers are skewing their quotes (inventory imbalance)
 *    → predict short-term mean reversion as they work inventory back to neutral
 * 2. AJIKE's own quote placement when providing liquidity
 *
 * AS Model: R(s,q,t) = s - q·γ·σ²·(T-t)
 * GLFT (infinite horizon): bid = fair - (halfSpread + q·skew)
 */
import { logger } from "../lib/logger";

export interface ASQuotes {
  reservationPrice: number;
  optimalBid: number;
  optimalAsk: number;
  optimalSpread: number;
  inventorySkew: number;   // positive = over-long, needs to sell
  bidDistance: number;
  askDistance: number;
}

export interface InventoryImbalanceSignal {
  symbol: string;
  detectedSkew: number;        // estimated MM inventory skew
  skewDirection: "LONG_HEAVY" | "SHORT_HEAVY" | "NEUTRAL";
  meanReversionPrediction: "UP" | "DOWN" | "NEUTRAL";
  confidence: number;
  expectedRevertWindowMs: number;
  ts: number;
}

/**
 * Avellaneda-Stoikov reservation price.
 * The "fair value" adjusted for current inventory risk.
 * R(s,q,t) = s - q·γ·σ²·(T-t)
 */
export function reservationPrice(
  midPrice: number,
  inventory: number,      // q: positive = long, negative = short
  riskAversion: number,   // γ: 0.1 (aggressive MM) to 1.0 (conservative)
  volatility: number,     // σ: per-second price std deviation
  timeToHorizonSec: number, // T-t: seconds until inventory reset
): number {
  return midPrice - inventory * riskAversion * Math.pow(volatility, 2) * timeToHorizonSec;
}

/**
 * Optimal bid/ask spread from AS model.
 * s*(q) = γ·σ²·(T-t) + (2/γ)·ln(1 + γ/k)
 * where k = order arrival rate intensity parameter
 */
export function optimalSpread(
  riskAversion: number,
  volatility: number,
  timeToHorizonSec: number,
  orderArrivalRate: number = 1.5, // k parameter, market-specific
): number {
  const term1 = riskAversion * Math.pow(volatility, 2) * timeToHorizonSec;
  const term2 = (2 / riskAversion) * Math.log(1 + riskAversion / orderArrivalRate);
  return term1 + term2;
}

/**
 * Full AS quote calculation.
 * Returns optimal bid, ask, and spread for market making.
 */
export function calcASQuotes(
  midPrice: number,
  inventory: number,
  riskAversion = 0.2,
  volatility = 0.0001,   // ~1 bps per second for liquid crypto
  timeToHorizonSec = 300, // 5-minute horizon
  orderArrivalRate = 1.5,
): ASQuotes {
  const R = reservationPrice(midPrice, inventory, riskAversion, volatility, timeToHorizonSec);
  const spread = optimalSpread(riskAversion, volatility, timeToHorizonSec, orderArrivalRate);
  const halfSpread = spread / 2;

  // Optimal bid/ask distances from reservation price
  const deltaB = inventory * riskAversion * Math.pow(volatility, 2) * timeToHorizonSec + halfSpread;
  const deltaA = -inventory * riskAversion * Math.pow(volatility, 2) * timeToHorizonSec + halfSpread;

  return {
    reservationPrice: R,
    optimalBid: R - deltaB,
    optimalAsk: R + deltaA,
    optimalSpread: spread,
    inventorySkew: inventory,
    bidDistance: deltaB,
    askDistance: deltaA,
  };
}

/**
 * GLFT infinite-horizon model (used by Wintermute for 24/7 crypto markets).
 * bid = fair - (halfSpread + q·skewFactor)
 * ask = fair + (halfSpread - q·skewFactor)
 * 
 * As inventory q grows positive (long), bids pushed lower, asks pulled closer → incentivize buys from us
 */
export function glftQuotes(
  fairPrice: number,
  inventory: number,
  halfSpread: number,
  skewFactor = 0.0001,  // per-unit inventory skew
): { bid: number; ask: number; skew: number } {
  const skew = inventory * skewFactor;
  return {
    bid: fairPrice - (halfSpread + skew),
    ask: fairPrice + (halfSpread - skew),
    skew,
  };
}

/**
 * DETECT market maker inventory imbalance from order book.
 * When large MMs skew their quotes, AJIKE detects it and predicts
 * the mean-reversion as they work inventory back to neutral.
 * 
 * Method: Compare best bid/ask distances from mid-price.
 * Skewed bid (bid far from mid) = MM is over-long, will sell → price pressure DOWN
 * Skewed ask (ask far from mid) = MM is over-short, will buy → price pressure UP
 */
export function detectMMInventoryImbalance(
  symbol: string,
  midPrice: number,
  bestBid: number,
  bestAsk: number,
  historicalAvgSpread: number,
): InventoryImbalanceSignal {
  const bidDistance = midPrice - bestBid;
  const askDistance = bestAsk - midPrice;
  const totalSpread = bestAsk - bestBid;
  const spreadRatio = totalSpread / (historicalAvgSpread || totalSpread);

  // Asymmetry: how much is bid vs ask skewed relative to each other
  const asymmetry = (bidDistance - askDistance) / (bidDistance + askDistance || 1);

  // asymmetry > 0: bid pushed far from mid = MM is LONG HEAVY (needs to sell) → price DOWN
  // asymmetry < 0: ask pushed far from mid = MM is SHORT HEAVY (needs to buy) → price UP
  const detectedSkew = asymmetry;
  let skewDirection: InventoryImbalanceSignal["skewDirection"] = "NEUTRAL";
  let meanReversionPrediction: InventoryImbalanceSignal["meanReversionPrediction"] = "NEUTRAL";

  if (asymmetry > 0.15) {
    skewDirection = "LONG_HEAVY";
    meanReversionPrediction = "DOWN"; // MM will be selling to reduce inventory
  } else if (asymmetry < -0.15) {
    skewDirection = "SHORT_HEAVY";
    meanReversionPrediction = "UP"; // MM will be buying to cover short inventory
  }

  const confidence = Math.min(0.85, Math.abs(asymmetry) * 2.5 * (spreadRatio > 1.5 ? 1.3 : 1.0));
  const expectedRevertWindowMs = Math.max(5000, 30000 / (Math.abs(asymmetry) + 0.01));

  if (skewDirection !== "NEUTRAL") {
    logger.info({ symbol, skewDirection, asymmetry: asymmetry.toFixed(3), confidence: confidence.toFixed(2) },
      "[AS] 🎯 MM inventory imbalance detected — mean reversion incoming"
    );
  }

  return {
    symbol, detectedSkew, skewDirection, meanReversionPrediction,
    confidence, expectedRevertWindowMs, ts: Date.now(),
  };
}
