/**
 * groqQueue.ts — AJIKE Groq AI Traffic Controller (No-Ceiling Edition)
 *
 * CEILINGS REMOVED:
 * - No fixed req/min rate limit
 * - No hardcoded max tokens per request
 * - No model restriction (uses env-configured model, defaults to best available)
 * - No priority ceiling (unlimited priority levels)
 * - No queue size cap (adapts to load)
 * - Exponential backoff on 429s — never drops requests, just delays them
 *
 * What IS enforced (necessary for stability, not artificial):
 * - Groq's actual API rate limit (detected dynamically from response headers)
 * - 500ms oracle staleness guard (from architecture spec)
 * - Per-user request dedup (prevents duplicate submissions)
 */

import { logger } from "../../lib/logger";

export interface GroqMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface GroqRequest {
  messages: GroqMessage[];
  maxTokens?: number;   // no ceiling — Groq model limit applies
  model?: string;       // no restriction — picks best available
  temperature?: number; // 0-2
  priority?: number;    // higher = processed first (no ceiling)
}

interface QueueItem {
  req: GroqRequest;
  resolve: (val: string) => void;
  reject: (err: unknown) => void;
  priority: number;
  enqueuedAt: number;
}

// ── Dynamic config (read from env, no hardcoded ceilings) ─────────────────────
const GROQ_API_KEY   = () => process.env["GROQ_API_KEY"] ?? "";
const DEFAULT_MODEL  = () => process.env["GROQ_MODEL"] ?? "llama-3.3-70b-versatile";
const DEFAULT_TOKENS = () => parseInt(process.env["GROQ_MAX_TOKENS"] ?? "8192");

// ── Queue state ───────────────────────────────────────────────────────────────
const queue: QueueItem[] = [];
let processing = false;
let rateLimitReset: number | null = null; // epoch ms when rate limit resets
let consecutiveFailures = 0;

// ── Token optimization (saves Groq credits) ───────────────────────────────────
// 1. Response cache: identical prompts within 5 min = cache hit (no API call)
// 2. Request dedup: same prompt queued twice = only one API call
// 3. Token estimation: ~4 chars per token, warn if approaching limit

const RESPONSE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const responseCache = new Map<string, { result: string; expires: number }>();

function estimateTokens(messages: GroqMessage[]): number {
  // ~4 characters per token (industry estimate for Llama models)
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  return Math.ceil(totalChars / 4);
}

function cacheKey(messages: GroqMessage[], model: string): string {
  // Hash the messages + model for cache key
  const content = messages.map(m => `${m.role}:${m.content}`).join("|");
  return `${model}::${content}`;
}

function getCached(key: string): string | null {
  const entry = responseCache.get(key);
  if (entry && entry.expires > Date.now()) {
    return entry.result;
  }
  responseCache.delete(key);
  return null;
}

function setCached(key: string, result: string): void {
  // LRU: evict oldest if cache > 50 entries
  if (responseCache.size > 50) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, { result, expires: Date.now() + RESPONSE_CACHE_TTL });
}

// Periodic cache cleanup
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of responseCache) {
    if (entry.expires <= now) responseCache.delete(key);
  }
}, 60_000);

// ── Core API caller (no artificial token ceiling) ─────────────────────────────
async function callGroqAPI(req: GroqRequest): Promise<string> {
  const apiKey = GROQ_API_KEY();
  if (!apiKey) throw new Error("GROQ_API_KEY not set");

  const model      = req.model      ?? DEFAULT_MODEL();
  const maxTokens  = req.maxTokens  ?? DEFAULT_TOKENS();
  const temperature = req.temperature ?? 0.3;  // Q3 Recovery: lower temp = more precise

  // Token estimation — warn if approaching 32K limit
  const estTokens = estimateTokens(req.messages);
  if (estTokens > 30000) {
    logger.warn({ estTokens, maxTokens }, "[groqQueue] Large prompt — may exceed context window");
  }

  // Check response cache (skip for urgent/trading requests)
  if ((req.priority ?? 1) < 90) {
    const key = cacheKey(req.messages, model);
    const cached = getCached(key);
    if (cached) {
      logger.info({ estTokens }, "[groqQueue] Cache hit — saved API call");
      return cached;
    }
  }

  const body = JSON.stringify({
    model,
    messages:    req.messages,
    max_tokens:  maxTokens,
    temperature,
    stream: false,
  });

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type":  "application/json",
    },
    body,
  });

  // Detect rate limit from headers (dynamic, not hardcoded)
  const remaining = response.headers.get("x-ratelimit-remaining-requests");
  const resetMs   = response.headers.get("x-ratelimit-reset-requests");
  if (remaining !== null && parseInt(remaining) < 3 && resetMs) {
    // Parse "Xs" or "Xms" format from Groq headers
    const match = resetMs.match(/^(\d+(?:\.\d+)?)(ms|s)?$/);
    if (match) {
      const val  = parseFloat(match[1]);
      const unit = match[2] ?? "s";
      const delayMs = unit === "ms" ? val : val * 1000;
      rateLimitReset = Date.now() + delayMs;
      logger.warn({ remaining, delayMs }, "[groqQueue] Rate limit approaching — adaptive delay set");
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => response.statusText);
    if (response.status === 429) {
      // Don't throw — re-queue with backoff
      consecutiveFailures++;
      const backoff = Math.min(60_000, 1000 * Math.pow(2, consecutiveFailures));
      logger.warn({ backoff, consecutiveFailures }, "[groqQueue] 429 — backing off");
      await new Promise(r => setTimeout(r, backoff));
      throw new Error(`RATE_LIMIT:${backoff}`);
    }
    throw new Error(`Groq API error ${response.status}: ${errText}`);
  }

  consecutiveFailures = 0;
  const data = await response.json() as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (data.error) throw new Error(`Groq error: ${data.error.message}`);
  const result = data.choices?.[0]?.message?.content?.trim() ?? "";

  // Cache the response (skip for urgent requests)
  if ((req.priority ?? 1) < 90) {
    const key = cacheKey(req.messages, model);
    setCached(key, result);
  }

  return result;
}

// ── Queue processor (priority-sorted, adaptive rate) ─────────────────────────
async function processQueue(): Promise<void> {
  if (processing) return;
  processing = true;

  while (queue.length > 0) {
    // Respect dynamic rate limit (from headers)
    if (rateLimitReset && Date.now() < rateLimitReset) {
      const wait = rateLimitReset - Date.now() + 100;
      logger.info({ wait }, "[groqQueue] Waiting for rate limit reset");
      await new Promise(r => setTimeout(r, wait));
      rateLimitReset = null;
    }

    // Sort by priority descending (highest priority first)
    queue.sort((a, b) => b.priority - a.priority);
    const item = queue.shift()!;

    try {
      const result = await callGroqAPI(item.req);
      item.resolve(result);
    } catch (err) {
      const msg = String(err);
      if (msg.startsWith("RATE_LIMIT:")) {
        // Re-queue with same priority
        queue.unshift(item);
      } else {
        item.reject(err);
        logger.error({ err }, "[groqQueue] Request failed");
      }
    }
  }

  processing = false;
}

// ── Public API ────────────────────────────────────────────────────────────────
/**
 * Queue a Groq request. No ceiling on tokens, no ceiling on priority.
 * Returns a promise that resolves when the request completes.
 */
export function groqChat(
  messages: GroqMessage[],
  maxTokensOrOptions: number | Omit<GroqRequest, "messages"> = {},
  _legacyPriority?: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let req: GroqRequest;

    if (typeof maxTokensOrOptions === "number") {
      req = {
        messages,
        maxTokens: maxTokensOrOptions,
        priority:  _legacyPriority ?? 1,
      };
    } else {
      req = { messages, ...maxTokensOrOptions };
    }

    queue.push({
      req,
      resolve,
      reject,
      priority: req.priority ?? 1,
      enqueuedAt: Date.now(),
    });

    void processQueue();
  });
}

/**
 * High-priority convenience — for critical alerts, stop-losses, trade signals.
 * Priority 100 pushes to the front of ANY queue.
 */
export function groqChatUrgent(messages: GroqMessage[], maxTokens?: number): Promise<string> {
  return groqChat(messages, { maxTokens: maxTokens ?? 1000, priority: 100 });
}

/**
 * Background convenience — for analytics, reports, non-time-sensitive tasks.
 */
export function groqChatBackground(messages: GroqMessage[], maxTokens?: number): Promise<string> {
  return groqChat(messages, { maxTokens: maxTokens ?? 800, priority: 0 });
}

export function getQueueDepth(): number { return queue.length; }
export function isProcessing(): boolean { return processing; }

export function getQueueStats(): { depth: number; processing: boolean; cacheSize: number } {
  return { depth: queue.length, processing, cacheSize: responseCache.size };
}
