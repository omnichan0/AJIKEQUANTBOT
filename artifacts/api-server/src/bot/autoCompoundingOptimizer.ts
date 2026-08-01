/**
 * F081 — Auto-Compounding Yield Optimizer
 * Automatically moves assets between DeFi protocols for highest APY.
 * Monitors: Aave, Compound, Lido, Jito, Pendle, Yearn via DeFiLlama.
 * Accounts for gas costs in move decision.
 */

interface YieldProtocol { name: string; chain: string; asset: string; apy: number; tvlUsd: number; safetyScore: number; }
let yieldSnapshot: YieldProtocol[] = [];

export async function fetchAllYields(): Promise<YieldProtocol[]> {
  try {
    const r = await fetch("https://yields.llama.fi/pools", { signal: AbortSignal.timeout(8000) });
    const d = await r.json() as any;
    yieldSnapshot = (d?.data ?? []).filter((p: any) => Number(p.apy ?? 0) > 0 && Number(p.tvlUsd ?? 0) > 10_000_000)
      .map((p: any): YieldProtocol => ({ name: p.project, chain: p.chain, asset: p.symbol, apy: Number(p.apy), tvlUsd: Number(p.tvlUsd), safetyScore: Math.min(100, Number(p.tvlUsd) / 1_000_000) }))
      .sort((a: YieldProtocol, b: YieldProtocol) => b.apy - a.apy); // no ceiling — show all protocols
    return yieldSnapshot;
  } catch { return []; }
}

export function findBestYield(asset: string): YieldProtocol | null {
  return yieldSnapshot.find(p => p.asset.toUpperCase().includes(asset.toUpperCase())) ?? null;
}

export function shouldMove(currentApy: number, newApy: number, amountUsd: number, gasCostUsd = 5): boolean {
  const annualGain = amountUsd * (newApy - currentApy) / 100;
  return annualGain > gasCostUsd * 12;
}

export function formatYieldOpportunity(p: YieldProtocol): string {
  return `🌾 *Best Yield: ${p.asset}*\n\nProtocol: ${p.name} (${p.chain})\nAPY: ${p.apy.toFixed(2)}%\nTVL: $${(p.tvlUsd/1e6).toFixed(0)}M\nSafety: ${p.safetyScore.toFixed(0)}/100`;
}
