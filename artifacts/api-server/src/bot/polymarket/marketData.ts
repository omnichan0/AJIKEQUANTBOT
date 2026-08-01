/**
 * Live Polymarket market lookup via the public Gamma API (no key required). Used to
 * find the currently active crypto-price markets so the correlation engine has a real
 * Polymarket price/probability to compare each Bybit tick against — never a made-up one.
 */
import { logger } from "../../lib/logger";

const GAMMA_API_URL = "https://gamma-api.polymarket.com/markets";
const CACHE_TTL_MS = 60_000;

export interface PolymarketOutcomeToken {
  tokenId: string;
  outcome: string;
  price: number; // current implied probability, 0..1
}

export interface PolymarketMarket {
  conditionId: string;
  question: string;
  keyword: string; // the watch-symbol keyword this market was matched against, e.g. "bitcoin"
  tokens: PolymarketOutcomeToken[];
  endDate: string | null;
}

// Maps a Bybit symbol to the keyword(s) Polymarket typically uses in its crypto market titles.
export const SYMBOL_KEYWORDS: Record<string, string[]> = {
  BTCUSDT: ["bitcoin", "btc"],
  ETHUSDT: ["ethereum", "eth"],
  SOLUSDT: ["solana", "sol"],
  XRPUSDT: ["xrp", "ripple"],
  DOGEUSDT: ["dogecoin", "doge"],
};

let cache: { fetchedAt: number; markets: PolymarketMarket[] } | null = null;

interface GammaMarketRaw {
  conditionId?: string;
  question?: string;
  endDate?: string;
  active?: boolean;
  closed?: boolean;
  outcomes?: string; // JSON-encoded string array
  outcomePrices?: string; // JSON-encoded string array of numbers
  clobTokenIds?: string; // JSON-encoded string array
}

async function fetchAllActiveCryptoMarkets(): Promise<PolymarketMarket[]> {
  const url = `${GAMMA_API_URL}?active=true&closed=false&limit=500&order=volume24hr&ascending=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gamma API returned ${res.status}`);
  const raw = (await res.json()) as GammaMarketRaw[];

  const markets: PolymarketMarket[] = [];
  for (const m of raw) {
    if (!m.conditionId || !m.question || !m.outcomes || !m.outcomePrices || !m.clobTokenIds) continue;
    const questionLower = m.question.toLowerCase();
    const matchedSymbol = Object.entries(SYMBOL_KEYWORDS).find(([, keywords]) =>
      keywords.some((kw) => questionLower.includes(kw)),
    );
    if (!matchedSymbol) continue;

    try {
      const outcomes = JSON.parse(m.outcomes) as string[];
      const prices = (JSON.parse(m.outcomePrices) as string[]).map(Number);
      const tokenIds = JSON.parse(m.clobTokenIds) as string[];
      const tokens: PolymarketOutcomeToken[] = outcomes.map((outcome, i) => ({
        tokenId: tokenIds[i] ?? "",
        outcome,
        price: prices[i] ?? 0,
      }));
      markets.push({
        conditionId: m.conditionId,
        question: m.question,
        keyword: matchedSymbol[0],
        tokens,
        endDate: m.endDate ?? null,
      });
    } catch {
      continue; // malformed row from the API — skip rather than guess
    }
  }
  return markets;
}

/** Returns cached active crypto markets, refreshing at most once per CACHE_TTL_MS. */
export async function getActiveCryptoMarkets(): Promise<PolymarketMarket[]> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.markets;
  try {
    const markets = await fetchAllActiveCryptoMarkets();
    cache = { fetchedAt: Date.now(), markets };
    return markets;
  } catch (err) {
    logger.warn({ err }, "Failed to refresh Polymarket market list — reusing stale cache if any");
    return cache?.markets ?? [];
  }
}

export function marketsForSymbol(markets: PolymarketMarket[], symbol: string): PolymarketMarket[] {
  return markets.filter((m) => m.keyword === symbol);
}
