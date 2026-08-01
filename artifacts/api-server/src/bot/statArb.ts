/**
 * F024 — Statistical Arbitrage Engine
 * Pairs trading between correlated assets. Long BNB, short ETH when z-score diverges.
 * Monitors 20 correlated pairs. Z-score > 2 = signal.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";


const PAIRS = [["BTCUSDT","ETHUSDT"],["BNBUSDT","ETHUSDT"],["SOLUSDT","AVAXUSDT"],["ARBUSDT","OPUSDT"],["FETUSDT","AGIXUSDT"],["DOGEUSDT","SHIBUSDT"]];
const spreadHistory = new Map<string, number[]>();

export function recordSpread(a: string, b: string): void {
  const pa = oracleWsCache.get(a)?.price ?? 0;
  const pb = oracleWsCache.get(b)?.price ?? 0;
  if (!pa || !pb) return;
  const key = `${a}/${b}`;
  const spread = Math.log(pa / pb);
  const arr = spreadHistory.get(key) ?? [];
  arr.push(spread);
  if (arr.length > 100) arr.shift();
  spreadHistory.set(key, arr);
}

interface StatArbSignal { pairA: string; pairB: string; zScore: number; longAsset: string; shortAsset: string; confidence: number; }

export function detectStatArbSignals(): StatArbSignal[] {
  const signals: StatArbSignal[] = [];
  for (const [a, b] of PAIRS) {
    const key = `${a}/${b}`;
    const arr = spreadHistory.get(key);
    if (!arr || arr.length < 20) continue;
    const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
    const std  = Math.sqrt(arr.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / arr.length);
    const cur  = arr[arr.length - 1];
    const z    = std > 0 ? (cur - mean) / std : 0;
    if (Math.abs(z) > 2) {
      signals.push({ pairA: a, pairB: b, zScore: z, longAsset: z < 0 ? a : b, shortAsset: z < 0 ? b : a, confidence: Math.min(95, Math.abs(z) * 30) });
    }
  }
  return signals.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));
}

export function formatStatArb(s: StatArbSignal): string {
  return `⚖️ *Stat Arb: ${s.pairA.replace("USDT","")}/${s.pairB.replace("USDT","")}*\n\nZ-score: ${s.zScore.toFixed(2)}\n🟢 Long: ${s.longAsset.replace("USDT","")}\n🔴 Short: ${s.shortAsset.replace("USDT","")}\nConfidence: ${s.confidence}%\n\n_Mean reversion expected._`;
}
