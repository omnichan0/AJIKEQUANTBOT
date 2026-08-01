/**
 * Feature N32 — Cross-Exchange Arbitrage Scanner
 * Monitors price differences between Bybit, Binance (inferred), OKX for same asset.
 * Spread > 0.15% = arb opportunity. Executes buy on cheap, sell on expensive.
 * Accounts for fee structure. Net arb must be > 0.05% after fees.
 */
import { oracleWsCache } from "./platforms/oracleFeedWs";


interface ArbOpportunity {
  symbol: string; buyExchange: string; sellExchange: string;
  buyPrice: number; sellPrice: number; grossSpreadPct: number;
  estimatedFeesPct: number; netSpreadPct: number;
  sizeUsdt: number; estimatedProfitUsdt: number;
}

const EXCHANGE_FEES: Record<string, number> = { bybit: 0.055, binance: 0.05, okx: 0.05 };

// OKX free REST endpoint
async function fetchOkxPrice(symbol: string): Promise<number | null> {
  try {
    const inst = symbol.replace("USDT", "-USDT");
    const r = await fetch(`https://www.okx.com/api/v5/market/ticker?instId=${inst}-SWAP`, { signal: AbortSignal.timeout(3_000) });
    const d = await r.json() as any;
    return Number(d?.data?.[0]?.last ?? 0) || null;
  } catch { return null; }
}

export async function scanCrossExchangeArb(sizeUsdt = 1000): Promise<ArbOpportunity[]> {
  const symbols  = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "AVAXUSDT"];
  const opps: ArbOpportunity[] = [];

  for (const symbol of symbols) {
    const bybitPrice = oracleWsCache.get(symbol)?.price;
    const okxPrice   = await fetchOkxPrice(symbol).catch(() => null);

    if (!bybitPrice || !okxPrice) continue;

    const prices: Array<[string, number]> = [["bybit", bybitPrice], ["okx", okxPrice]];
    const cheap     = prices.reduce((a, b) => a[1] < b[1] ? a : b);
    const expensive = prices.reduce((a, b) => a[1] > b[1] ? a : b);

    const grossSpreadPct    = (expensive[1] - cheap[1]) / cheap[1] * 100;
    const estimatedFeesPct  = (EXCHANGE_FEES[cheap[0]] ?? 0.05) + (EXCHANGE_FEES[expensive[0]] ?? 0.05);
    const netSpreadPct      = grossSpreadPct - estimatedFeesPct;

    if (netSpreadPct < 0.05) continue;

    opps.push({
      symbol, buyExchange: cheap[0], sellExchange: expensive[0],
      buyPrice: cheap[1], sellPrice: expensive[1],
      grossSpreadPct, estimatedFeesPct, netSpreadPct,
      sizeUsdt, estimatedProfitUsdt: sizeUsdt * netSpreadPct / 100,
    });
  }
  return opps.sort((a,b) => b.netSpreadPct - a.netSpreadPct);
}

export function formatArbOpportunity(arb: ArbOpportunity): string {
  return (
    `💸 *Cross-Exchange Arb: ${arb.symbol.replace("USDT","")}*\n\n` +
    `Buy: ${arb.buyExchange} @ $${arb.buyPrice.toLocaleString()}\n` +
    `Sell: ${arb.sellExchange} @ $${arb.sellPrice.toLocaleString()}\n\n` +
    `Gross spread: ${arb.grossSpreadPct.toFixed(3)}%\n` +
    `After fees: ${arb.netSpreadPct.toFixed(3)}%\n` +
    `Est. profit on $${arb.sizeUsdt}: $${arb.estimatedProfitUsdt.toFixed(3)}`
  );
}
