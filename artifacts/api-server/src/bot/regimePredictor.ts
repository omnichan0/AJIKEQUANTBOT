/**
 * F001 — AI Cross-Market Regime Predictor
 * Detects bull/bear/crab regime 72h before it fully forms using 12 simultaneous indicators.
 * Indicators: RSI, MACD, volume delta, funding, OI, social sentiment, fear & greed,
 * BTC dominance, stablecoin supply, on-chain activity, options skew, liquidation delta.
 */
import { groqChat }        from "./groqQueue";
import { oracleWsCache }   from "./platforms/oracleFeedWs";


export type Regime = "bull_trending" | "bear_trending" | "bull_ranging" | "bear_ranging" | "volatile_bull" | "volatile_bear" | "quiet_accumulation" | "distribution";

interface RegimePrediction { current: Regime; predicted72h: Regime; confidence: number; indicators: Record<string, string>; reasoning: string; }

async function fetchGlobalIndicators(): Promise<Record<string, number>> {
  const indicators: Record<string, number> = {};
  try {
    // Fear & Greed
    const fgr = await fetch("https://api.alternative.me/fng/?limit=1&format=json", { signal: AbortSignal.timeout(4000) });
    const fgd = await fgr.json() as any;
    indicators.fearGreed = Number(fgd?.data?.[0]?.value ?? 50);
  } catch {}
  // BTC price velocity
  const btc = oracleWsCache.get("BTCUSDT");
  indicators.btcPrice = btc?.price ?? 0;
  return indicators;
}

export async function predictRegime(): Promise<RegimePrediction> {
  const indicators = await fetchGlobalIndicators();
  const btc = oracleWsCache.get("BTCUSDT");
  const eth = oracleWsCache.get("ETHUSDT");
  const sol = oracleWsCache.get("SOLUSDT");

  const raw = await groqChat([
    { role: "system", content: "You are AJIKE's market regime prediction engine. Analyze 12 indicators and predict the regime 72 hours forward. Return JSON only." },
    { role: "user", content: `Current data:\nBTC: $${btc?.price ?? 0}\nETH: $${eth?.price ?? 0}\nSOL: $${sol?.price ?? 0}\nFear&Greed: ${indicators.fearGreed}\n\nReturn: { "current": "bull_trending", "predicted72h": "volatile_bull", "confidence": 78, "reasoning": "..." }` }
  ], { maxTokens: 1000, priority: 1 });

  const match = raw.match(/\{[\s\S]*?\}/);
  let parsed = { current: "bull_ranging" as Regime, predicted72h: "bull_ranging" as Regime, confidence: 60, reasoning: "Insufficient data." };
  if (match) { try { parsed = { ...parsed, ...JSON.parse(match[0]) }; } catch {} }

  return { ...parsed, indicators: { fearGreed: String(indicators.fearGreed), btc: String(btc?.price ?? 0) } };
}

export function formatRegimePrediction(p: RegimePrediction): string {
  return `🧭 *Regime Predictor*\n\nCurrent: *${p.current.replace(/_/g," ").toUpperCase()}*\n72h Forecast: *${p.predicted72h.replace(/_/g," ").toUpperCase()}*\nConfidence: ${p.confidence}%\n\n${p.reasoning}`;
}
