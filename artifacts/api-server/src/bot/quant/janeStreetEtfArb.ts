/**
 * JANE STREET ETF ARBITRAGE (USA — Quant Hunt #17)
 * Jane Street — $17T+ annual trading volume, ETF market making king.
 * 
 * Core: ETF creation/redemption arbitrage. When ETF price deviates from NAV:
 * - Premium (ETF > NAV): Create ETF shares with underlying basket, sell ETF on market
 * - Discount (ETF < NAV): Buy ETF on market, redeem for underlying basket, sell basket
 * 
 * Formula: spread = (ETF_price - NAV) / NAV
 * Entry: |spread| > creation_cost + transaction_cost
 * Profit: spread × shares - costs
 * 
 * Key edge: Jane Street is an Authorized Participant (AP) — zero creation fee.
 */
import { logger } from "../../lib/logger";

export interface EtfArbSignal {
  etfSymbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  spreadPct: number;
  navEstimate: number;
  etfPrice: number;
  creationCostBps: number;
  netProfitBps: number;
  action: "CREATE_AND_SELL" | "BUY_AND_REDEEM" | "HOLD";
  ts: number;
}

const CREATION_COST_BPS = 15; // typical AP cost
const MIN_SPREAD_BPS = 20;     // minimum profitable spread after costs

export function computeEtfArb(
  etfSymbol: string,
  etfPrice: number,
  underlyingPrices: number[],
  underlyingWeights: number[],
  etfSharesOutstanding = 1e6,
  avgDailyVolume = 1e5,
): EtfArbSignal {
  // Compute NAV from underlying basket
  const nav = underlyingPrices.reduce((sum, price, i) => sum + price * (underlyingWeights[i] ?? 0), 0);
  if (nav <= 0) {
    return { etfSymbol, direction: "FLAT", strength: 0, spreadPct: 0, navEstimate: 0,
      etfPrice, creationCostBps: CREATION_COST_BPS, netProfitBps: 0, action: "HOLD", ts: Date.now() };
  }

  const spreadPct = (etfPrice - nav) / nav;
  const spreadBps = spreadPct * 10000;

  // Liquidity check — can we move enough size without moving the market?
  const maxSize = Math.min(etfSharesOutstanding * 0.01, avgDailyVolume * 0.10);
  const marketImpactBps = Math.sqrt(maxSize / Math.max(1, avgDailyVolume)) * 5;

  const netProfitBps = Math.abs(spreadBps) - CREATION_COST_BPS - marketImpactBps;

  let action: "CREATE_AND_SELL" | "BUY_AND_REDEEM" | "HOLD" = "HOLD";
  let direction: "LONG" | "SHORT" | "FLAT" = "FLAT";

  if (netProfitBps > MIN_SPREAD_BPS) {
    if (spreadPct > 0) {
      action = "CREATE_AND_SELL"; // premium → create shares, sell ETF
      direction = "SHORT"; // short the ETF (it's overpriced)
    } else {
      action = "BUY_AND_REDEEM"; // discount → buy ETF, redeem basket, sell underlying
      direction = "LONG"; // long the ETF (it's underpriced)
    }
  }

  const strength = Math.min(1, netProfitBps / 100);

  logger.debug({ etfSymbol, spreadPct: spreadPct * 100, action, netProfitBps }, "[janeStreetEtf] signal");
  return {
    etfSymbol, direction, strength, spreadPct,
    navEstimate: nav, etfPrice, creationCostBps: CREATION_COST_BPS,
    netProfitBps, action, ts: Date.now(),
  };
}
