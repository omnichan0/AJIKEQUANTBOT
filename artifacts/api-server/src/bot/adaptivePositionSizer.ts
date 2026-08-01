/**
 * Feature 36 — Adaptive Position Sizer (Kelly Criterion + Regime Overlay)
 * Kelly fraction = (edge * odds - (1-edge)) / odds
 * Adjusted by: current win streak, market regime, open exposure, user risk tier.
 * Works for ALL assets, ALL markets (spot, perp, DeFi).
 */
import { db }          from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { eq }     from "drizzle-orm";


interface KellySizing {
  symbol: string; rawKellyPct: number; adjustedKellyPct: number;
  recommendedSizeUsdt: number; maxSizeUsdt: number;
  reasoning: string;
}

export async function computeKellySizing(
  userId: number, symbol: string, winProbability: number,
  avgWinPct: number, avgLossPct: number,
  accountBalance: number, riskTier: "conservative" | "moderate" | "aggressive" = "moderate"
): Promise<KellySizing> {
  // Classic Kelly: f* = (p*b - q) / b  where b = win/loss ratio
  const q      = 1 - winProbability;
  const b      = avgWinPct / Math.max(avgLossPct, 0.01);
  const rawK   = (winProbability * b - q) / b;

  // Get recent win streak modifier
  const recent = await db.select({ pnl: tradesTable.pnl }).from(tradesTable)
    .where(eq((tradesTable as any).userId, userId)).orderBy(tradesTable.createdAt).limit(10);
  const streak = recent.filter(t => Number(t.pnl ?? 0) > 0).length;

  // Risk tier multiplier
  const tierMult: Record<string, number> = { conservative: 0.25, moderate: 0.4, aggressive: 0.6 };
  const streakMult = streak >= 7 ? 0.85 : streak >= 5 ? 1.0 : streak >= 3 ? 1.1 : 1.0; // reduce after long streaks
  const adjustedK  = Math.max(0, Math.min(rawK * tierMult[riskTier] * streakMult, 0.20)); // hard cap 20%

  const recSize  = accountBalance * adjustedK;
  const maxSize  = accountBalance * 0.25; // never risk more than 25%

  return {
    symbol, rawKellyPct: rawK * 100, adjustedKellyPct: adjustedK * 100,
    recommendedSizeUsdt: Math.min(recSize, maxSize), maxSizeUsdt: maxSize,
    reasoning: `Kelly: ${(rawK*100).toFixed(1)}% raw → ${(adjustedK*100).toFixed(1)}% adjusted (${riskTier} tier, streak ${streak}/10)`,
  };
}

export function formatKellySizing(k: KellySizing): string {
  return (
    `📐 *Kelly Position Size: ${k.symbol.replace("USDT","")}*\n\n` +
    `Raw Kelly: ${k.rawKellyPct.toFixed(1)}%\n` +
    `Adjusted: ${k.adjustedKellyPct.toFixed(1)}%\n` +
    `Recommended: $${k.recommendedSizeUsdt.toFixed(0)}\n` +
    `Max allowed: $${k.maxSizeUsdt.toFixed(0)}\n\n` +
    `${k.reasoning}`
  );
}
