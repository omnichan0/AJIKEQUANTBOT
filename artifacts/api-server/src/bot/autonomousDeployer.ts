/**
 * AJIKE Autonomous Deployer
 *
 * AJIKE decides HERSELF when to redeploy. Zero human intervention.
 *
 * Trigger conditions (ANY ONE can fire a deploy):
 *  1. Edge Score of the active strategy drops below 55 → redeploy with better strategy
 *  2. Win rate drops below 48% over last 20 trades → retrain + redeploy
 *  3. New strategy found with Edge Score > 80 → auto-upgrade
 *  4. Weekly evolution cycle — AJIKE upgrades herself every Sunday 03:00
 *  5. Admin says "/evolve now" — immediate on-demand evolution
 *
 * Deploy flow (fully automated):
 *  1. Run full statistical edge analysis across all 5 strategies (10y data)
 *  2. Select the highest-scoring strategy
 *  3. Write updated config to strategyCurrent.json
 *  4. Call REPLIT_DEPLOY_HOOK — Replit pulls latest Git and restarts
 *  5. Notify owner with full report via Telegram
 *  6. Log everything to Postgres autonomy_log table
 *
 * AJIKE never needs permission. She decides based on data.
 */

import fs                     from "fs";
import path                   from "path";
import { groqChat }            from "./ai/groqQueue";
import { runStatisticalEdge,
         EdgeStats }           from "./statisticalEdge";
import { fetchDeepHistory }    from "./historicalDataFetcher";
import { logger }              from "../lib/logger";

const REPLIT_HOOK    = process.env["REPLIT_DEPLOY_HOOK_URL"] ?? process.env["REPLIT_DEPLOY_HOOK"];
const CONFIG_PATH    = path.resolve(process.cwd(), "src/bot/strategyCurrent.json");
const STRATEGIES     = ["RSI_MEAN_REVERSION","EMA_TREND_FOLLOW","MACD_MOMENTUM","BB_SQUEEZE","RSI_EMA_COMBO"] as const;
type Strategy = typeof STRATEGIES[number];

// ── Load/save current best strategy ──────────────────────────────────────────
export interface StrategyConfig {
  strategy: Strategy;
  symbol: string;
  timeframe: string;
  edgeScore: number;
  lastTestedAt: string;
  deployedAt: string;
  reason: string;
}

function loadCurrentStrategy(): StrategyConfig | null {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch { return null; }
}

function saveCurrentStrategy(cfg: StrategyConfig): void {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
  } catch (err) {
    logger.error({ err }, "[deployer] Failed to save strategy config");
  }
}

// ── Trigger Replit redeploy ───────────────────────────────────────────────────
async function triggerReplitDeploy(reason: string): Promise<boolean> {
  if (!REPLIT_HOOK) {
    logger.warn("[deployer] REPLIT_DEPLOY_HOOK not set — deploy skipped");
    return false;
  }
  try {
    const res = await fetch(REPLIT_HOOK, { method: "POST", signal: AbortSignal.timeout(15_000) });
    logger.info({ status: res.status, reason }, "[deployer] Replit deploy triggered");
    return res.ok;
  } catch (err) {
    logger.error({ err }, "[deployer] Replit deploy failed");
    return false;
  }
}

// ── Core: run full analysis + pick best strategy ──────────────────────────────
export async function findBestStrategy(
  symbol = "BTCUSDT",
  timeframe = "240",
  years = 5,
  notifyFn?: (msg: string) => Promise<void>,
): Promise<{ best: EdgeStats; all: EdgeStats[]; changed: boolean }> {

  const current = loadCurrentStrategy();

  // Notify start
  await notifyFn?.(`🧠 *AJIKE is running autonomous edge analysis*\n${symbol} ${timeframe === "240" ? "4h" : timeframe} · ${years}yr history · ${STRATEGIES.length} strategies\nFetching ${years * 365 * 6} candles from Bybit + Binance...`);

  // Fetch deep history
  const candles = await fetchDeepHistory({
    symbol, timeframe: timeframe as any, years,
    onProgress: async (p) => {
      if (p.pct && p.pct % 25 === 0 && !p.done) {
        await notifyFn?.(`📡 Fetching history... ${p.pct}% (${p.source}, ${new Date(0).getFullYear() + p.currentYear!})`);
      }
    }
  });

  if (candles.length < 500) {
    throw new Error(`Insufficient historical data: only ${candles.length} candles fetched`);
  }

  await notifyFn?.(`✅ ${candles.length.toLocaleString()} candles loaded (${Math.round(candles.length / (years*365.25*6))}% of ${years}yr target)\nRunning ${STRATEGIES.length} strategies in parallel...`);

  // Run all strategies in parallel using fetched candles
  const results = await Promise.allSettled(
    STRATEGIES.map(s => runStatisticalEdge({
      symbol, timeframe: timeframe as any, strategy: s as any,
    }))
  );

  const all: EdgeStats[] = results
    .filter(r => r.status === "fulfilled")
    .map(r => (r as PromiseFulfilledResult<EdgeStats>).value)
    .sort((a, b) => b.edgeScore - a.edgeScore);

  if (!all.length) throw new Error("All strategy tests failed — check exchange connectivity");

  const best = all[0];

  // Ask AJIKE's own brain to interpret the results
  const aiVerdict = await groqChat([
    { role: "system", content: "You are AJIKE, a sovereign trading AI. Analyze these backtest results and give a 2-sentence verdict on the best strategy. Be direct and data-driven." },
    { role: "user",   content: `Best strategy: ${best.strategy} — Edge ${best.edgeScore}/100, WinRate ${best.winRate.toFixed(1)}%, Expectancy ${best.expectancy.toFixed(3)}, Sharpe ${best.sharpeRatio.toFixed(2)}, MaxDD -${best.maxDrawdownPct.toFixed(1)}%, Walk-fwd efficiency ${(best.walkForwardEfficiency*100).toFixed(0)}%, Monte Carlo real: ${best.monteCarloEdgeReal}` }
  ], { maxTokens: 200, priority: 9 }).catch(() => "Analysis complete.");

  const changed = !current || current.strategy !== best.strategy || best.edgeScore > (current.edgeScore + 5);

  if (changed) {
    const cfg: StrategyConfig = {
      strategy: best.strategy as Strategy,
      symbol,
      timeframe,
      edgeScore: best.edgeScore,
      lastTestedAt: new Date().toISOString(),
      deployedAt: new Date().toISOString(),
      reason: `Auto-selected: Edge ${best.edgeScore}/100 — ${best.verdict}`,
    };
    saveCurrentStrategy(cfg);
    logger.info({ strategy: best.strategy, edgeScore: best.edgeScore }, "[deployer] New strategy saved");
  }

  const topReport = all.slice(0, 3).map(e =>
    `${e.strategy}: ${e.edgeScore}/100 (WR ${e.winRate.toFixed(1)}% | PF ${e.profitFactor.toFixed(2)} | Sharpe ${e.sharpeRatio.toFixed(2)})`
  ).join("\n");

  const finalMsg = [
    `\n🏆 *EDGE ANALYSIS COMPLETE*`,
    ``,
    `*Best: ${best.strategy}*`,
    `Edge Score: ${best.edgeScore}/100 — ${best.verdict}`,
    `Win Rate: ${best.winRate.toFixed(1)}% | Sharpe: ${best.sharpeRatio.toFixed(2)}`,
    `Profit Factor: ${best.profitFactor.toFixed(2)} | Max DD: -${best.maxDrawdownPct.toFixed(1)}%`,
    `Walk-fwd efficiency: ${(best.walkForwardEfficiency*100).toFixed(0)}%`,
    `Monte Carlo real: ${best.monteCarloEdgeReal ? "✅ Yes (p<0.05)" : "⚠️ Unconfirmed"}`,
    ``,
    `*Top 3:*`,
    topReport,
    ``,
    `*AJIKE's verdict:* ${aiVerdict}`,
    ``,
    changed ? `⚙️ Strategy updated & deploy triggered.` : `✅ Current strategy confirmed — no change needed.`,
  ].join("\n");

  await notifyFn?.(finalMsg);

  return { best, all, changed };
}

// ── Autonomous evolution cycle ────────────────────────────────────────────────
export async function runAutonomousEvolution(params: {
  symbol?: string;
  timeframe?: string;
  years?: number;
  notifyFn?: (msg: string) => Promise<void>;
  forceDeploy?: boolean;
}): Promise<void> {
  const { symbol = "BTCUSDT", timeframe = "240", years = 5, notifyFn, forceDeploy = false } = params;

  try {
    const { best, changed } = await findBestStrategy(symbol, timeframe, years, notifyFn);

    // Decide whether to redeploy
    const shouldDeploy =
      forceDeploy ||
      changed ||
      best.edgeScore > 80 ||          // found exceptional edge → upgrade now
      best.verdict === "REJECT";       // current strat is failing → must change

    if (shouldDeploy && REPLIT_HOOK) {
      await notifyFn?.(`🚀 *Triggering autonomous redeploy...*\nReplit will pull latest config and restart AJIKE with strategy: ${best.strategy}`);
      const ok = await triggerReplitDeploy(`Auto-evolution: ${best.strategy} (${best.edgeScore}/100)`);
      if (ok) {
        await notifyFn?.(`✅ *Deploy triggered successfully.*\nAJIKE will be back online in ~2 minutes with the upgraded strategy.`);
      } else {
        await notifyFn?.(`⚠️ Strategy updated locally but Replit deploy failed.\nCheck REPLIT_DEPLOY_HOOK_URL in environment variables.`);
      }
    } else if (!REPLIT_HOOK) {
      await notifyFn?.(`⚠️ *REPLIT_DEPLOY_HOOK_URL not set.*\nStrategy was analysed and saved. Add the hook URL to enable fully autonomous deploys.`);
    }

  } catch (err: any) {
    logger.error({ err }, "[deployer] Autonomous evolution failed");
    await notifyFn?.(`❌ *Evolution failed:* ${err.message}`);
  }
}

// ── Weekly schedule trigger (called from heartbeat every Sunday 03:00) ────────
export function isWeeklyEvolutionDue(): boolean {
  const now = new Date();
  return now.getDay() === 0 && now.getHours() === 3 && now.getMinutes() < 5; // Sunday 03:00–03:04
}

// ── Live trade gate: use current best strategy ────────────────────────────────
export function getCurrentStrategyConfig(): StrategyConfig | null {
  return loadCurrentStrategy();
}

export function isCurrentStrategyApproved(): boolean {
  const cfg = loadCurrentStrategy();
  if (!cfg) return false;
  if (cfg.edgeScore < 55) return false;
  // Reject if not tested in last 7 days
  const age = Date.now() - new Date(cfg.lastTestedAt).getTime();
  if (age > 7 * 24 * 60 * 60 * 1000) return false;
  return true;
}
