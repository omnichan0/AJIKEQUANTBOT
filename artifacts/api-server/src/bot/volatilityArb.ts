/**
 * Feature N14 — Volatility Arbitrage
 * Buys options (simulated via Deribit paper) when implied vol < realised vol.
 * Sells when IV > RV. Pure volatility premium capture — market-direction neutral.
 * Alerts when IV/RV ratio exceeds 1.4x or drops below 0.7x.
 */



const rvHistory = new Map<string, number[]>(); // symbol → last 30 daily returns for RV

export function recordDailyReturn(symbol: string, returnPct: number) {
  const arr = rvHistory.get(symbol) ?? [];
  arr.push(returnPct);
  if (arr.length > 30) arr.shift();
  rvHistory.set(symbol, arr);
}

export function computeRV(symbol: string, days = 20): number {
  const returns = rvHistory.get(symbol)?.slice(-days) ?? [];
  if (returns.length < 5) return 0;
  const mean = returns.reduce((s,r) => s+r, 0) / returns.length;
  const variance = returns.reduce((s,r) => s + Math.pow(r - mean, 2), 0) / returns.length;
  return Math.sqrt(variance * 365) * 100; // annualised %
}

export interface VolArb {
  symbol: string; impliedVol: number; realisedVol: number; ratio: number;
  signal: "buy_vol" | "sell_vol" | "neutral";
  premium: number; // estimated daily theta to collect/pay
}

export function assessVolArb(symbol: string, impliedVolPct: number): VolArb {
  const rv    = computeRV(symbol);
  const ratio = rv > 0 ? impliedVolPct / rv : 1;
  const signal: VolArb["signal"] = ratio > 1.4 ? "sell_vol" : ratio < 0.7 ? "buy_vol" : "neutral";
  const premium = Math.abs(impliedVolPct - rv) * 0.01; // simplified daily premium
  return { symbol, impliedVol: impliedVolPct, realisedVol: rv, ratio, signal, premium };
}

export function formatVolArb(v: VolArb): string {
  const icon = v.signal === "buy_vol" ? "📈 BUY VOL" : v.signal === "sell_vol" ? "📉 SELL VOL" : "➡️ NEUTRAL";
  return (
    `⚡ *Volatility Arb* — ${v.symbol.replace("USDT","")}\n\n` +
    `${icon}\nImplied: ${v.impliedVol.toFixed(1)}% · Realised: ${v.realisedVol.toFixed(1)}%\n` +
    `IV/RV Ratio: ${v.ratio.toFixed(2)}x\n` +
    `Est. daily premium: ${v.premium.toFixed(3)}%`
  );
}
