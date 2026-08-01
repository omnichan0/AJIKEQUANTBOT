import { logger } from "../../lib/logger";

interface YahooChartMeta {
  regularMarketPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  symbol?: string;
}

export interface ForexQuote {
  symbol: string;
  price: number;
  previousClose: number;
  changePct: number;
  dayHigh?: number;
  dayLow?: number;
}

function toYahooSymbol(pair: string): string {
  const clean = pair.replace(/[^A-Za-z]/g, "").toUpperCase();
  return `${clean}=X`;
}

export async function getForexQuote(pair: string): Promise<ForexQuote | null> {
  const symbol = toYahooSymbol(pair);
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?range=1d&interval=5m`,
      { headers: { "User-Agent": "Mozilla/5.0" } },
    );
    if (!res.ok) {
      logger.warn({ status: res.status, symbol }, "Yahoo Finance forex quote failed");
      return null;
    }
    const data = (await res.json()) as { chart?: { result?: { meta?: YahooChartMeta }[] } };
    const meta = data.chart?.result?.[0]?.meta;
    if (!meta?.regularMarketPrice) return null;
    const prevClose = meta.previousClose ?? meta.chartPreviousClose ?? meta.regularMarketPrice;
    return {
      symbol: pair.toUpperCase(),
      price: meta.regularMarketPrice,
      previousClose: prevClose,
      changePct: prevClose ? ((meta.regularMarketPrice - prevClose) / prevClose) * 100 : 0,
      dayHigh: meta.fiftyTwoWeekHigh,
      dayLow: meta.fiftyTwoWeekLow,
    };
  } catch (err) {
    logger.error({ err, pair }, "Yahoo Finance forex fetch errored");
    return null;
  }
}

export async function getMultipleForexQuotes(pairs: string[]): Promise<ForexQuote[]> {
  const results = await Promise.all(pairs.map((p) => getForexQuote(p)));
  return results.filter((r): r is ForexQuote => r !== null);
}
