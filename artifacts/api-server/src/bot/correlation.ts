/**
 * Asset Correlation Scanner — ALL asset pairs
 * /correlate BTC ETH 30d
 * /correlate SOL AVAX 7d
 */
import { getExchangeClient } from "./exchanges";
import { logger }            from "../lib/logger";

function pearson(a: number[], b: number[]): number {
  const n    = Math.min(a.length, b.length);
  const ma   = a.slice(-n).reduce((s, x) => s + x, 0) / n;
  const mb   = b.slice(-n).reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const ea = a[i]! - ma, eb = b[i]! - mb;
    num += ea * eb; da += ea * ea; db += eb * eb;
  }
  return num / (Math.sqrt(da) * Math.sqrt(db) || 1);
}

function returns(prices: number[]): number[] {
  return prices.slice(1).map((p, i) => (p - prices[i]!) / prices[i]!);
}

export async function correlateAssets(symbolA: string, symbolB: string, days: number): Promise<string> {
  try {
    const client   = getExchangeClient("bybit");
    const limit    = Math.min(days * 24, 1000);  // hourly candles
    const [candlesA, candlesB] = await Promise.all([
      client.getPublicKlineHistory(symbolA.toUpperCase().endsWith("USDT") ? symbolA.toUpperCase() : `${symbolA.toUpperCase()}USDT`, "60", limit),
      client.getPublicKlineHistory(symbolB.toUpperCase().endsWith("USDT") ? symbolB.toUpperCase() : `${symbolB.toUpperCase()}USDT`, "60", limit),
    ]);
    const closesA  = candlesA.map((k) => k.close);
    const closesB  = candlesB.map((k) => k.close);
    if (closesA.length < 10 || closesB.length < 10) {
      return "Not enough historical data for one of those symbols — check the ticker and try again.";
    }
    const rA       = returns(closesA);
    const rB       = returns(closesB);
    const corr     = pearson(rA, rB);
    const corrPct  = Math.round(corr * 100);

    const label    = corr > 0.8 ? "🔴 Highly correlated — same directional risk"
                  : corr > 0.5 ? "🟡 Moderate correlation"
                  : corr > 0.2 ? "🟢 Low correlation — good diversification"
                  : corr < -0.2 ? "🟢 Negative correlation — natural hedge"
                  : "⚪ Near zero — independent assets";

    return (
      `📊 *Correlation: ${symbolA.replace("USDT","")} ↔ ${symbolB.replace("USDT","")}*\n\n` +
      `Period: ${days} days\n` +
      `Correlation: *${corrPct}%*\n\n${label}\n\n` +
      `${corr > 0.7 ? "⚠️ Warning: If you hold both, you're not diversified — your exposure is doubled." : "✅ These assets move somewhat independently."}`
    );
  } catch (err) {
    logger.warn({ err }, "[correlation] Failed");
    return "Couldn't compute correlation — check symbol names and try again.";
  }
}
