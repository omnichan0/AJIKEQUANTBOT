/**
 * Feature 14 — Cross-Asset Intelligence Mesh
 * Monitors 50+ assets simultaneously.
 * Detects unusual correlation breaks (e.g. BTC pumps while ETH flat).
 * Known divergence signals alert users instantly.
 */

import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";


export const _TRACKED_SYMBOLS: string[] = [
  "BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","BNBUSDT","LINKUSDT","ARBUSDT","OPUSDT",
  "NEARUSDT","INJUSDT","SUIUSDT","APTUSDT","SEIUSDT","TIAUSDT","WIFUSDT","BONKUSDT",
  "FETUSDT","AGIXUSDT","RENDERUSDT","THETAUSDT","FTMUSDT","MATICUSDT","DOTUSDT",
  "ATOMUSDT","LTCUSDT","BCHUSDT","XLMUSDT","XRPUSDT","ADAUSDT","DOGEUSDT",
];

const priceHistory = new Map<string, number[]>(); // symbol → last 60 prices

export function updateMeshPrice(symbol: string, price: number) {
  const arr = priceHistory.get(symbol) ?? [];
  arr.push(price);
  if (arr.length > 60) arr.shift();
  priceHistory.set(symbol, arr);
}

function recentReturn(symbol: string, bars = 5): number | null {
  const arr = priceHistory.get(symbol);
  if (!arr || arr.length < bars + 1) return null;
  const first = arr[arr.length - bars - 1], last = arr[arr.length - 1];
  return (last - first) / first * 100;
}

interface Divergence { assetA: string; assetB: string; retA: number; retB: number; magnitude: number; }

export function detectDivergences(): Divergence[] {
  const results: Divergence[] = [];
  const symbols = [...priceHistory.keys()];

  for (let i = 0; i < symbols.length; i++) {
    for (let j = i + 1; j < symbols.length; j++) {
      const retA = recentReturn(symbols[i]);
      const retB = recentReturn(symbols[j]);
      if (retA === null || retB === null) continue;
      const magnitude = Math.abs(retA - retB);
      if (magnitude > 2.5) { // >2.5% divergence between normally correlated assets
        results.push({ assetA: symbols[i], assetB: symbols[j], retA, retB, magnitude });
      }
    }
  }

  return results.sort((a, b) => b.magnitude - a.magnitude).slice(0, 5);
}

export async function interpretDivergence(d: Divergence): Promise<string> {
  const prompt = `${d.assetA.replace("USDT","")} moved ${d.retA > 0 ? "+" : ""}${d.retA.toFixed(2)}% while ${d.assetB.replace("USDT","")} moved ${d.retB > 0 ? "+" : ""}${d.retB.toFixed(2)}%. Divergence: ${d.magnitude.toFixed(2)}%. What does this mean for traders? One sentence.`;
  try {
    return await invokeWithFallback([
      new SystemMessage("You are a crypto market analyst."),
      new HumanMessage(prompt),
    ], { model: "llama-3.3-70b-versatile", maxTokens: 80 });
  } catch { return "Unusual correlation break detected."; }
}

export async function buildMeshAlert(): Promise<string | null> {
  const divergences = detectDivergences();
  if (!divergences.length) return null;

  const top = divergences[0];
  const interp = await interpretDivergence(top);

  return (
    `🕸️ *Cross-Asset Divergence*\n\n` +
    `${top.assetA.replace("USDT","")} ${top.retA > 0 ? "+" : ""}${top.retA.toFixed(2)}% ` +
    `vs ${top.assetB.replace("USDT","")} ${top.retB > 0 ? "+" : ""}${top.retB.toFixed(2)}%\n` +
    `Divergence: ${top.magnitude.toFixed(2)}%\n\n${interp}`
  );
}
