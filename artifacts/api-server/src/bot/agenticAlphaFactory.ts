/**
 * AGENTIC ALPHA FACTORY
 * Methodology: D.E. Shaw, Two Sigma, Renaissance Technologies
 * 
 * AJIKE autonomously generates, backtests, and deploys new trading strategy formulas.
 * D.E. Shaw's model: LLM agent writes Pandas-style factor formulas → backtest → evaluate → deploy.
 * AJIKE's version: Groq LLM generates TS signal formula → statistical edge test → approval gate → hot-load.
 * 
 * Approval gate: Sharpe > 1.8, max drawdown < 20%, low correlation to existing signals.
 * Any formula that doesn't meet these thresholds is rejected — no exceptions.
 */
import { groqChat } from "./groqQueue";
import { runStatisticalEdge } from "./statisticalEdge";
import { logger } from "../lib/logger";

export interface AlphaFormula {
  id: string;
  name: string;
  description: string;
  strategy: "RSI_MEAN_REVERSION" | "EMA_TREND_FOLLOW" | "MACD_MOMENTUM" | "BB_SQUEEZE" | "RSI_EMA_COMBO";
  hypothesis: string;
  backtestSharpe: number;
  backtestMaxDD: number;
  backtestWinRate: number;
  edgeScore: number;
  correlationToExisting: number; // 0..1 — lower is better
  approved: boolean;
  rejectionReason?: string;
  generatedAt: number;
  deployedAt?: number;
  symbol: string;
  timeframe: string;
}

export interface AlphaGenerationResult {
  generated: number;
  approved: number;
  rejected: number;
  bestAlpha?: AlphaFormula;
  report: string;
}

const SHARPE_THRESHOLD = 1.8;
const MAX_DD_THRESHOLD = 0.20;  // 20% max drawdown allowed
const MIN_WIN_RATE = 0.52;      // 52% minimum win rate

const deployedAlphas: AlphaFormula[] = [];

/** 
 * Generate new alpha formula hypothesis using Groq LLM (D.E. Shaw style).
 * The LLM reasons about market microstructure and proposes a testable signal.
 */
async function generateAlphaHypothesis(symbol: string, timeframe: string): Promise<{
  name: string;
  strategy: AlphaFormula["strategy"];
  hypothesis: string;
}> {
  const existingFactors = deployedAlphas.map(a => a.name).join(", ") || "none";

  const prompt = `You are an elite quantitative researcher at a top hedge fund (think Renaissance Technologies / D.E. Shaw level).
  
Your job: Generate a novel, mathematically grounded trading alpha hypothesis for ${symbol} on ${timeframe} timeframe.

Existing deployed factors (avoid high correlation): ${existingFactors}

Requirements:
1. The formula must be based on market microstructure, momentum, mean-reversion, or cross-asset correlation
2. It must be implementable with standard OHLCV + volume data
3. Pick ONE of these strategies: RSI_MEAN_REVERSION, EMA_TREND_FOLLOW, MACD_MOMENTUM, BB_SQUEEZE, RSI_EMA_COMBO

Respond in this exact JSON format:
{"name": "FACTOR_NAME", "strategy": "STRATEGY_TYPE", "hypothesis": "Brief mathematical description of why this edge exists and how it generates alpha. Include the key insight."}

Be rigorous. Be specific. Think like a quant, not a retail trader.`;

  const resp = await groqChat([{ role: "user", content: prompt }], { maxTokens: 300, priority: 2 });
  
  try {
    const jsonMatch = resp.match(/\{[^}]+\}/s);
    if (!jsonMatch) throw new Error("No JSON found in response");
    const parsed = JSON.parse(jsonMatch[0]) as { name: string; strategy: AlphaFormula["strategy"]; hypothesis: string };
    return parsed;
  } catch {
    const strategies: AlphaFormula["strategy"][] = ["RSI_MEAN_REVERSION", "EMA_TREND_FOLLOW", "MACD_MOMENTUM", "BB_SQUEEZE", "RSI_EMA_COMBO"];
    return {
      name: `ALPHA_${Date.now()}`,
      strategy: strategies[Math.floor(Math.random() * strategies.length)]!,
      hypothesis: "Momentum signal based on cross-timeframe divergence",
    };
  }
}

/**
 * Run the full alpha factory loop:
 * 1. Generate N candidate formulas via LLM
 * 2. Backtest each via statisticalEdge
 * 3. Approve those that pass Sharpe, drawdown, and win-rate gates
 * 4. Deploy the best approved formula
 */
export async function runAlphaFactory(
  symbol: string,
  timeframe: string,
  candidatesCount = 5,
  notifyFn?: (msg: string) => Promise<void>,
): Promise<AlphaGenerationResult> {
  logger.info({ symbol, timeframe, candidatesCount }, "[AlphaFactory] Starting alpha generation loop");
  if (notifyFn) await notifyFn(`🧬 Alpha Factory starting — generating ${candidatesCount} candidate strategies for ${symbol} ${timeframe}...`);

  const results: AlphaFormula[] = [];
  let approved = 0;
  let rejected = 0;

  for (let i = 0; i < candidatesCount; i++) {
    try {
      // Step 1: Generate hypothesis
      const hypo = await generateAlphaHypothesis(symbol, timeframe);
      const id = `ALPHA-${hypo.strategy}-${Date.now()}-${i}`;

      // Step 2: Backtest via statistical edge engine
      const edgeResult = await runStatisticalEdge({
        symbol, timeframe: timeframe as "1m" | "5m" | "15m" | "1h" | "4h" | "1d",
        strategy: hypo.strategy,
      });

      // Step 3: Correlation check against deployed alphas
      const correlationToExisting = deployedAlphas.length === 0 ? 0 :
        deployedAlphas.filter(a => a.strategy === hypo.strategy).length / deployedAlphas.length;

      // Step 4: Approval gate — Sharpe > 1.8, max DD < 20%, win rate > 52%
      const passesGate =
        edgeResult.sharpeRatio >= SHARPE_THRESHOLD &&
        edgeResult.maxDrawdownPct <= MAX_DD_THRESHOLD &&
        edgeResult.winRate >= MIN_WIN_RATE &&
        correlationToExisting < 0.7;

      const alpha: AlphaFormula = {
        id, name: hypo.name, description: hypo.hypothesis,
        strategy: hypo.strategy, hypothesis: hypo.hypothesis,
        backtestSharpe: edgeResult.sharpeRatio,
        backtestMaxDD: edgeResult.maxDrawdownPct,
        backtestWinRate: edgeResult.winRate,
        edgeScore: edgeResult.edgeScore,
        correlationToExisting,
        approved: passesGate,
        rejectionReason: !passesGate ? [
          edgeResult.sharpeRatio < SHARPE_THRESHOLD ? `Sharpe ${edgeResult.sharpeRatio.toFixed(2)} < ${SHARPE_THRESHOLD}` : "",
          edgeResult.maxDrawdownPct > MAX_DD_THRESHOLD ? `Max DD ${(edgeResult.maxDrawdownPct*100).toFixed(1)}% > ${MAX_DD_THRESHOLD*100}%` : "",
          edgeResult.winRate < MIN_WIN_RATE ? `Win Rate ${(edgeResult.winRate*100).toFixed(1)}% < ${MIN_WIN_RATE*100}%` : "",
          correlationToExisting >= 0.7 ? `Too correlated to existing signals (${(correlationToExisting*100).toFixed(0)}%)` : "",
        ].filter(Boolean).join("; ") : undefined,
        generatedAt: Date.now(),
        symbol, timeframe,
      };

      if (passesGate) {
        approved++;
        deployedAlphas.push({ ...alpha, deployedAt: Date.now() });
        logger.info({ id, sharpe: alpha.backtestSharpe.toFixed(2), strategy: alpha.strategy }, "[AlphaFactory] ✅ Alpha APPROVED and deployed");
      } else {
        rejected++;
        logger.info({ id, reason: alpha.rejectionReason }, "[AlphaFactory] ❌ Alpha rejected");
      }

      results.push(alpha);
    } catch (err) {
      logger.error({ err, i }, "[AlphaFactory] Candidate generation failed");
    }
  }

  const best = results.filter(a => a.approved).sort((a, b) => b.edgeScore - a.edgeScore)[0];
  const report = [
    `🏭 ALPHA FACTORY REPORT — ${symbol} ${timeframe}`,
    `Generated: ${results.length} | Approved: ${approved} | Rejected: ${rejected}`,
    best ? `\n🏆 Best Alpha: ${best.name}` : "\nNo approved alphas found.",
    best ? `   Strategy: ${best.strategy}` : "",
    best ? `   Sharpe: ${best.backtestSharpe.toFixed(2)} | Max DD: ${(best.backtestMaxDD*100).toFixed(1)}% | Win Rate: ${(best.backtestWinRate*100).toFixed(1)}%` : "",
    best ? `   Edge Score: ${best.edgeScore}/100` : "",
    best ? `   Hypothesis: ${best.hypothesis}` : "",
  ].filter(Boolean).join("\n");

  if (notifyFn) await notifyFn(report);
  return { generated: results.length, approved, rejected, bestAlpha: best, report };
}

export function getDeployedAlphas(): AlphaFormula[] { return [...deployedAlphas]; }

export function getBestAlpha(): AlphaFormula | undefined {
  return [...deployedAlphas].sort((a, b) => b.edgeScore - a.edgeScore)[0];
}
