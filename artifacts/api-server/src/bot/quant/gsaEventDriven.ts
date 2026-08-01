/**
 * GSA CAPITAL EVENT-DRIVEN ALPHA (UK — Quant Hunt #22)
 * GSA Capital — systematic event-driven + statistical arbitrage.
 * 
 * Core: Exploit predictable price patterns around corporate events:
 * - Earnings surprises: PEAD (Post-Earnings Announcement Drift)
 * - Merger arbitrage: spread between target price and deal price
 * - Index rebalancing: predictable flows on add/drop dates
 * - Dividend arbitrage: capture dividend with minimal price risk
 * 
 * Formula (earnings): SUE = (EPS_actual - EPS_expected) / σ(EPS_surprises)
 * Signal: long if SUE > 2 (positive drift), short if SUE < -2
 * 
 * Formula (merger): annualized_return = (deal_price - current) / current * (365/days_to_close)
 * Probability-weighted: P(deal_closes) × upside - P(fails) × downside
 */
import { logger } from "../../lib/logger";

export interface EventDrivenSignal {
  symbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  eventType: "EARNINGS" | "MERGER" | "INDEX_REBAL" | "DIVIDEND";
  surpriseScore: number;
  driftExpected: number;
  probabilityWeighted: number;
  daysToCatalyst: number;
  ts: number;
}

export function computeEarningsSignal(
  symbol: string,
  epsActual: number,
  epsExpected: number,
  epsSurpriseStd: number,
): EventDrivenSignal {
  // Standardized Unexpected Earnings (SUE)
  const sue = epsSurpriseStd > 0 ? (epsActual - epsExpected) / epsSurpriseStd : 0;

  // PEAD drift: ~0.5% per SUE point over 60 days
  const driftExpected = sue * 0.005;
  const daysToCatalyst = 60;

  // Probability-weighted return (assuming normal distribution)
  const probabilityWeighted = sue > 2 ? driftExpected * 0.7 : sue < -2 ? -driftExpected * 0.7 : 0;

  const direction: "LONG" | "SHORT" | "FLAT" =
    sue > 2 ? "LONG" : sue < -2 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(sue) / 4);

  logger.debug({ symbol, sue, driftExpected, direction }, "[gsaEarnings] signal");
  return {
    symbol, direction, strength, eventType: "EARNINGS",
    surpriseScore: sue, driftExpected, probabilityWeighted,
    daysToCatalyst, ts: Date.now(),
  };
}

export function computeMergerArb(
  targetSymbol: string,
  currentPrice: number,
  dealPrice: number,        // announced acquisition price
  daysToClose: number,      // expected days until deal close
  successProb = 0.85,       // estimated probability deal completes
): EventDrivenSignal {
  // Annualized return if deal closes
  const upside = (dealPrice - currentPrice) / currentPrice;
  // Downside if deal breaks: ~15-20% drop typical
  const downside = -0.15;
  // Annualized
  // Probability-weighted return
  const probabilityWeighted = successProb * upside + (1 - successProb) * downside;

  // Annualized expected return
  const annualizedExpected = probabilityWeighted * (365 / Math.max(1, daysToClose));

  const direction: "LONG" | "SHORT" | "FLAT" =
    probabilityWeighted > 0.01 ? "LONG" : probabilityWeighted < -0.01 ? "SHORT" : "FLAT";
  const strength = Math.min(1, Math.abs(annualizedExpected) * 5);

  logger.debug({ targetSymbol, upside, probabilityWeighted, annualizedExpected, direction }, "[gsaMerger] signal");
  return {
    symbol: targetSymbol, direction, strength, eventType: "MERGER",
    surpriseScore: successProb, driftExpected: annualizedExpected,
    probabilityWeighted, daysToCatalyst: daysToClose, ts: Date.now(),
  };
}
