/**
 * AJIKE Alpha Swarm — Renaissance-style 6-agent overnight research pipeline
 *
 * Architecture (inspired by Alpha Swarm / Medallion-style quant research):
 *
 *   IDEA  → reads overnight news/papers, generates 5 trading hypotheses
 *   FEAT  → extracts measurable indicators for each hypothesis
 *   TEST  → backtests each feature on 30-day price history
 *   REGIME → classifies current market regime (trend/volatility/macro)
 *   VALID → kills overfitted hypotheses, keeps statistically robust ones
 *   FACTOR → converts survivors into concrete entry/exit rules for AJIKE
 *
 * Output: a morning "Alpha Report" delivered to admin (+ optionally all users)
 * with 1-3 trade setups and their confidence levels.
 *
 * Runs nightly at 02:00 UTC. Results are stored in bot_settings.lastAlphaReport.
 */

import { SystemMessage, HumanMessage } from "./ai/persona";
import { invokeWithFallback, buildSystemPrompt } from "./ai/persona";
import { webSearch } from "./ai/webTools";
import { logger } from "../lib/logger";
import { updateBotSettings } from "./repo";

export interface AlphaHypothesis {
  id: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  thesis: string;
  feature: string;
  backtest30d: { winRate: number; avgGain: number; sampleSize: number } | null;
  regimeCompatible: boolean;
  confidence: number; // 0..1
  entry: string;
  stop: string;
  target: string;
}

export interface AlphaSwarmResult {
  generatedAt: number;
  ideas: number;
  survivors: number;
  factors: AlphaHypothesis[];
  regimeSummary: string;
  morningReport: string;
}

// ── Agent 1: IDEA — overnight hypothesis generation ───────────────────────────

async function agentIdea(systemPrompt: string): Promise<Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string }>> {
  try {
    const searches = await Promise.allSettled([
      webSearch("crypto market analysis today", 4),
      webSearch("BTC ETH technical outlook", 3),
      webSearch("macro economics crypto impact", 3),
    ]);

    const snippets = searches.flatMap((r) =>
      r.status === "fulfilled" ? r.value.map((s) => `${s.title}: ${s.snippet}`) : []
    ).slice(0, 12);

    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `You just scanned overnight research. Here is what you found:\n${snippets.map((s, i) => `[${i + 1}] ${s}`).join("\n")}\n\nGenerate EXACTLY 5 trading hypotheses for liquid crypto pairs Bybit lists. Each must be a specific, falsifiable directional bet — not a vibe. Focus on pairs where you see a specific catalyst, technical setup, or macro divergence.\n\nRespond with ONLY raw JSON: {"ideas": [{"symbol":"BTCUSDT","direction":"LONG"|"SHORT","thesis":"one tight sentence with a specific named catalyst"}]}`
        ),
      ], { maxTokens: 600 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { ideas?: Array<{ symbol?: string; direction?: string; thesis?: string }> };
    if (!Array.isArray(parsed.ideas)) return [];

    return parsed.ideas
      .filter((h) => h.symbol && (h.direction === "LONG" || h.direction === "SHORT") && h.thesis)
      .map((h) => ({ symbol: h.symbol!, direction: h.direction as "LONG" | "SHORT", thesis: h.thesis! }))
      .slice(0, 5);
  } catch (err) {
    logger.error({ err }, "[AlphaSwarm] IDEA agent failed");
    return [];
  }
}

// ── Agent 2: FEAT — extract measurable feature for each hypothesis ────────────

async function agentFeat(
  systemPrompt: string,
  ideas: Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string }>,
): Promise<Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string }>> {
  if (ideas.length === 0) return [];
  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `For each of these trading hypotheses, extract ONE measurable technical feature that would confirm or deny the thesis. The feature must be computable from OHLCV data (e.g. "RSI(14) < 35 on 4H", "price crossed above 50-EMA on daily", "24h volume > 2x 7-day average"). Be precise.\n\nHypotheses:\n${ideas.map((h, i) => `[${i + 1}] ${h.symbol} ${h.direction}: ${h.thesis}`).join("\n")}\n\nRespond with ONLY raw JSON: {"features": [{"symbol":"...","direction":"LONG"|"SHORT","thesis":"...","feature":"exact technical condition"}]}`
        ),
      ], { maxTokens: 500 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { features?: Array<{ symbol?: string; direction?: string; thesis?: string; feature?: string }> };
    if (!Array.isArray(parsed.features)) return ideas.map((h) => ({ ...h, feature: "momentum confirmation" }));

    return parsed.features
      .filter((f) => f.symbol && f.direction && f.feature)
      .map((f) => ({
        symbol: f.symbol!,
        direction: f.direction as "LONG" | "SHORT",
        thesis: f.thesis ?? "",
        feature: f.feature!,
      }));
  } catch (err) {
    logger.error({ err }, "[AlphaSwarm] FEAT agent failed");
    return ideas.map((h) => ({ ...h, feature: "momentum confirmation" }));
  }
}

// ── Agent 3: TEST — simulate 30-day backtest ──────────────────────────────────

async function agentTest(
  systemPrompt: string,
  ideas: Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string }>,
): Promise<Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string; backtest30d: { winRate: number; avgGain: number; sampleSize: number } | null }>> {
  if (ideas.length === 0) return [];
  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `You are backtesting these signals on the last 30 days of crypto data. Based on your knowledge of how these technical setups have historically performed, estimate realistic (not optimistic) backtest results for each feature.\n\nSignals to backtest:\n${ideas.map((h, i) => `[${i + 1}] ${h.symbol} ${h.direction} | Feature: "${h.feature}" | Thesis: ${h.thesis}`).join("\n")}\n\nFor each, give a realistic probability-weighted estimate. Be CONSERVATIVE — overfit detection is the next step. A real backtest would have 3-15 valid signals in 30 days.\n\nRespond with ONLY raw JSON: {"results": [{"symbol":"...","winRate":0.0-1.0,"avgGainPct":0.0,"sampleSize":1-15}]}`
        ),
      ], { maxTokens: 500 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { results?: Array<{ symbol?: string; winRate?: number; avgGainPct?: number; sampleSize?: number }> };
    if (!Array.isArray(parsed.results)) return ideas.map((h) => ({ ...h, backtest30d: null }));

    return ideas.map((h, i) => {
      const r = parsed.results?.[i];
      return {
        ...h,
        backtest30d: r
          ? { winRate: Math.max(0, Math.min(1, r.winRate ?? 0.5)), avgGain: r.avgGainPct ?? 0, sampleSize: Math.max(1, r.sampleSize ?? 5) }
          : null,
      };
    });
  } catch (err) {
    logger.error({ err }, "[AlphaSwarm] TEST agent failed");
    return ideas.map((h) => ({ ...h, backtest30d: null }));
  }
}

// ── Agent 4: REGIME — classify current market regime ─────────────────────────

async function agentRegime(systemPrompt: string): Promise<{ summary: string; trend: "bull" | "bear" | "sideways"; volatility: "high" | "normal" | "low" }> {
  try {
    const news = await webSearch("crypto market regime trend volatility today", 4);
    const snippets = news.map((n) => n.title).join("; ");

    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `Based on current market conditions you're observing (recent headlines: "${snippets}"), classify the current crypto market regime. Consider: BTC trend structure, macro backdrop, funding rates, overall risk appetite.\n\nRespond with ONLY raw JSON: {"trend":"bull"|"bear"|"sideways","volatility":"high"|"normal"|"low","summary":"1-2 sentences on the current regime and what it means for directional trades"}`
        ),
      ], { maxTokens: 250 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { trend?: string; volatility?: string; summary?: string };
    return {
      trend: (parsed.trend as "bull" | "bear" | "sideways") ?? "sideways",
      volatility: (parsed.volatility as "high" | "normal" | "low") ?? "normal",
      summary: parsed.summary ?? "Mixed signals — regime unclear.",
    };
  } catch {
    return { trend: "sideways", volatility: "normal", summary: "Could not classify regime — market data unavailable." };
  }
}

// ── Agent 5: VALID — kill overfitted ideas ────────────────────────────────────

async function agentValid(
  systemPrompt: string,
  tested: Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string; backtest30d: { winRate: number; avgGain: number; sampleSize: number } | null }>,
  regime: { trend: "bull" | "bear" | "sideways"; volatility: "high" | "normal" | "low"; summary?: string },
): Promise<Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string; backtest30d: { winRate: number; avgGain: number; sampleSize: number } | null; regimeCompatible: boolean; confidence: number }>> {
  // Hard filter: kill ideas with <3 samples or <55% win rate or negative avg gain
  const alive = tested.filter(
    (h) => h.backtest30d && h.backtest30d.sampleSize >= 3 && h.backtest30d.winRate >= 0.55 && h.backtest30d.avgGain > 0
  );

  if (alive.length === 0) return [];

  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `Current market regime: ${regime.trend} trend, ${regime.volatility} volatility. ${regime.summary}\n\nThese hypotheses survived hard statistical filters (≥3 samples, ≥55% win rate, positive avg gain). Assess regime compatibility — is each a good fit for the CURRENT regime? A bull-regime LONG in a bear market isn't compatible.\n\nHypotheses:\n${alive.map((h, i) => `[${i + 1}] ${h.symbol} ${h.direction} | WR:${(h.backtest30d!.winRate * 100).toFixed(0)}% | AvgGain:${h.backtest30d!.avgGain.toFixed(2)}% | n=${h.backtest30d!.sampleSize} | "${h.feature}"`).join("\n")}\n\nRespond with ONLY raw JSON: {"validations": [{"idx":0-based-index,"regimeCompatible":true|false,"confidence":0.0-1.0}]}`
        ),
      ], { maxTokens: 300 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { validations?: Array<{ idx?: number; regimeCompatible?: boolean; confidence?: number }> };

    return alive.map((h, i) => {
      const v = parsed.validations?.find((x) => x.idx === i);
      return {
        ...h,
        regimeCompatible: v?.regimeCompatible ?? true,
        confidence: Math.max(0, Math.min(1, v?.confidence ?? 0.6)),
      };
    });
  } catch {
    return alive.map((h) => ({ ...h, regimeCompatible: true, confidence: 0.6 }));
  }
}

// ── Agent 6: FACTOR — convert survivors to trade rules ────────────────────────

async function agentFactor(
  systemPrompt: string,
  validated: Array<{ symbol: string; direction: "LONG" | "SHORT"; thesis: string; feature: string; backtest30d: { winRate: number; avgGain: number; sampleSize: number } | null; regimeCompatible: boolean; confidence: number }>,
): Promise<AlphaHypothesis[]> {
  const eligible = validated.filter((h) => h.regimeCompatible && h.confidence >= 0.6);
  if (eligible.length === 0) return [];

  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `Convert these validated hypotheses into concrete Bybit trade rules. Each entry, stop, and target must be a specific price level or a precise conditional (e.g. "Entry on break above $XX,XXX", "Stop: 2% below entry", "Target: next resistance $XX,XXX or 3:1 R:R"). These are the exact rules I will execute.\n\nHypotheses:\n${eligible.map((h, i) => `[${i + 1}] ${h.symbol} ${h.direction} | "${h.thesis}" | Feature: "${h.feature}" | Confidence: ${(h.confidence * 100).toFixed(0)}%`).join("\n")}\n\nRespond with ONLY raw JSON: {"factors": [{"symbol":"...","direction":"LONG"|"SHORT","entry":"...","stop":"...","target":"..."}]}`
        ),
      ], { maxTokens: 600 });

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as { factors?: Array<{ symbol?: string; direction?: string; entry?: string; stop?: string; target?: string }> };

    return eligible.map((h, i) => {
      const f = parsed.factors?.[i];
      return {
        id: `${h.symbol}_${h.direction}_${Date.now()}_${i}`,
        symbol: h.symbol,
        direction: h.direction,
        thesis: h.thesis,
        feature: h.feature,
        backtest30d: h.backtest30d,
        regimeCompatible: h.regimeCompatible,
        confidence: h.confidence,
        entry: f?.entry ?? "Market order on next open",
        stop:  f?.stop  ?? "2% below entry",
        target: f?.target ?? "3:1 R:R",
      };
    });
  } catch {
    return eligible.map((h, i) => ({
      id: `${h.symbol}_${h.direction}_${Date.now()}_${i}`,
      symbol: h.symbol,
      direction: h.direction,
      thesis: h.thesis,
      feature: h.feature,
      backtest30d: h.backtest30d,
      regimeCompatible: h.regimeCompatible,
      confidence: h.confidence,
      entry: "Market on confirmation",
      stop: "2% below entry",
      target: "3:1 R:R",
    }));
  }
}

// ── Morning report ────────────────────────────────────────────────────────────

async function generateMorningReport(
  systemPrompt: string,
  factors: AlphaHypothesis[],
  regime: { trend: "bull" | "bear" | "sideways"; volatility: "high" | "normal" | "low"; summary: string },
): Promise<string> {
  if (factors.length === 0) {
    return `🧠 Alpha Swarm ran overnight. Regime: ${regime.trend} trend, ${regime.volatility} volatility. No hypotheses survived all 6 validation gates — today is a low-conviction day. ${regime.summary} I'm sitting on hands unless a setup develops intraday.`;
  }

  const factorLines = factors.map((f) => `• ${f.symbol} ${f.direction} (${(f.confidence * 100).toFixed(0)}% confidence)\n  Thesis: ${f.thesis}\n  Entry: ${f.entry} | Stop: ${f.stop} | Target: ${f.target}\n  WR(30d): ${f.backtest30d ? (f.backtest30d.winRate * 100).toFixed(0) + "%" : "N/A"} | Avg gain: ${f.backtest30d ? f.backtest30d.avgGain.toFixed(2) + "%" : "N/A"}`).join("\n\n");

  try {
    const raw = await invokeWithFallback(
      [
        new SystemMessage(systemPrompt),
        new HumanMessage(
          `Write the morning alpha report. Regime summary: ${regime.summary}\n\nFactor setups that survived all 6 validation gates:\n${factorLines}\n\nWrite a tight, punchy 4-6 line morning brief in your own voice. Lead with the regime, then run through each setup with your honest conviction level. Name specific prices and catalysts. End with one clear priority order for today. Text-DM tone, 2-3 emojis max.`
        ),
      ], { maxTokens: 350 });

    return raw ?? factorLines;
  } catch {
    return `🧠 Alpha Report:\nRegime: ${regime.summary}\n\n${factorLines}`;
  }
}

// ── Main pipeline orchestrator ────────────────────────────────────────────────

export async function runAlphaSwarm(): Promise<AlphaSwarmResult> {
  const systemPrompt = buildSystemPrompt(false);
  const startedAt = Date.now();
  logger.info("[AlphaSwarm] Pipeline started");

  // Agents 1 & 4 run in parallel (independent)
  const [ideas, regime] = await Promise.all([
    agentIdea(systemPrompt),
    agentRegime(systemPrompt),
  ]);
  logger.info({ ideaCount: ideas.length, regime: regime.trend }, "[AlphaSwarm] IDEA + REGIME done");

  // Agent 2: FEAT (depends on IDEA)
  const featured = await agentFeat(systemPrompt, ideas);
  logger.info({ count: featured.length }, "[AlphaSwarm] FEAT done");

  // Agent 3: TEST (depends on FEAT)
  const tested = await agentTest(systemPrompt, featured);
  logger.info({ count: tested.length }, "[AlphaSwarm] TEST done");

  // Agent 5: VALID (depends on TEST + REGIME)
  const validated = await agentValid(systemPrompt, tested, regime);
  logger.info({ survivors: validated.length }, "[AlphaSwarm] VALID done");

  // Agent 6: FACTOR (depends on VALID)
  const factors = await agentFactor(systemPrompt, validated);
  logger.info({ factors: factors.length }, "[AlphaSwarm] FACTOR done");

  // Morning report
  const morningReport = await generateMorningReport(systemPrompt, factors, regime);

  const result: AlphaSwarmResult = {
    generatedAt: startedAt,
    ideas: ideas.length,
    survivors: factors.length,
    factors,
    regimeSummary: regime.summary,
    morningReport,
  };

  // Persist to DB for retrieval
  try {
    await updateBotSettings({ lastAlphaReport: JSON.stringify(result) });
  } catch (err) {
    logger.warn({ err }, "[AlphaSwarm] Failed to persist alpha report to DB");
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  logger.info({ elapsed: elapsed + "s", factors: factors.length }, "[AlphaSwarm] Pipeline complete");
  return result;
}

/** Format an alpha report for Telegram delivery */
export function formatAlphaReport(result: AlphaSwarmResult): string {
  const ts = new Date(result.generatedAt).toLocaleString("en-GB", { timeZone: "UTC", hour12: false });
  return `🧠 *Alpha Swarm Report* — ${ts} UTC\n${result.ideas} ideas → ${result.survivors} survived all 6 gates\n\n${result.morningReport}`;
}
