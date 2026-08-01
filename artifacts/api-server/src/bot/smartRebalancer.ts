/**
 * Feature 33 — Smart Rebalancer
 * Every Sunday: reviews each user's wallet distribution,
 * auto-proposes a rebalance to preferred allocation with one-tap approval.
 */
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";




export async function proposeRebalance(
  _userId: number,
  wallet: { assets: Array<{ symbol: string; usdValue: number }> },
  preferredAllocation: Record<string, number>, // e.g. { BTC: 50, ETH: 30, USDT: 20 }
  notifyUser: (msg: string) => Promise<void>
): Promise<void> {
  const total = wallet.assets.reduce((s, a) => s + a.usdValue, 0);
  const current: Record<string, number> = {};
  wallet.assets.forEach(a => { current[a.symbol] = (a.usdValue / total) * 100; });

  const proposal = await invokeWithFallback([
    new SystemMessage("You are a portfolio rebalancing advisor."),
    new HumanMessage(
      `Current allocation: ${JSON.stringify(current)}\n` +
      `Target allocation: ${JSON.stringify(preferredAllocation)}\n` +
      `Total portfolio: $${total.toFixed(2)}\n\n` +
      `List specific trades needed to rebalance. Return as bullet points with: sell X of A, buy Y of B. Keep it under 5 trades.`
    ),
  ], { model: "llama-3.3-70b-versatile", maxTokens: 300 });

  await notifyUser(
    `⚖️ *Weekly Rebalance Proposal*\n\n${proposal}\n\nTotal portfolio: $${total.toFixed(2)}\n\n_Reply /approve_rebalance to execute or ignore to skip._`
  );
}
