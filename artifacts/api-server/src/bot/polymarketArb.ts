/**
 * F011 — Polymarket Probability Arbitrage
 * When prediction market odds diverge from on-chain/fundamental reality → trade signal.
 * E.g.: Polymarket says 40% chance BTC > $80K by Dec but momentum says 65%.
 */
import { groqChat } from "./groqQueue";


interface PolymarketArb { market: string; polyProb: number; aiProb: number; divergence: number; direction: "buy_yes" | "buy_no" | "hold"; expectedEdge: number; }

export async function findPolymarketArbs(): Promise<PolymarketArb[]> {
  const arbs: PolymarketArb[] = [];
  try {
    const r = await fetch("https://gamma-api.polymarket.com/markets?active=true&closed=false&limit=20&order=volume24hr&ascending=false", { signal: AbortSignal.timeout(5000) });
    const d = await r.json() as any;
    const markets = Array.isArray(d) ? d : (d?.data ?? []);

    for (const mkt of markets.slice(0, 10)) {
      const question  = mkt.question ?? mkt.title ?? "";
      const polyPrice = Number(mkt.bestAsk ?? mkt.lastTradePrice ?? 0.5);

      const raw = await groqChat([
        { role: "system", content: "You are a prediction market analyst. Estimate the TRUE probability of this event. Return JSON: { probability: 0.65 }" },
        { role: "user", content: `Event: "${question}"\nPolymarket price: ${(polyPrice * 100).toFixed(1)}%\nBased on current market conditions and data, what is the true probability?` }
      ], { maxTokens: 60, priority: 2 });

      const match = raw.match(/\{[\s\S]*?\}/);
      let aiProb = polyPrice;
      if (match) { try { aiProb = JSON.parse(match[0]).probability ?? polyPrice; } catch {} }

      const div = Math.abs(aiProb - polyPrice);
      if (div > 0.10) {
        arbs.push({ market: question.slice(0, 60), polyProb: polyPrice, aiProb, divergence: div, direction: aiProb > polyPrice ? "buy_yes" : "buy_no", expectedEdge: div * 100 });
      }
    }
  } catch {}
  return arbs.sort((a, b) => b.divergence - a.divergence);
}

export function formatPolyArb(a: PolymarketArb): string {
  return `🎲 *Polymarket Arb*\n\n${a.market}\n\nPolymarket: ${(a.polyProb * 100).toFixed(0)}%\nAI estimate: ${(a.aiProb * 100).toFixed(0)}%\nDivergence: ${(a.divergence * 100).toFixed(0)}%\n\nSignal: ${a.direction === "buy_yes" ? "🟢 BUY YES" : "🔴 BUY NO"}\nExpected edge: ${a.expectedEdge.toFixed(1)}%`;
}
