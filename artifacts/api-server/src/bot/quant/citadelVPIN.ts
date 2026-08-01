/**
 * CITADEL VPIN ORDER FLOW TOXICITY (USA — Quant Hunt #29)
 * Citadel Securities — world's largest market maker, $50B+ daily volume.
 * 
 * Core: VPIN (Volume-Synchronized Probability of Informed Trading)
 * Measures order flow toxicity — likelihood of being adversely selected.
 * 
 * Unlike PIN (daily), VPIN uses volume bars (volume-synchronized time).
 * 
 * Formula: VPIN = Σ|V_buy - V_sell| / (n * V_bucket)
 * Where V_bucket = total volume per bucket, n = number of buckets
 * 
 * High VPIN → toxic flow → widen spreads / reduce size
 * Low VPIN → benign flow → tighten spreads / increase size
 */
import { logger } from "../../lib/logger";

export interface VPINSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  vpin: number;
  toxicityLevel: "LOW" | "MODERATE" | "HIGH" | "EXTREME";
  buyVolume: number;
  sellVolume: number;
  bucketSize: number;
  recommendation: string;
  ts: number;
}

const NUM_BUCKETS = 50;
const TOXICITY_THRESHOLDS = { moderate: 0.3, high: 0.5, extreme: 0.7 };

export function computeVPIN(
  symbol: string,
  trades: Array<{ volume: number; buyInitiated: boolean }>,
): VPINSignal {
  if (trades.length < 100) {
    return { symbol, direction: "FLAT", strength: 0, vpin: 0,
      toxicityLevel: "LOW", buyVolume: 0, sellVolume: 0, bucketSize: 0,
      recommendation: "Insufficient data", ts: Date.now() };
  }

  // Total volume and bucket size
  const totalVolume = trades.reduce((sum, t) => sum + t.volume, 0);
  const bucketSize = totalVolume / NUM_BUCKETS;

  // Assign trades to volume buckets (volume-clock)
  let currentBucketVolume = 0;
  let currentBuyVol = 0, currentSellVol = 0;
  const buckets: Array<{ buy: number; sell: number }> = [];

  for (const trade of trades) {
    let remainingVol = trade.volume;
    while (remainingVol > 0) {
      const spaceInBucket = bucketSize - currentBucketVolume;
      const volAdded = Math.min(remainingVol, spaceInBucket);
      if (trade.buyInitiated) currentBuyVol += volAdded;
      else currentSellVol += volAdded;
      currentBucketVolume += volAdded;
      remainingVol -= volAdded;
      if (currentBucketVolume >= bucketSize) {
        buckets.push({ buy: currentBuyVol, sell: currentSellVol });
        currentBucketVolume = 0;
        currentBuyVol = 0;
        currentSellVol = 0;
      }
    }
  }

  // VPIN = average |buy% - sell%| across buckets
  const vpin = buckets.length > 0
    ? buckets.reduce((sum, b) => sum + Math.abs(b.buy - b.sell) / bucketSize, 0) / buckets.length
    : 0;

  const totalBuy = buckets.reduce((sum, b) => sum + b.buy, 0);
  const totalSell = buckets.reduce((sum, b) => sum + b.sell, 0);

  // Toxicity classification
  let toxicityLevel: "LOW" | "MODERATE" | "HIGH" | "EXTREME" = "LOW";
  if (vpin >= TOXICITY_THRESHOLDS.extreme) toxicityLevel = "EXTREME";
  else if (vpin >= TOXICITY_THRESHOLDS.high) toxicityLevel = "HIGH";
  else if (vpin >= TOXICITY_THRESHOLDS.moderate) toxicityLevel = "MODERATE";

  // Direction: net buy pressure
  const netImbalance = totalBuy - totalSell;
  const direction: "LONG" | "SHORT" | "FLAT" =
    netImbalance > totalVolume * 0.05 ? "LONG" :
    netImbalance < -totalVolume * 0.05 ? "SHORT" : "FLAT";

  // Strength inversely proportional to toxicity (don't trade into toxic flow)
  const strength = Math.min(1, Math.abs(netImbalance) / totalVolume * 5 * (1 - vpin));

  // Recommendation
  let recommendation: string;
  if (toxicityLevel === "EXTREME") recommendation = "HALT — extreme adverse selection risk";
  else if (toxicityLevel === "HIGH") recommendation = "REDUCE SIZE 50% — high toxicity";
  else if (toxicityLevel === "MODERATE") recommendation = "TRADE CAUTIOUSLY — moderate toxicity";
  else recommendation = "NORMAL — benign flow conditions";

  logger.debug({ symbol, vpin, toxicityLevel, direction }, "[citadelVPIN] signal");
  return {
    symbol, direction, strength, vpin, toxicityLevel,
    buyVolume: totalBuy, sellVolume: totalSell, bucketSize,
    recommendation, ts: Date.now(),
  };
}
