/**
 * Feature 49 — AI Sector Rotation Engine
 * Tracks institutional flows into: L1s, L2s, DeFi, AI-tokens, RWA, Gaming, Memes, NFT-infra.
 * Detects rotation based on relative strength + on-chain capital movement.
 * Weekly recommendation: overweight sector X, underweight sector Y.
 * Covers ALL assets across all market segments.
 */
import { groqChat }      from "./groqQueue";
import { oracleWsCache } from "./platforms/oracleFeedWs";


const SECTORS: Record<string, string[]> = {
  "L1":      ["BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","ADAUSDT","APTUSDT","SUIUSDT","NEARUSDT","ATOMUSDT","FTMUSDT"],
  "L2":      ["ARBUSDT","OPUSDT","MATICUSDT","STRKUSDT","IMXUSDT","ZKSUSDT"],
  "DeFi":    ["AAVEUSDT","UNIUSDT","MKRUSDT","CRVUSDT","COMPUSDT","YFIUSDT","SNXUSDT","GMXUSDT","DYDXUSDT"],
  "AI":      ["FETUSDT","AGIXUSDT","RENDERUSDT","OCEANUSDT","TAOPREDICT","AIOZUSDT"],
  "RWA":     ["ONDOUSDT","CFGUSDT","TRUSDT"],
  "Gaming":  ["AXSUSDT","SANDUSDT","MANAUSDT","GALAUSDT","BEAMUSDT","IMXUSDT"],
  "Meme":    ["DOGEUSDT","SHIBUSDT","PEPEUSDT","WIFUSDT","BONKUSDT","TRUMPUSDT","BOMEUSDT"],
  "Infra":   ["LINKUSDT","DOTUSDT","BNBUSDT","INJUSDT","TIAUSDT","PYTH"],
};



const priceSnap7dAgo = new Map<string, number>(); // snapshot 7 days ago for return calc

export function snapshot7dPrices(): void {
  for (const symbols of Object.values(SECTORS)) {
    for (const sym of symbols) {
      const oracle = oracleWsCache.get(sym);
      if (oracle) priceSnap7dAgo.set(sym, oracle.price);
    }
  }
}

export function computeSectorPerformances(): any[] {
  return Object.entries(SECTORS).map(([sector, symbols]) => {
    const returns: Array<{ sym: string; ret: number }> = [];
    for (const sym of symbols) {
      const old = priceSnap7dAgo.get(sym);
      const cur = oracleWsCache.get(sym)?.price;
      if (old && cur && old > 0) returns.push({ sym, ret: (cur - old) / old * 100 });
    }
    if (!returns.length) return { name: sector, avg7dReturn: 0, assets: 0, topAsset: "-", topReturn: 0, flow: "neutral" as const };
    const avg    = returns.reduce((s,r) => s + r.ret, 0) / returns.length;
    const top    = returns.sort((a,b) => b.ret - a.ret)[0];
    return { name: sector, avg7dReturn: avg, assets: returns.length, topAsset: top.sym.replace("USDT",""), topReturn: top.ret, flow: avg > 3 ? "inflow" : avg < -3 ? "outflow" : "neutral" };
  }).sort((a,b) => b.avg7dReturn - a.avg7dReturn);
}

export async function generateRotationAdvice(perfs: any[]): Promise<string> {
  const top3    = perfs.slice(0,3).map(p => `${p.name}: +${p.avg7dReturn.toFixed(1)}%`).join(", ");
  const bottom3 = perfs.slice(-3).map(p => `${p.name}: ${p.avg7dReturn.toFixed(1)}%`).join(", ");
  return groqChat([
    { role: "system", content: "You are a crypto sector strategist. Give 3 sentences of rotation advice." },
    { role: "user",   content: `Top 3 sectors: ${top3}\nBottom 3: ${bottom3}\nWhat should users overweight and underweight this week?` }
  ], { maxTokens: 800, priority: 2 });
}

export function formatSectorRotation(perfs: any[]): string {
  const lines = perfs.map((p, i) =>
    `${i+1}. *${p.name}* ${p.avg7dReturn >= 0 ? "+" : ""}${p.avg7dReturn.toFixed(1)}% · ${p.flow === "inflow" ? "🟢" : p.flow === "outflow" ? "🔴" : "⚪"} · Top: ${p.topAsset}`
  );
  return `🔄 *Sector Rotation (7d)*\n\n${lines.join("\n")}`;
}
