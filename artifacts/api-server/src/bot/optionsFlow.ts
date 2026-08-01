/**
 * Feature N02 — Options Flow Tracker
 * Monitors Deribit options flow for unusual call/put buying.
 * Sweeping calls above ask = bullish smart money.
 * Sweeping puts above ask = smart money hedging / shorting.
 * Data: Deribit REST (free, no auth needed for public trades).
 */
import { logger }   from "../lib/logger";


interface OptionFlow {
  instrument: string; type: "call" | "put";
  strike: number; expiry: string;
  premium: number; size: number; side: "buy" | "sell";
  aboveAsk: boolean; detectedAt: Date;
}

const flowCache: OptionFlow[] = [];

export async function fetchDeribitFlow(underlying = "BTC"): Promise<void> {
  try {
    const r = await fetch(
      `https://www.deribit.com/api/v2/public/get_last_trades_by_currency?currency=${underlying}&kind=option&count=20`,
      { signal: AbortSignal.timeout(5_000) }
    );
    const d = await r.json() as any;
    const trades = d?.result?.trades ?? [];
    for (const t of trades) {
      if (!t.instrument_name) continue;
      const isCall   = t.instrument_name.includes("-C");
      const isPut    = t.instrument_name.includes("-P");
      if (!isCall && !isPut) continue;
      const aboveAsk = t.direction === "buy" && t.price > (t.mark_price ?? t.price) * 0.99;
      flowCache.unshift({
        instrument: t.instrument_name, type: isCall ? "call" : "put",
        strike: t.instrument_name.split("-")[2] ? Number(t.instrument_name.split("-")[2]) : 0,
        expiry: t.instrument_name.split("-")[1] ?? "",
        premium: t.price, size: t.amount, side: t.direction,
        aboveAsk, detectedAt: new Date(),
      });
    }
    if (flowCache.length > 200) flowCache.splice(200);
    logger.debug({ count: trades.length }, "[optionsFlow] Fetched");
  } catch (err) {
    logger.warn({ err }, "[optionsFlow] Fetch failed");
  }
}

export function getUnusualFlow(): OptionFlow[] {
  return flowCache.filter(f => f.aboveAsk && f.size > 10);
}

export function formatOptionsFlowSummary(): string {
  const unusual = getUnusualFlow(); // no ceiling — show all unusual flow
  if (!unusual.length) return "No unusual options flow detected recently.";
  const lines = unusual.map(f =>
    `${f.type === "call" ? "🟢 CALL" : "🔴 PUT"} ${f.instrument} — ${f.size} contracts @ $${f.premium.toFixed(4)} ${f.aboveAsk ? "⚡ above ask" : ""}`
  );
  return `📊 *Unusual Options Flow*\n\n${lines.join("\n")}`;
}
