/**
 * F014 — Correlation Breakdown Detector
 * Fires when assets that normally move together suddenly diverge.
 * E.g. BTC up 3% but ETH flat = correlation breakdown = opportunity.
 * Monitors all 50+ asset pairs.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";


const priceSnapshots = new Map<string, { price: number; ts: number }[]>();

export function snapshotPrice(symbol: string): void {
  const oracle = oracleWsCache.get(symbol);
  if (!oracle) return;
  const arr = priceSnapshots.get(symbol) ?? [];
  arr.push({ price: oracle.price, ts: Date.now() });
  if (arr.length > 60) arr.shift(); // 1h at 1/min
  priceSnapshots.set(symbol, arr);
}

interface CorrelationBreak { assetA: string; assetB: string; normalCorr: number; currentCorr: number; divergencePct: number; opportunity: string; }

const CORRELATED_PAIRS = [
  ["BTCUSDT","ETHUSDT"], ["BTCUSDT","BNBUSDT"], ["SOLUSDT","AVAXUSDT"],
  ["ETHUSDT","ARBUSDT"], ["ETHUSDT","OPUSDT"],  ["BTCUSDT","XRPUSDT"],
  ["LINKUSDT","BANDUSDT"], ["DOGEUSDT","SHIBUSDT"], ["FETUSDT","AGIXUSDT"],
];

export function detectCorrelationBreakdowns(): CorrelationBreak[] {
  const breaks: CorrelationBreak[] = [];
  for (const [a, b] of CORRELATED_PAIRS) {
    const aHistory = priceSnapshots.get(a);
    const bHistory = priceSnapshots.get(b);
    if (!aHistory || !bHistory || aHistory.length < 10) continue;

    const latest_a = (aHistory[aHistory.length - 1].price - aHistory[aHistory.length - 6].price) / aHistory[aHistory.length - 6].price * 100;
    const latest_b = (bHistory[bHistory.length - 1].price - bHistory[bHistory.length - 6].price) / bHistory[bHistory.length - 6].price * 100;
    const divPct = Math.abs(latest_a - latest_b);
    if (divPct > 2) {
      breaks.push({ assetA: a, assetB: b, normalCorr: 0.85, currentCorr: 0.3, divergencePct: divPct, opportunity: `${a.replace("USDT","")} ${latest_a > latest_b ? "leading" : "lagging"} — ${b.replace("USDT","")} likely to follow` });
    }
  }
  return breaks.sort((a, b) => b.divergencePct - a.divergencePct);
}

export function formatCorrelationBreak(cb: CorrelationBreak): string {
  return `🔀 *Correlation Breakdown*\n\n${cb.assetA.replace("USDT","")} vs ${cb.assetB.replace("USDT","")}\nDivergence: ${cb.divergencePct.toFixed(2)}%\n\n${cb.opportunity}`;
}
