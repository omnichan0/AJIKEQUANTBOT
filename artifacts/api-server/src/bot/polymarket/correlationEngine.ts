/**
 * Correlation engine — the actual "she sees the lag before the system updates" logic.
 *
 * Keeps a rolling window of recent Bybit prices per symbol so momentum can be measured
 * over the last ~60s (not just tick-to-tick noise), then compares that real momentum
 * against the current implied probability on the matched Polymarket market. If Bybit
 * has clearly moved and Polymarket's market hasn't caught up yet, that's the lag signal.
 * This is a heuristic, not a guaranteed-profitable model — it is Ajike's raw material,
 * she (via the caller) still decides what, if anything, to do with it.
 */
import { getActiveCryptoMarkets, marketsForSymbol, type PolymarketMarket } from "./marketData";

const WINDOW_MS = 60_000;
const MOMENTUM_THRESHOLD_PCT = 0.002; // 0.2% net move over the window to count as "real" momentum

interface PriceSample {
  price: number;
  at: number;
}

const priceHistory = new Map<string, PriceSample[]>();

export function recordPrice(symbol: string, price: number, atMs: number): void {
  const history = priceHistory.get(symbol) ?? [];
  history.push({ price, at: atMs });
  const cutoff = atMs - WINDOW_MS;
  while (history.length > 1 && history[0]!.at < cutoff) history.shift();
  priceHistory.set(symbol, history);
}

export interface LagSignal {
  symbol: string;
  momentumPct: number;
  direction: "up" | "down";
  market: PolymarketMarket;
  laggingOutcomePrice: number; // the Polymarket outcome price that hasn't caught up yet
  laggingTokenId: string;
  confidence: number; // 0..1, rough — magnitude of momentum vs threshold, capped
}

/**
 * Evaluates the current window for `symbol` against live Polymarket markets. Returns a
 * signal only when there's real, sustained momentum AND a matching Polymarket market
 * exists to act on — never fabricates a signal when either side of that is missing.
 */
export async function evaluateLagSignal(symbol: string): Promise<LagSignal | null> {
  const history = priceHistory.get(symbol);
  if (!history || history.length < 2) return null;

  const oldest = history[0]!;
  const latest = history[history.length - 1]!;
  const momentumPct = (latest.price - oldest.price) / oldest.price;
  if (Math.abs(momentumPct) < MOMENTUM_THRESHOLD_PCT) return null;

  const direction: "up" | "down" = momentumPct > 0 ? "up" : "down";
  const markets = marketsForSymbol(await getActiveCryptoMarkets(), symbol);
  if (markets.length === 0) return null;

  // Prefer the market Polymarket itself ranks most liquid (list is already volume-sorted).
  const market = markets[0]!;
  const upToken = market.tokens.find((t) => /yes|up/i.test(t.outcome));
  const downToken = market.tokens.find((t) => /no|down/i.test(t.outcome));
  const relevantToken = direction === "up" ? upToken : downToken;
  if (!relevantToken) return null;

  // If the "up" outcome is already priced near 1 while Bybit is still rising, Polymarket
  // has already caught up — no lag left to act on.
  const laggedRoom = direction === "up" ? 1 - relevantToken.price : relevantToken.price;
  if (laggedRoom < 0.05) return null;

  const confidence = Math.min(1, Math.abs(momentumPct) / (MOMENTUM_THRESHOLD_PCT * 4));

  return {
    symbol,
    momentumPct,
    direction,
    market,
    laggingOutcomePrice: relevantToken.price,
    laggingTokenId: relevantToken.tokenId,
    confidence,
  };
}
