/**
 * aiRouter.ts — AJIKE AI Traffic Router
 *
 * Splits AI work between two backends automatically:
 *
 *   GROQ (cloud, fast, free):
 *     - Trading signals
 *     - Market analysis
 *     - High-priority alerts
 *     - Risk calculations
 *     - Omega Signal Fusion decisions
 *
 *   DOLPHIN MISTRAL (local, always on):
 *     - General chat
 *     - Code generation
 *     - Self-healing / bug fixing
 *     - Skill acquisition from GitHub
 *     - Security tool generation
 *     - File read/write operations
 *     - Everything else
 *
 * If Groq is down, Dolphin Mistral handles EVERYTHING.
 * If Dolphin Mistral is down, Groq handles EVERYTHING.
 * If both are up, they split work by domain.
 */

import { groqChat } from "./groqQueue";
import { chatWithFallback, checkLlamaHealth } from "./llamaFallback";

// ── Trading keywords that route to Groq ──────────────────────────────────────

const TRADING_KEYWORDS = [
  "trade", "trading", "buy", "sell", "long", "short", "position",
  "order", "market", "price", "signal", "alpha", "edge", "backtest",
  "strategy", "portfolio", "risk", "drawdown", "sharpe", "omega",
  "fusion", "momentum", "mean reversion", "arbitrage", "arb",
  "funding", "basis", "spread", "volatility", "hedge", "leverage",
  "liquidation", "order flow", "ofi", "vpin", "regime", "correlation",
  "cointegration", "zscore", "z-score", "bollinger", "rsi", "macd",
  "support", "resistance", "breakout", "trend", "bearish", "bullish",
  "entry", "exit", "stop loss", "take profit", "tp", "sl", "pnl",
  "bybit", "binance", "okx", "gate", "mexc", "perp", "spot", "inverse",
  "ccxt", "ticker", "candle", "kline", "depth", "book", "ws", "websocket",
];

// ── Self-healing / code keywords that route to Mistral ────────────────────────

const CODE_KEYWORDS = [
  "code", "function", "module", "import", "export", "class",
  "typescript", "javascript", "python", "bash", "shell",
  "bug", "error", "fix", "repair", "heal", "debug",
  "compile", "build", "deploy", "git", "commit", "push",
  "skill", "tool", "github", "clone", "install", "npm", "pnpm",
  "file", "read", "write", "create", "delete", "update",
  "refactor", "optimize", "clean", "lint", "format",
];

// ── Route detection ───────────────────────────────────────────────────────────

export type AIbackend = "groq" | "mistral" | "auto";

export function detectBackend(prompt: string): AIbackend {
  const lower = prompt.toLowerCase();

  // Trading → Groq
  for (const kw of TRADING_KEYWORDS) {
    if (lower.includes(kw)) return "groq";
  }

  // Code/self-heal → Mistral
  for (const kw of CODE_KEYWORDS) {
    if (lower.includes(kw)) return "mistral";
  }

  // Default → Mistral (local, always available)
  return "mistral";
}

// ── Unified chat with automatic routing ──────────────────────────────────────

export async function smartChat(
  messages: { role: string; content: string }[],
  opts?: {
    maxTokens?: number;
    temperature?: number;
    forceBackend?: AIbackend;
    priority?: number;
  }
): Promise<string> {
  const maxTokens = opts?.maxTokens ?? 8000;
  const temperature = opts?.temperature ?? 0.3;
  // Q3 Recovery: temperature 0.3 for precision
  // Code/self-heal: 0.1 (near deterministic)
  // Trading: 0.2 (very deterministic, Groq handles this anyway)
  // General chat: 0.3 (slightly creative but tight)
  // Groq fallback: 0.4 (Groq is more capable, can afford slightly higher)

  // Determine backend
  let backend = opts?.forceBackend ?? "auto";
  if (backend === "auto") {
    const lastUserMsg = [...messages].reverse().find(m => m.role === "user");
    backend = lastUserMsg ? detectBackend(lastUserMsg.content) : "mistral";
  }

  // Check health
  const mistralUp = await checkLlamaHealth().catch(() => false);

  if (backend === "groq") {
    // Trading → Groq first, Mistral fallback
    try {
      return await groqChat(
        messages as any,
        { maxTokens, temperature, priority: opts?.priority ?? 1 }
      );
    } catch {
      if (mistralUp) {
        return await chatWithFallback(messages as any, { maxTokens, temperature });
      }
      throw new Error("All AI backends are down");
    }
  } else {
    // Everything else → Mistral first, Groq fallback
    if (mistralUp) {
      try {
        return await chatWithFallback(messages as any, { maxTokens, temperature });
      } catch {
        return await groqChat(
          messages as any,
          { maxTokens, temperature, priority: opts?.priority ?? 1 }
        );
      }
    } else {
      // Mistral down → use Groq for everything
      return await groqChat(
        messages as any,
        { maxTokens, temperature, priority: opts?.priority ?? 1 }
      );
    }
  }
}

// ── Trading-specific chat (always Groq first) ─────────────────────────────────

export async function tradingChat(
  messages: { role: string; content: string }[],
  maxTokens?: number
): Promise<string> {
  return smartChat(messages, {
    maxTokens: maxTokens ?? 8000,
    temperature: 0.2,  // Q3 Recovery: trading needs max precision
    forceBackend: "groq",
    priority: 1,
  });
}

// ── Code/self-heal chat (always Mistral first) ────────────────────────────────

export async function codeChat(
  messages: { role: string; content: string }[],
  maxTokens?: number
): Promise<string> {
  return smartChat(messages, {
    maxTokens: maxTokens ?? 8000,
    temperature: 0.1,  // Q3 Recovery: code gen needs near-deterministic
    forceBackend: "mistral",
  });
}
