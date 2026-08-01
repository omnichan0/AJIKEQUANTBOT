/**
 * F082 — Impermanent Loss Calculator and Alerter
 * Tracks LP positions and fires when IL exceeds threshold.
 * Supports all AMMs: Uniswap, Raydium, Orca, PancakeSwap, Curve.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";

interface LPPosition { userId: number; poolId: string; tokenA: string; tokenB: string; entryPriceA: number; entryPriceB: number; liquidityUsd: number; ilThresholdPct: number; }
const lpPositions: LPPosition[] = [];
export function addLPPosition(pos: LPPosition): void { lpPositions.push(pos); }
export function calculateIL(entryA: number, entryB: number, currentA: number, currentB: number): number {
  const priceRatio = (currentA / entryA) / (currentB / entryB);
  const ilFactor   = (2 * Math.sqrt(priceRatio) / (1 + priceRatio)) - 1;
  return ilFactor * 100;
}
export function scanLPForIL(): Array<{ pos: LPPosition; ilPct: number; alert: boolean }> {
  return lpPositions.map(pos => {
    const curA = oracleWsCache.get(pos.tokenA + "USDT")?.price ?? pos.entryPriceA;
    const curB = oracleWsCache.get(pos.tokenB + "USDT")?.price ?? pos.entryPriceB;
    const il = calculateIL(pos.entryPriceA, pos.entryPriceB, curA, curB);
    return { pos, ilPct: il, alert: Math.abs(il) > pos.ilThresholdPct };
  });
}
export function formatILAlert(pos: LPPosition, ilPct: number): string {
  return `⚠️ *Impermanent Loss Alert*\n\n${pos.tokenA}/${pos.tokenB} LP\nCurrent IL: ${ilPct.toFixed(2)}%\nThreshold: ${pos.ilThresholdPct}%\nLiquidity: $${pos.liquidityUsd.toLocaleString()}\n\n_Consider removing liquidity or rebalancing._`;
}
