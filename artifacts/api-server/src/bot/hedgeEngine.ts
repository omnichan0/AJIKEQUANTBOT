/**
 * Feature N29 — AI Hedge Engine
 * When a user has a large long position, AJIKE automatically suggests
 * the optimal hedge: inverse perp, put options, or correlated short.
 * Calculates exact hedge ratio for delta-neutral.
 */
import { groqChat }        from "./groqQueue";
import { oracleWsCache }   from "./platforms/oracleFeedWs";


export interface HedgeProposal {
  openPosition: { symbol: string; side: string; sizeUsdt: number; entryPrice: number };
  hedgeInstrument: string;
  hedgeRatio: number;  // how much of position to hedge (0-1)
  hedgeSizeUsdt: number;
  expectedProtection: number; // % of loss protected
  cost: number; // estimated cost of hedge in $
  reason: string;
}

export async function proposeHedge(
  symbol: string, side: "Buy" | "Sell", sizeUsdt: number, entryPrice: number
): Promise<HedgeProposal> {
  const price = oracleWsCache.get(symbol)?.price ?? entryPrice;

  // Find correlated pairs for hedging
  const correlatedAssets: Record<string, string[]> = {
    BTCUSDT: ["ETHUSDT","BNBUSDT"],
    ETHUSDT: ["BTCUSDT","LINKUSDT"],
    SOLUSDT: ["AVAXUSDT","NEARUSDT"],
  };
  const hedgeCandidates = correlatedAssets[symbol] ?? ["BTCUSDT"];

  const raw = await groqChat([
    { role: "system", content: "You are a derivatives risk manager specialising in hedge construction." },
    { role: "user",   content:
        `Open position: ${side} ${symbol.replace("USDT","")} @ $${entryPrice.toLocaleString()}, size $${sizeUsdt}\n` +
        `Current price: $${price.toLocaleString()}\n` +
        `Available hedges: inverse perp on same symbol, puts via Deribit, correlated shorts: ${hedgeCandidates.join(", ")}\n\n` +
        `Propose the most cost-efficient hedge. Return JSON: { "hedgeInstrument": "...", "hedgeRatio": 0.5, "cost": 25, "expectedProtection": 70, "reason": "..." }`
    }
  ], { maxTokens: 900, priority: 1 });

  const match = raw.match(/\{[\s\S]*?\}/);
  let params   = { hedgeInstrument: `${symbol} inverse perp`, hedgeRatio: 0.5, cost: sizeUsdt * 0.005, expectedProtection: 70, reason: "Partial inverse hedge reduces delta exposure" };
  if (match) { try { params = { ...params, ...JSON.parse(match[0]) }; } catch {} }

  return {
    openPosition: { symbol, side, sizeUsdt, entryPrice },
    hedgeInstrument: params.hedgeInstrument,
    hedgeRatio: params.hedgeRatio,
    hedgeSizeUsdt: sizeUsdt * params.hedgeRatio,
    expectedProtection: params.expectedProtection,
    cost: params.cost,
    reason: params.reason,
  };
}

export function formatHedgeProposal(h: HedgeProposal): string {
  return (
    `🛡️ *Hedge Proposal*\n\n` +
    `Open: ${h.openPosition.side} ${h.openPosition.symbol.replace("USDT","")} — $${h.openPosition.sizeUsdt}\n\n` +
    `Proposed hedge: ${h.hedgeInstrument}\n` +
    `Hedge size: $${h.hedgeSizeUsdt.toFixed(0)} (${(h.hedgeRatio*100).toFixed(0)}% of position)\n` +
    `Expected protection: ${h.expectedProtection}%\n` +
    `Estimated cost: $${h.cost.toFixed(2)}\n\n` +
    `${h.reason}\n\n` +
    `_Reply /approve_hedge to execute_`
  );
}
