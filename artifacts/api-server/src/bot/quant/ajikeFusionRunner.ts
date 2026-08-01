/**
 * AJIKE FUSION RUNNER — The Autonomous Quant Brain
 * 
 * This is the module AJIKE calls herself. Instead of 31 individual bot commands,
 * AJIKE runs this single runner that:
 * 1. Traces all 31 quant modules
 * 2. Collects every signal
 * 3. Fuses through Omega Signal Fusion
 * 4. Returns ONE verdict — trade or no trade
 * 
 * AJIKE is the fusion engine. She doesn't need manual commands per module.
 * She autonomously decides which modules are relevant per market condition,
 * runs them, and fuses the output.
 * 
 * Architecture:
 * quantFusionRunner.run(symbol, marketData) → OmegaVerdict
 * 
 * The modules self-select based on data availability — if we don't have
 * options data, Susquehanna vol arb returns FLAT. If no ETF NAV, Jane Street
 * returns FLAT. The fusion engine handles the rest.
 */
import { logger } from "../../lib/logger";
import {
  type SignalInput,
  type OmegaVerdict,
  fuseSignals,
  manAhlToSignal,
  wintonToSignal,
  nomuraToSignal,
  simplexToSignal,
  macquarieToSignal,
  dbQisToSignal,
  brazilStatArbToSignal,
  ipmToSignal,
  pictetToSignal,
  jumpDiffusionToSignal,
  koreaAlgoToSignal,
  indiaStatArbToSignal,
  adiaToSignal,
  canadaRiskParityToSignal,
  hkDeepTurnoverToSignal,
  israelHFTToSignal,
  susquehannaToSignal,
  aqrToSignal,
  hrtToSignal,
  towerToSignal,
  renaissanceToSignal,
  twoSigmaToSignal,
  citadelVPINToSignal,
  radixToSignal,
  deShawToSignal,
} from "../omegaSignalFusion";

// Price target adapter
function priceTargetToSignal(s: PriceTargetSignal): SignalInput {
  return {
    name: `Price Target (${s.symbol} → $${s.targetPrice})`,
    direction: s.direction,
    strength: s.strength * s.confidence,
    weight: 1.3,
    source: "AJIKE/PriceTarget",
  };
}

// ── Module imports ──────────────────────────────────────────────────────────
import { generateManAhlTrend } from "./manAhlTrendEngine";
import { computeWintonSignal } from "./wintonDiversifiedCTA";
import { computeNomuraFactor } from "./nomuraJapFactor";
import { computeConvergence } from "./simplexConvergence";
import { computeRLSignal } from "./macquarieRLSignals";
import { computeDBQisSignal } from "./dbQisCostModel";
import { computeBrazilStatArb } from "./brazilStatArb";
import { computeMacroDispersion } from "./ipmMacroDispersion";
import { computePictetMultiFactor } from "./pictetMultiFactor";
import { computeJumpDiffusion } from "./jumpDiffusionHFT";
import { computeKoreaAlgo } from "./koreaAlgoExec";
import { computeIndiaStatArb } from "./indiaStatArb";
import { computeAdiaSovereign } from "./adiahSovereignQuant";
import { computeCanadaRiskParity } from "./canadaRiskParity";
import { computeHKDeepTurnover } from "./hkDeepTurnover";
import { computeIsraelHFT } from "./israelHFTOptimiser";
// import { computeEtfArb } from "./janeStreetEtfArb";
import { computeVolArb } from "./susquehannaVolArb";
import { computeAqrPremia } from "./aqrRiskPremia";
import { computeHrtMM } from "./hrtLatencyMM";
import { computeTowerTick } from "./towerTickAlpha";
// import { computeEarningsSignal } from "./gsaEventDriven";
// import { computeFlowTradersArb } from "./flowTradersEtfArb";
// import { computeVoleonStatArb } from "./voleonMLStatArb";
// import { computePoint72Alpha } from "./point72PodAlpha";
// import { computeMillenniumRisk } from "./millenniumPodRisk";
import { computeRenaissanceHMM } from "./renaissanceHMM";
import { computeTwoSigmaAlpha } from "./twoSigmaMLAlpha";
import { computeVPIN } from "./citadelVPIN";
import { computeRadixAlpha } from "./radixTechAlpha";
import { computeDeShawMultiStrat } from "./deShawMultiStrat";
import { computePriceTarget, type PriceTargetSignal } from "./priceTargetEngine";

export interface MarketDataBundle {
  symbol: string;
  prices: number[];
  volumes?: number[];
  fundingRate?: number;
  impliedVol?: number;
  orderBook?: {
    bidSizes: number[]; askSizes: number[];
    bidPrices: number[]; askPrices: number[];
    lastUpdateMs: number;
  };
  fundamentals?: {
    peRatio?: number; pbRatio?: number; roe?: number;
    debtToEquity?: number; marketCap?: number; vol20d?: number;
    earningsYield?: number; momentum12_1?: number; beta?: number;
  };
  tickPrices?: number[];
  trades?: Array<{ volume: number; buyInitiated: boolean }>;
  tickReturns?: number[];
  targetPrice?: number;
  timeHorizonHours?: number;
  pairData?: {
    symbolB: string;
    pricesB: number[];
    volumesB?: number[];
  };
}

/**
 * THE MAIN RUNNER — AJIKE calls this with all available market data.
 * She traces all 31 modules, fuses through Omega, returns one verdict.
 */
export function runAjikeFusion(data: MarketDataBundle): {
  verdict: OmegaVerdict;
  moduleResults: Array<{ module: string; direction: string; strength: number }>;
  formatted: string;
} {
  const { symbol, prices, volumes = [], fundingRate = 0, impliedVol = 0, orderBook, fundamentals, tickPrices, trades, tickReturns, pairData } = data;
  const signals: SignalInput[] = [];
  const moduleResults: Array<{ module: string; direction: string; strength: number }> = [];

  // ── Wave 1: 20-Country Modules ────────────────────────────────────────────
  if (prices.length > 100) {
    const s1 = generateManAhlTrend(symbol, prices);
    signals.push(manAhlToSignal(s1));
    moduleResults.push({ module: "ManAHL", direction: s1.direction, strength: s1.strength });
  }
  if (prices.length > 120) {
    const s2 = computeWintonSignal(symbol, prices, fundingRate, 0);
    signals.push(wintonToSignal(s2));
    moduleResults.push({ module: "Winton", direction: s2.direction, strength: s2.strength });
  }
  if (fundamentals && prices.length > 30) {
    const s3 = computeNomuraFactor(symbol, prices[prices.length - 1], prices, fundamentals);
    signals.push(nomuraToSignal(s3));
    moduleResults.push({ module: "Nomura", direction: s3.direction, strength: s3.strength });
  }
  if (pairData && prices.length > 60) {
    const s4 = computeConvergence(symbol, prices, pairData.symbolB, pairData.pricesB);
    signals.push(simplexToSignal(s4));
    moduleResults.push({ module: "Simplex", direction: s4.direction, strength: s4.strength });
  }
  if (prices.length > 50) {
    const s5 = computeRLSignal(symbol, prices, fundingRate, 0);
    signals.push(macquarieToSignal(s5));
    moduleResults.push({ module: "MacquarieRL", direction: s5.direction, strength: s5.strength });
  }
  if (prices.length > 30) {
    const s6 = computeDBQisSignal(symbol, prices, 0, volumes.length > 0 ? volumes[volumes.length - 1] : 1e8);
    signals.push(dbQisToSignal(s6));
    moduleResults.push({ module: "DBQis", direction: s6.direction, strength: s6.strength });
  }
  if (pairData && prices.length > 60) {
    const s7 = computeBrazilStatArb(symbol, prices, pairData.symbolB, pairData.pricesB);
    signals.push(brazilStatArbToSignal(s7));
    moduleResults.push({ module: "BrazilB3", direction: s7.direction, strength: s7.strength });
  }
  if (fundamentals) {
    const s8 = computeMacroDispersion(symbol,
      { pppDeviation: fundamentals.peRatio ? (1 - fundamentals.peRatio / 30) * 10 : 0,
        realRateDiff: fundingRate * 100, caBalanceGdp: 0,
        termsOfTrade: fundamentals.momentum12_1 ?? 0, macroSurprise: 0 },
      [{ currency: symbol, composite: 0 }]);
    signals.push(ipmToSignal(s8));
    moduleResults.push({ module: "IPM", direction: s8.direction, strength: s8.strength });
  }
  if (fundamentals) {
    const s9 = computePictetMultiFactor(symbol, {
      priceToBook: fundamentals.pbRatio ?? 3,
      earningsYield: fundamentals.earningsYield ?? 0.05,
      momentum12_1: fundamentals.momentum12_1 ?? 0,
      roe: fundamentals.roe ?? 0.15,
      accrualsRatio: 0.03,
      beta3y: fundamentals.beta ?? 1.0,
      marketCap: fundamentals.marketCap ?? 1e10,
    });
    signals.push(pictetToSignal(s9));
    moduleResults.push({ module: "Pictet", direction: s9.direction, strength: s9.strength });
  }
  if (tickPrices && tickPrices.length > 50) {
    const s10 = computeJumpDiffusion(symbol, tickPrices);
    signals.push(jumpDiffusionToSignal(s10));
    moduleResults.push({ module: "JumpDiff", direction: s10.direction, strength: s10.strength });
  }
  if (prices.length > 20 && volumes.length > 20) {
    const s11 = computeKoreaAlgo(symbol, prices, volumes, 1e5);
    signals.push(koreaAlgoToSignal(s11));
    moduleResults.push({ module: "Korea", direction: s11.direction, strength: s11.strength });
  }
  if (pairData && prices.length > 40) {
    const s12 = computeIndiaStatArb(symbol, prices, pairData.symbolB, pairData.pricesB, 1, 0.8);
    signals.push(indiaStatArbToSignal(s12));
    moduleResults.push({ module: "IndiaNSE", direction: s12.direction, strength: s12.strength });
  }
  if (prices.length > 252) {
    const s13 = computeAdiaSovereign(symbol, prices,
      { value: 0.5, momentum: 0.3, quality: 0.6, esgScore: 0.6 },
      [{ symbol, vol: 0.3 }]);
    signals.push(adiaToSignal(s13));
    moduleResults.push({ module: "ADIA", direction: s13.direction, strength: s13.strength });
  }
  if (prices.length > 100) {
    const s14 = computeCanadaRiskParity([
      { symbol, prices },
    ]);
    signals.push(canadaRiskParityToSignal(s14));
    moduleResults.push({ module: "CanadaRP", direction: s14.portfolioDirection, strength: s14.strength });
  }
  if (prices.length > 40 && volumes.length > 40) {
    const s15 = computeHKDeepTurnover(symbol, prices, volumes);
    signals.push(hkDeepTurnoverToSignal(s15));
    moduleResults.push({ module: "HKDeep", direction: s15.direction, strength: s15.strength });
  }
  if (orderBook) {
    const s16 = computeIsraelHFT(symbol, orderBook, 5, 3);
    signals.push(israelHFTToSignal(s16));
    moduleResults.push({ module: "IsraelHFT", direction: s16.direction, strength: s16.strength });
  }

  // ── Wave 2: Elite Firm Modules ────────────────────────────────────────────
  if (impliedVol > 0 && prices.length > 30) {
    const s17 = computeVolArb(symbol, impliedVol, prices, 30);
    signals.push(susquehannaToSignal(s17));
    moduleResults.push({ module: "SusqVolArb", direction: s17.direction, strength: s17.strength });
  }
  if (fundamentals) {
    const s18 = computeAqrPremia(symbol, {
      priceToBook: fundamentals.pbRatio ?? 3,
      earningsYield: fundamentals.earningsYield ?? 0.05,
      momentum12_1: fundamentals.momentum12_1 ?? 0,
      carry: fundingRate,
      beta: fundamentals.beta ?? 1.0,
      volatility: fundamentals.vol20d ?? 0.25,
    });
    signals.push(aqrToSignal(s18));
    moduleResults.push({ module: "AQR", direction: s18.direction, strength: s18.strength });
  }
  if (orderBook) {
    const midPrice = (orderBook.bidPrices[0] + orderBook.askPrices[0]) / 2;
    const s19 = computeHrtMM(symbol, midPrice,
      (orderBook.bidSizes[0] - orderBook.askSizes[0]) / (orderBook.bidSizes[0] + orderBook.askSizes[0]),
      0, 50, 0.15);
    signals.push(hrtToSignal(s19));
    moduleResults.push({ module: "HRT", direction: s19.direction, strength: s19.strength });
  }
  if (orderBook && tickReturns && tickReturns.length > 10) {
    const s20 = computeTowerTick(symbol, orderBook.bidPrices[0], orderBook.askPrices[0],
      orderBook.bidSizes[0], orderBook.askSizes[0], tickReturns, 200, 50);
    signals.push(towerToSignal(s20));
    moduleResults.push({ module: "Tower", direction: s20.direction, strength: s20.strength });
  }
  if (trades && trades.length > 100) {
    const s21 = computeVPIN(symbol, trades);
    signals.push(citadelVPINToSignal(s21));
    moduleResults.push({ module: "CitadelVPIN", direction: s21.direction, strength: s21.strength });
  }
  if (prices.length > 30 && volumes.length > 30) {
    const s22 = computeRadixAlpha(symbol, prices, volumes);
    signals.push(radixToSignal(s22));
    moduleResults.push({ module: "Radix", direction: s22.direction, strength: s22.strength });
  }
  if (prices.length > 252) {
    const s23 = computeRenaissanceHMM(symbol, prices);
    signals.push(renaissanceToSignal(s23));
    moduleResults.push({ module: "Renaissance", direction: s23.direction, strength: s23.strength });
  }
  if (prices.length > 60 && volumes.length > 60) {
    const s24 = computeTwoSigmaAlpha(symbol, prices, volumes);
    signals.push(twoSigmaToSignal(s24));
    moduleResults.push({ module: "TwoSigma", direction: s24.direction, strength: s24.strength });
  }
  if (prices.length > 60 && volumes.length > 60) {
    const s25 = computeDeShawMultiStrat(symbol, prices, volumes);
    signals.push(deShawToSignal(s25));
    moduleResults.push({ module: "DEShaw", direction: s25.direction, strength: s25.strength });
  }

  // ── Price Target Prediction (AJIKE's own price forecasting) ──────────────
  // If a target price + horizon is provided, AJIKE predicts probability
  // and generates a directional signal for the fusion engine.
  if (data.targetPrice && data.timeHorizonHours && prices.length > 20) {
    const s26 = computePriceTarget(
      symbol,
      prices[prices.length - 1],
      data.targetPrice,
      data.timeHorizonHours,
      prices.slice(-60),
      data.fundingRate ?? 0,
      orderBook ? (orderBook.bidSizes[0] - orderBook.askSizes[0]) / (orderBook.bidSizes[0] + orderBook.askSizes[0]) : 0,
    );
    signals.push(priceTargetToSignal(s26));
    moduleResults.push({ module: "PriceTarget", direction: s26.direction, strength: s26.strength });
  }

  // ── Fuse through Omega Signal Fusion ──────────────────────────────────────
  const verdict = fuseSignals(signals);

  const activeModules = moduleResults.filter(m => m.direction !== "FLAT").length;
  const summary = [
    `AJIKE FUSION RUNNER — ${moduleResults.length} modules traced, ${activeModules} active`,
    `Omega Verdict: ${verdict.direction} ${verdict.conviction}`,
    `Agreement: ${(verdict.agreementPct * 100).toFixed(0)}% | Score: ${(verdict.score * 100).toFixed(1)}%`,
    `Trade: ${verdict.shouldTrade ? "EXECUTE" : "HOLD"}`,
    "",
    "Module Signals:",
    ...moduleResults.filter(m => m.direction !== "FLAT").map(m =>
      `  ${m.module}: ${m.direction} (${(m.strength * 100).toFixed(0)}%)`
    ),
  ].join("\n");

  logger.info({ symbol, activeModules, verdict: verdict.direction, conviction: verdict.conviction }, "[ajikeFusion] complete");

  return { verdict, moduleResults, formatted: summary };
}
