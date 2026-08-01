/**
 * Feature N24 — AI Portfolio Optimiser (Modern Portfolio Theory)
 * Every Sunday runs MPT optimisation on user's holdings.
 * Finds the optimal weights to maximise Sharpe ratio.
 * "Increase BTC to 65%, reduce ETH to 20%, drop LINK to 5%."
 */


import { groqChat }    from "./groqQueue";


function computeReturns(prices: number[]): number[] {
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push((prices[i] - prices[i-1]) / prices[i-1]);
  }
  return returns;
}

function mean(arr: number[]): number { return arr.reduce((s,v) => s+v, 0) / arr.length; }
function std(arr: number[]): number {
  const m = mean(arr);
  return Math.sqrt(arr.reduce((s,v) => s + Math.pow(v-m,2),0) / arr.length);
}

export async function optimisePortfolio(
  _userId: number,
  holdings: Array<{ asset: string; currentWeightPct: number; priceHistory: number[] }>
): Promise<string> {
  if (holdings.length < 2) return "Need at least 2 assets to optimise portfolio.";

  const stats = holdings.map(h => {
    const returns = computeReturns(h.priceHistory);
    const mu      = mean(returns) * 252; // annualised
    const sigma   = std(returns)  * Math.sqrt(252);
    const sharpe  = sigma > 0 ? mu / sigma : 0;
    return { asset: h.asset, current: h.currentWeightPct, mu, sigma, sharpe };
  });

  const prompt =
    `Portfolio optimisation request:\n` +
    stats.map(s =>
      `${s.asset}: current ${s.current}%, annualised return ${(s.mu*100).toFixed(1)}%, vol ${(s.sigma*100).toFixed(1)}%, Sharpe ${s.sharpe.toFixed(2)}`
    ).join("\n") +
    `\n\nUsing Modern Portfolio Theory, suggest optimal weights to maximise Sharpe ratio. ` +
    `Be specific: each asset must have a concrete % allocation summing to 100. Return JSON: [{ "asset": "BTC", "weight": 65, "reason": "..." }]`;

  const raw = await groqChat([
    { role: "system", content: "You are a quantitative portfolio manager using MPT." },
    { role: "user",   content: prompt }
  ], { maxTokens: 500, priority: 1 });

  const match = raw.match(/\[[\s\S]*?\]/);
  if (!match) return "Optimisation failed — could not parse allocations.";

  try {
    const allocations = JSON.parse(match[0]) as Array<{ asset: string; weight: number; reason: string }>;
    const lines = allocations.map(a => {
      const current = holdings.find(h => h.asset === a.asset)?.currentWeightPct ?? 0;
      const delta   = a.weight - current;
      return `${delta > 0 ? "⬆️" : delta < 0 ? "⬇️" : "➡️"} ${a.asset}: ${current}% → *${a.weight}%*\n   ${a.reason}`;
    });
    return `⚖️ *MPT Portfolio Optimisation*\n\n${lines.join("\n\n")}\n\n_Rebalance via /approve_rebalance_`;
  } catch { return raw; }
}
