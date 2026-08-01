/**
 * BRAZIL B3 ALPHA ENGINE
 * Source: Giant Steps Capital (Zarathustra fund, R$7B AUM, Latin America #1 quant)
 *         B3 Exchange microstructure, Deep Learning PIN signals (Diniz et al. 2025)
 *
 * Key Brazil edges:
 * 1. DI Futures Carry — structurally high Brazilian interest rates (CDI/Selic)
 *    → most liquid interest rate derivative in the world
 * 2. Retail Migration Cycle — when BCB cuts rates, retail floods from bonds into B3
 *    → systematic momentum signal from capital flow
 * 3. Deep Learning PIN — Probability of Informed Trading via neural nets
 *    → avoid toxic flow, allocate to "informed buy" pressure
 * 4. USD/BRL CIP Arbitrage — covered interest parity deviations
 * 5. Giant Steps Zarathustra: 100% systematic, multi-asset, CTA-style trend
 */
import { logger } from "../lib/logger";

export interface DICarrySignal {
  contractDate: string;   // e.g., "JAN27"
  diRate: number;          // current DI rate (annual %)
  selicTarget: number;     // BCB's SELIC target rate
  spread: number;          // DI rate - SELIC (positive = premium to hold)
  cipDeviation: number;    // CIP deviation in basis points
  carrySignal: "BUY_DI" | "SELL_DI" | "NEUTRAL";
  expectedReturn: number;  // annualized carry return
  ts: number;
}

export interface BCBRateCycleSignal {
  currentSelicRate: number;
  isEasingCycle: boolean;      // BCB cutting rates
  isTighteningCycle: boolean;  // BCB hiking rates
  retailMigrationSignal: "EQUITIES_INFLOW" | "BONDS_INFLOW" | "NEUTRAL";
  momentumBias: number;        // +1 = buy B3 equities, -1 = sell
  sectorRotation: "HIGH_BETA" | "DEFENSIVE" | "NEUTRAL";
  ts: number;
}

export interface PINSignal {
  symbol: string;
  pin: number;              // Probability of Informed Trading (0..1)
  isInformedBuy: boolean;   // true = smart money buying
  isInformedSell: boolean;  // true = smart money selling
  toxicFlow: boolean;       // true = adverse selection risk high
  signal: "BUY" | "SELL" | "AVOID" | "NEUTRAL";
  confidence: number;
  ts: number;
}

export interface GiantStepsZarathustraSignal {
  symbol: string;
  assetClass: "JUROS" | "MOEDAS" | "ACOES" | "COMMODITIES";
  trendDirection: "LONG" | "SHORT" | "FLAT";
  trendStrength: number;      // 0..1
  ctaForecast: number;        // -20..+20 (Man AHL-style forecast)
  multiHorizonScore: number;  // blend of multiple CTA lookbacks
  signal: "BUY" | "SELL" | "NEUTRAL";
  ts: number;
}

/**
 * DI Futures Carry Signal.
 * Brazil's DI futures are among the world's most liquid interest rate derivatives.
 * DI rate - SELIC = structural carry premium.
 * Giant Steps exploits this via CTA trend + yield curve trading.
 * 
 * CIP deviation: if USD/BRL spot + US rates ≠ Brazilian rates → arb exists.
 */
export function diCarrySignal(
  contractDate: string,
  diRate: number,          // current DI futures rate (annual %)
  selicTarget: number,     // BCB SELIC target
  usdBrlSpot: number,
  usdBrlForward: number,   // 1-year forward
  usInterestRate: number,  // US 1-year rate (e.g., SOFR)
): DICarrySignal {
  const spread = diRate - selicTarget;

  // CIP: forward should equal spot × (1 + BRL rate) / (1 + USD rate)
  const cipForward = usdBrlSpot * (1 + diRate) / (1 + usInterestRate);
  const cipDeviation = (usdBrlForward - cipForward) / cipForward * 10000; // in bps

  let carrySignal: DICarrySignal["carrySignal"] = "NEUTRAL";
  if (spread > 0.5 && cipDeviation > 20) carrySignal = "BUY_DI";   // carry + CIP arb = strong buy
  else if (spread < -0.5) carrySignal = "SELL_DI";

  const expectedReturn = diRate - selicTarget + Math.abs(cipDeviation) * 0.01;

  return { contractDate, diRate, selicTarget, spread, cipDeviation, carrySignal, expectedReturn, ts: Date.now() };
}

/**
 * BCB Rate Cycle Signal.
 * When BCB cuts rates → retail capital floods from fixed income to B3.
 * This creates sustained equity momentum (retail herding in high-beta stocks).
 * Foreign capital inflows follow with 2-3 month lag.
 */
export function bcbRateCycleSignal(
  currentSelicRate: number,
  prevSelicRate: number,
  foreignNetInflowBRL: number,  // net foreign buying (positive = inflow)
  ibovespaReturn3m: number,
): BCBRateCycleSignal {
  const isEasingCycle = currentSelicRate < prevSelicRate;
  const isTighteningCycle = currentSelicRate > prevSelicRate;

  // Retail migration: easing → money flows from Tesouro Direto to stocks
  let retailMigrationSignal: BCBRateCycleSignal["retailMigrationSignal"] = "NEUTRAL";
  if (isEasingCycle && ibovespaReturn3m > 0.05) retailMigrationSignal = "EQUITIES_INFLOW";
  else if (isTighteningCycle) retailMigrationSignal = "BONDS_INFLOW";

  // Momentum bias: easing + foreign inflows = strong bull momentum
  const momentumBias =
    isEasingCycle && foreignNetInflowBRL > 0 ? 1 :
    isTighteningCycle ? -1 : 0;

  // Sector rotation: easing = high beta, tightening = defensive
  const sectorRotation: BCBRateCycleSignal["sectorRotation"] =
    isEasingCycle ? "HIGH_BETA" : isTighteningCycle ? "DEFENSIVE" : "NEUTRAL";

  logger.debug({ isEasingCycle, momentumBias, retailMigrationSignal }, "[Brazil] BCB rate cycle signal");

  return { currentSelicRate, isEasingCycle, isTighteningCycle, retailMigrationSignal, momentumBias, sectorRotation, ts: Date.now() };
}

/**
 * Probability of Informed Trading (PIN) Signal.
 * Deep learning-enhanced (Diniz et al. 2025) B3 microstructure research.
 * PIN > 0.3 = informed traders dominating = follow the direction.
 * PIN < 0.1 = mostly noise traders = avoid or fade extremes.
 *
 * Simplified computation using order flow imbalance as PIN proxy.
 */
export function pinSignal(
  symbol: string,
  buyOrderFlow: number,    // total buy-initiated volume
  sellOrderFlow: number,   // total sell-initiated volume
  _totalVolume: number,
  bidAskSpread: number,    // wider spread = more adverse selection
  avgBidAskSpread: number, // historical average
): PINSignal {
  const totalFlow = buyOrderFlow + sellOrderFlow;
  const orderFlowImbalance = totalFlow > 0 ? (buyOrderFlow - sellOrderFlow) / totalFlow : 0;

  // PIN proxy: high OFI + wide spread = likely informed trading
  const spreadRatio = avgBidAskSpread > 0 ? bidAskSpread / avgBidAskSpread : 1;
  const pin = Math.min(1, Math.abs(orderFlowImbalance) * 0.6 + (spreadRatio - 1) * 0.3);

  const isInformedBuy = pin > 0.3 && orderFlowImbalance > 0.2;
  const isInformedSell = pin > 0.3 && orderFlowImbalance < -0.2;
  const toxicFlow = pin > 0.5 && spreadRatio > 1.5; // high PIN + wide spread = stay away

  let signal: PINSignal["signal"] = "NEUTRAL";
  if (toxicFlow) signal = "AVOID";
  else if (isInformedBuy) signal = "BUY";
  else if (isInformedSell) signal = "SELL";

  if (signal !== "NEUTRAL") {
    logger.debug({ symbol, pin: pin.toFixed(2), signal }, "[PIN] Signal generated");
  }

  return { symbol, pin, isInformedBuy, isInformedSell, toxicFlow, signal, confidence: pin, ts: Date.now() };
}

/**
 * Giant Steps Zarathustra-style Multi-Asset CTA Signal.
 * 100% systematic, multi-horizon trend following across:
 * JUROS (interest rates), MOEDAS (FX), ACOES (equities), COMMODITIES.
 */
export function zarathustaCTASignal(
  symbol: string,
  assetClass: GiantStepsZarathustraSignal["assetClass"],
  prices: number[],
  annualizedVol: number,
): GiantStepsZarathustraSignal {
  if (prices.length < 65) {
    return { symbol, assetClass, trendDirection: "FLAT", trendStrength: 0, ctaForecast: 0, multiHorizonScore: 0, signal: "NEUTRAL", ts: Date.now() };
  }

  const current = prices[prices.length - 1]!;
  // Multi-horizon CTA: blend 20d, 60d, 120d trends
  const horizons = [20, 60, 120];
  const forecasts = horizons.map(h => {
    const past = prices[prices.length - 1 - h]!;
    const ret = (current - past) / past;
    return annualizedVol > 0 ? ret / annualizedVol * (10 / Math.sqrt(h / 20)) : 0;
  });

  const multiHorizonScore = forecasts.reduce((s, f) => s + f, 0) / forecasts.length;
  const ctaForecast = Math.max(-20, Math.min(20, multiHorizonScore));
  const trendStrength = Math.abs(ctaForecast) / 20;
  const trendDirection: GiantStepsZarathustraSignal["trendDirection"] =
    ctaForecast > 2 ? "LONG" : ctaForecast < -2 ? "SHORT" : "FLAT";

  const signal: GiantStepsZarathustraSignal["signal"] =
    ctaForecast > 5 ? "BUY" : ctaForecast < -5 ? "SELL" : "NEUTRAL";

  return { symbol, assetClass, trendDirection, trendStrength, ctaForecast, multiHorizonScore, signal, ts: Date.now() };
}
