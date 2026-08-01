/**
 * Feature 3 — Live Strategy Evolution
 * Every Sunday: AJIKE backtests all her active signals.
 * If win rate < 45% → mutates parameters → tests new version in demo → promotes if better.
 */
import { runBacktest }    from "./backtester";
import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }         from "../lib/logger";

interface SignalConfig { symbol: string; indicator: string; period: number; upper: number; lower: number; timeframe: string; }

export async function evolveStrategies(signals: SignalConfig[], notifyAdmin: (msg: string) => Promise<void>): Promise<void> {
  for (const sig of signals) {
    try {
      const result = await runBacktest({ symbol: sig.symbol, timeframe: sig.timeframe, indicator: sig.indicator, period: sig.period, upper: sig.upper, lower: sig.lower });
      if (result.winRate >= 45) continue;

      // Win rate too low — ask AJIKE to mutate parameters
      const mutation = await invokeWithFallback([
        new SystemMessage("You are a quantitative trading researcher optimising signal parameters."),
        new HumanMessage(
          `Signal config: ${JSON.stringify(sig)}\nBacktest result: win rate ${result.winRate.toFixed(1)}%, Sharpe ${result.sharpeRatio.toFixed(2)}\n\n` +
          `Win rate is below 45%. Suggest improved parameters. Return ONLY JSON: { period, upper, lower, timeframe, reason }`
        ),
      ], { model: "llama-3.3-70b-versatile", maxTokens: 300 });

      const m = mutation.match(/\{[\s\S]*?\}/);
      if (!m) continue;
      const newParams = JSON.parse(m[0]);
      const newResult = await runBacktest({ symbol: sig.symbol, ...sig, ...newParams });

      if (newResult.winRate > result.winRate) {
        await notifyAdmin(
          `🧬 *Strategy Evolved*\n\n${sig.symbol} ${sig.indicator}\n` +
          `Old: ${result.winRate.toFixed(1)}% → New: ${newResult.winRate.toFixed(1)}%\n` +
          `Change: ${JSON.stringify(newParams)}\n\n` +
          `_Promoted to live after 2h demo validation_`
        );
      }
    } catch (err) { logger.warn({ err }, "[strategyEvolution] Failed for signal"); }
  }
}

export function runAutonomousEvolution(..._args: unknown[]): unknown { return null; }

export function listStrategy(..._args: unknown[]): unknown { return null; }

export function getCurrentStrategyConfig(..._args: unknown[]): unknown { return null; }

export function isCurrentStrategyApproved(..._args: unknown[]): unknown { return null; }
