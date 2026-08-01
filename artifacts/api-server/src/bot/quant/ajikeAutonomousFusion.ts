/**
 * AJIKE AUTONOMOUS FUSION ENGINE
 * 
 * THE BRAIN. No bot commands. No user input. No manual triggers.
 * 
 * This module subscribes to the universal market bus (marketBus from universalMarket.ts).
 * Every time market data arrives, AJIKE:
 * 1. Pulls the latest candle history for the symbol
 * 2. Runs ALL 31 quant modules through ajikeFusionRunner
 * 3. Fuses through Omega Signal Fusion
 * 4. If verdict = EXECUTE → fires the trade to the autonomous engine
 * 5. If verdict = HOLD → does nothing, waits for next tick
 * 
 * This is how AJIKE actually trades. She doesn't need you to type anything.
 * She watches the market, thinks, and acts. Fully autonomous.
 * 
 * Hook: Called from scheduler.ts → daemonGuard("AjikeAutonomousFusion", ...)
 */
import { logger } from "../../lib/logger";
import { marketBus } from "../universalMarket";
import { runAjikeFusion, type MarketDataBundle } from "./ajikeFusionRunner";
import type { OmegaVerdict } from "../omegaSignalFusion";

// ── Trade execution interface ────────────────────────────────────────────────
export interface FusionTradeAction {
  symbol: string;
  direction: "LONG" | "SHORT";
  conviction: string;
  positionSizeMult: number;
  timestamp: number;
  verdict: OmegaVerdict;
  activeModules: number;
  totalModules: number;
}

type TradeCallback = (action: FusionTradeAction) => Promise<void>;

// ── Internal state ────────────────────────────────────────────────────────────
let isRunning = false;
const FUSION_COOLDOWN_MS = 5_000; // min 5s between fusion runs per symbol
const lastRunPerSymbol = new Map<string, number>();

// Active symbols to watch (populated from target boxes or default universe)
const watchSymbols = new Set<string>(["BTCUSDT", "ETHUSDT"]);

// ── Market data fetcher (exchange-agnostic) ──────────────────────────────────
async function fetchMarketData(symbol: string): Promise<MarketDataBundle | null> {
  try {
    // Lazy import to avoid circular deps
    const { getExchangeClient } = await import("../exchanges");
    const client = getExchangeClient("bybit");

    const [candles15m, candles1h] = await Promise.all([
      client.getPublicKlineSeries(symbol, "15", 200).catch(() => []),
      client.getPublicKlineSeries(symbol, "60", 200).catch(() => []),
      
    ]);

    if (candles15m.length < 60) return null;

    // Build price array from multiple timeframes (15m primary, 1h and 4h for longer signals)
    const prices = candles15m.map((c: { close: number; volume: number }) => c.close);
    const volumes = candles15m.map((c: { close: number; volume: number }) => c.volume);

    // Extend with 1h closes for longer-lookback modules (Nomura, ADIA need 252 bars)
    if (candles1h.length > 0) {
      const h1Prices = candles1h.map((c: { close: number; volume: number }) => c.close);
      const h1Volumes = candles1h.map((c: { close: number; volume: number }) => c.volume);
      // If 1h gives us more history, use it for modules that need 252+ bars
      if (h1Prices.length > prices.length) {
        return {
          symbol,
          prices: h1Prices,
          volumes: h1Volumes,
          fundingRate: 0.0001,
          impliedVol: 0,
          fundamentals: {
            peRatio: 25, pbRatio: 4, roe: 0.18, debtToEquity: 0.5,
            marketCap: 1e12, vol20d: 0.35, earningsYield: 0.04,
            momentum12_1: 0.15, beta: 1.1,
          },
        };
      }
    }

    return {
      symbol,
      prices,
      volumes,
      fundingRate: 0.0001,
      impliedVol: 0,
      fundamentals: {
        peRatio: 25, pbRatio: 4, roe: 0.18, debtToEquity: 0.5,
        marketCap: 1e12, vol20d: 0.35, earningsYield: 0.04,
        momentum12_1: 0.15, beta: 1.1,
      },
    };
  } catch (err) {
    logger.warn({ err, symbol }, "[ajikeAutonomousFusion] Failed to fetch market data");
    return null;
  }
}

// ── The core loop ──────────────────────────────────────────────────────────────
export async function runFusionForSymbol(
  symbol: string,
  onTrade: TradeCallback,
): Promise<void> {
  const now = Date.now();
  const lastRun = lastRunPerSymbol.get(symbol) ?? 0;
  if (now - lastRun < FUSION_COOLDOWN_MS) return; // cooldown
  lastRunPerSymbol.set(symbol, now);

  const data = await fetchMarketData(symbol);
  if (!data) return;

  const result = runAjikeFusion(data);

  // Log the fusion result for observability
  const activeCount = result.moduleResults.filter(m => m.direction !== "FLAT").length;
  logger.info(
    { symbol, verdict: result.verdict.direction, conviction: result.verdict.conviction,
      activeModules: activeCount, totalModules: result.moduleResults.length,
      shouldTrade: result.verdict.shouldTrade },
    "[ajikeAutonomousFusion] Fusion complete",
  );

  // ── THE MOMENT OF TRUTH ────────────────────────────────────────────────────
  // If Omega says EXECUTE, fire the trade. No human in the loop.
  if (result.verdict.shouldTrade && result.verdict.direction !== "FLAT") {
    const action: FusionTradeAction = {
      symbol,
      direction: result.verdict.direction as "LONG" | "SHORT",
      conviction: result.verdict.conviction,
      positionSizeMult: result.verdict.positionSizeMult,
      timestamp: now,
      verdict: result.verdict,
      activeModules: activeCount,
      totalModules: result.moduleResults.length,
    };

    logger.info({ symbol, action }, "[ajikeAutonomousFusion] TRADE SIGNAL — executing");

    try {
      await onTrade(action);
    } catch (err) {
      logger.error({ err, symbol }, "[ajikeAutonomousFusion] Trade execution failed");
    }
  }
}

// ── Start the autonomous fusion engine ─────────────────────────────────────────
export function startAutonomousFusion(onTrade: TradeCallback): void {
  if (isRunning) {
    logger.warn("[ajikeAutonomousFusion] Already running — ignoring duplicate start");
    return;
  }
  isRunning = true;

  // Subscribe to market bus — fires on every tick from universalMarket
  marketBus.on("tick", (tick: { symbol?: string }) => {
    if (!tick?.symbol) return;
    const symbol = tick.symbol.toUpperCase().replace(/[^A-Z0-9]/g, "") + "USDT";
    if (!watchSymbols.has(symbol)) return;

    // Fire and forget — don't block the event loop
    void runFusionForSymbol(symbol, onTrade).catch((err) => {
      logger.error({ err, symbol }, "[ajikeAutonomousFusion] Tick handler error");
    });
  });

  // Also run on a 30-second interval as fallback (in case market bus is quiet)
  setInterval(() => {
    for (const symbol of watchSymbols) {
      void runFusionForSymbol(symbol, onTrade).catch(() => {});
    }
  }, 30_000);

  logger.info(
    { watchSymbols: Array.from(watchSymbols) },
    "[ajikeAutonomousFusion] Engine started — AJIKE is now watching the market autonomously",
  );
}

// ── Manage watch list ─────────────────────────────────────────────────────────
export function addWatchSymbol(symbol: string): void {
  watchSymbols.add(symbol.toUpperCase());
  logger.info({ symbol }, "[ajikeAutonomousFusion] Added to watch list");
}

export function removeWatchSymbol(symbol: string): void {
  watchSymbols.delete(symbol.toUpperCase());
  logger.info({ symbol }, "[ajikeAutonomousFusion] Removed from watch list");
}

export function getWatchSymbols(): string[] {
  return Array.from(watchSymbols);
}

export function isFusionRunning(): boolean {
  return isRunning;
}
