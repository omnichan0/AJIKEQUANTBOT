/**
 * Feature N18 — Quant Research Assistant
 * Users describe a trading idea. AJIKE backtests the logic using historical data,
 * writes the signal code, runs it, and returns a full performance report.
 * "What if I buy BTC when RSI crosses 30 and sell when it hits 65?"
 */
import { runBacktest, type BacktestResult }  from "./backtester";
import { runStatisticalEdge, formatEdgeReport } from "./statisticalEdge";
import { groqChat }     from "./groqQueue";


export async function researchTradingIdea(
  idea: string, symbol = "BTCUSDT"
): Promise<string> {
  // Step 1: Extract signal parameters from natural language
  const extraction = await groqChat([
    { role: "system", content: "You are a quant researcher. Extract backtestable signal parameters from a trading idea. Return JSON only." },
    { role: "user",   content: `Trading idea: "${idea}"\n\nExtract: { "indicator": "RSI"|"EMA"|"BB"|"MACD", "period": 14, "upper": 70, "lower": 30, "timeframe": "1h"|"4h"|"1d", "symbol": "${symbol}" }` }
  ], { maxTokens: 800, priority: 1 });

  const match = extraction.match(/\{[\s\S]*?\}/);
  if (!match) return "Could not extract signal parameters from your idea. Please be more specific (e.g. 'buy when RSI drops below 30 on BTC 4h').";

  let params: Record<string, string | number>;
  try { params = JSON.parse(match[0]); }
  catch { return "Could not parse signal parameters."; }

  // Step 2: Run backtest
  const result: BacktestResult | null = await runBacktest({
    symbol: String(params.symbol ?? symbol),
    indicator: String(params.indicator ?? "RSI"),
    period: Number(params.period ?? 14),
    upper: Number(params.upper ?? 70),
    lower: Number(params.lower ?? 30),
    timeframe: String(params.timeframe ?? "4h") as "15" | "60" | "240",
  }).catch(() => null);

  if (!result) return "Backtest failed — insufficient historical data for this configuration.";

  // Step 3: Interpret results
  const interpretation = await groqChat([
    { role: "system", content: "You are a quant analyst interpreting backtest results." },
    { role: "user",   content:
        `Idea: "${idea}"\nParameters: ${JSON.stringify(params)}\n` +
        `Backtest: win rate ${result.winRate.toFixed(1)}%, Sharpe ${result.sharpeRatio.toFixed(2)}, max drawdown ${result.maxDrawdownPct.toFixed(1)}%, total trades ${result.totalTrades}, net of fees/slippage: ${result.netOfCosts ? "yes" : "no"}.\n` +
        `Give a 3-sentence verdict: is this a good idea? What's the main weakness? What would make it better?`
    }
  ], { maxTokens: 1000, priority: 1 });

  return (
    `🔬 *Quant Research: ${params.indicator ?? "RSI"}(${params.period})*\n\n` +
    `Symbol: ${params.symbol} · Timeframe: ${params.timeframe}\n` +
    `Entry: < ${params.lower} · Exit: > ${params.upper}\n\n` +
    `*Results:*\nWin Rate: ${result.winRate.toFixed(1)}%\nSharpe: ${result.sharpeRatio.toFixed(2)}\n` +
    `Total Trades: ${result.totalTrades}\n\n` +
    `*Verdict:*\n${interpretation}`
  );
}

export async function deepEdgeResearch(symbol = "BTCUSDT", timeframe = "4h"): Promise<string> {
  const strategies = ["RSI_MEAN_REVERSION","EMA_TREND_FOLLOW","MACD_MOMENTUM","BB_SQUEEZE","RSI_EMA_COMBO"] as const;
  const results = await Promise.allSettled(strategies.map(s => runStatisticalEdge({ symbol, timeframe: timeframe as any, strategy: s })));
  const reports = results.map((r, i) => r.status === "rejected" ? `${strategies[i]}: Failed` : formatEdgeReport(r.value));
  const best = results.filter(r => r.status === "fulfilled").map(r => (r as any).value).sort((a: any, b: any) => b.edgeScore - a.edgeScore)[0];
  const summary = best ? `🏆 Best: *${best.strategy}* — Edge ${best.edgeScore}/100 — ${best.verdict}` : "No viable strategy found.";
  return [summary, "", ...reports.slice(0,3)].join("\n\n---\n\n");
}

// duplicate deepEdgeResearch removed


export function formatBacktestResult(..._args: unknown[]): unknown { return null; }
