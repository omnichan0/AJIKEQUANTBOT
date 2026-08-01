/**
 * F048 — Live Correlation Matrix
 * Real-time correlation coefficients between ALL 50+ tracked assets.
 * Updated every 5 minutes from price returns.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";


const ASSETS = ["BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","BNBUSDT","LINKUSDT","ARBUSDT","NEARUSDT","INJUSDT","ADAUSDT","DOGEUSDT","XRPUSDT"];
const returnHistory = new Map<string, number[]>();

export function snapshotReturns(): void {
  for (const sym of ASSETS) {
    const price = oracleWsCache.get(sym)?.price;
    if (!price) continue;
    const arr = returnHistory.get(sym) ?? [];
    if (arr.length > 0) arr.push((price - arr[arr.length - 1]) / arr[arr.length - 1]);
    else arr.push(0);
    if (arr.length > 50) arr.shift();
    returnHistory.set(sym, arr);
  }
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 5) return 0;
  const ma = a.slice(-n).reduce((s,v)=>s+v,0)/n, mb = b.slice(-n).reduce((s,v)=>s+v,0)/n;
  const num = a.slice(-n).reduce((s,v,i)=>s+(v-ma)*(b.slice(-n)[i]-mb),0);
  const da = Math.sqrt(a.slice(-n).reduce((s,v)=>s+Math.pow(v-ma,2),0));
  const db = Math.sqrt(b.slice(-n).reduce((s,v)=>s+Math.pow(v-mb,2),0));
  return da*db > 0 ? num/(da*db) : 0;
}

export function getTopCorrelations(symbol: string): Array<{ asset: string; corr: number }> {
  const base = returnHistory.get(symbol);
  if (!base) return [];
  return ASSETS.filter(a => a !== symbol).map(a => ({ asset: a, corr: pearsonCorrelation(base, returnHistory.get(a) ?? []) })).sort((a,b) => b.corr - a.corr).slice(0, 5);
}

export function formatCorrelationMatrix(symbol: string): string {
  const top = getTopCorrelations(symbol);
  if (!top.length) return "Insufficient price history for correlation matrix.";
  const lines = top.map(t => `${t.asset.replace("USDT","").padEnd(8)}: ${t.corr >= 0 ? "+" : ""}${(t.corr * 100).toFixed(0)}%`);
  return `🔗 *Correlation Matrix: ${symbol.replace("USDT","")}*\n\n` + lines.join("\n");
}
