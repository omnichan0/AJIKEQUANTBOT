/**
 * F103 — Natural Language Strategy Builder
 * Describe any strategy in plain English → AJIKE converts to code + backtests.
 */
import { groqChat }    from "./groqQueue";
import { runBacktest } from "./backtester";
export async function buildStrategyFromNL(description: string): Promise<string> {
  // Step 1: Extract structured params
  const extraction = await groqChat([
    { role: "system", content: "Extract backtest parameters from a natural language strategy description. Return JSON: { symbol: 'BTCUSDT', indicator: 'RSI', period: 14, upper: 70, lower: 30, timeframe: '4h' }" },
    { role: "user", content: description }
  ], { maxTokens: 600, priority: 1 });
  const match = extraction.match(/\{[\s\S]*?\}/);
  if (!match) return "Could not parse strategy parameters. Please be more specific.";
  try {
    const params = JSON.parse(match[0]);
    const result = await runBacktest(params).catch(() => null);
    if (!result) return "Strategy parsed but backtest failed — insufficient data.";
    return `🏗️ *Strategy Built: ${description.slice(0,50)}*\n\nParameters: ${JSON.stringify(params, null, 0)}\n\nBacktest:\nWin Rate: ${result.winRate.toFixed(1)}%\nSharpe: ${result.sharpeRatio.toFixed(2)}\nTrades: ${result.totalTrades}\n\n_Use /save_strategy to activate._`;
  } catch { return "Strategy parsing error."; }
}
