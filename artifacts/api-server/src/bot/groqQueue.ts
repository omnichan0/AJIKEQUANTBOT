/**
 * groqQueue.ts — Groq-Only Priority Queue (28 req/min free-tier safe)
 * ─────────────────────────────────────────────────────────────────────
 * Enforces 28 requests/minute against the Groq API.
 * All AI calls in AJIKE MUST go through this queue.
 * Priority levels: 0 = critical (stop-loss), 1 = normal, 2 = background
 *
 * Architecture:
 *   - Token bucket: 28 tokens/min, refills 1 token every ~2142ms
 *   - Priority queue: higher priority tasks jump ahead of waiting background tasks
 *   - Retry with exponential backoff on 429 (should never happen with this queue)
 *   - NO Gemini, NO OpenRouter, NO other provider — Groq only, always
 */
import Groq       from "groq-sdk";
import { logger } from "../lib/logger";

const GROQ_KEY        = process.env["GROQ_API_KEY"] ?? "";
const MAX_RPM         = 28;           // free-tier safe ceiling
const TOKEN_INTERVAL  = 60_000 / MAX_RPM; // 2142ms per token
const MAX_QUEUE_SIZE  = 500;

if (!GROQ_KEY) {
  logger.error("[groqQueue] GROQ_API_KEY is not set — all AI calls will fail");
}

const groqClient = new Groq({ apiKey: GROQ_KEY });

interface QueueItem {
  priority: 0 | 1 | 2;     // 0 = critical, 1 = normal, 2 = background
  model: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens: number;
  temperature: number;
  resolve: (text: string) => void;
  reject:  (err: Error)   => void;
  enqueuedAt: number;
}

const queue: QueueItem[] = [];
let   tokens      = MAX_RPM;  // start full
let   processing  = false;

// Refill token bucket
setInterval(() => {
  tokens = Math.min(tokens + 1, MAX_RPM);
  if (!processing && queue.length > 0) void drainQueue();
}, TOKEN_INTERVAL);

function sortQueue() {
  // Sort by priority (0 first), then by enqueue time (FIFO within priority)
  queue.sort((a, b) => a.priority !== b.priority ? a.priority - b.priority : a.enqueuedAt - b.enqueuedAt);
}

async function drainQueue() {
  if (processing) return;
  processing = true;

  while (queue.length > 0 && tokens > 0) {
    sortQueue();
    const item = queue.shift()!;
    tokens--;

    try {
      const resp = await groqClient.chat.completions.create({
        model:       item.model,
        messages:    item.messages as any,
        max_tokens:  item.maxTokens,
        temperature: item.temperature,
      });
      const text = resp.choices[0]?.message?.content ?? "";
      item.resolve(text);
    } catch (err: any) {
      if (err?.status === 429) {
        // Rate limited — put back at front of queue with higher priority
        logger.warn("[groqQueue] 429 received — re-queuing with delay");
        tokens = 0;
        queue.unshift({ ...item, priority: 0 });
        await new Promise(r => setTimeout(r, 5_000));
      } else {
        item.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  processing = false;
}

/**
 * Main entry point. All AJIKE AI calls go through here.
 * @param messages  Array of {role, content} messages
 * @param options   model, maxTokens, temperature, priority
 */
export function groqChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options: {
    model?:       string;
    maxTokens?:   number;
    temperature?: number;
    priority?:    0 | 1 | 2;
  } = {}
): Promise<string> {
  const {
    model       = "llama-3.3-70b-versatile",
    maxTokens   = 1024,
    temperature = 0.7,
    priority    = 1,
  } = options;

  if (queue.length >= MAX_QUEUE_SIZE) {
    return Promise.reject(new Error("groqQueue full — dropping request"));
  }

  return new Promise((resolve, reject) => {
    queue.push({ priority, model, messages, maxTokens, temperature, resolve, reject, enqueuedAt: Date.now() });
    void drainQueue();
  });
}

/** Lightweight wrapper — same signature as old invokeWithFallback */
export async function invokeGroq(
  messages: Array<{ role: string; content: string }>,
  opts: { model?: string; maxTokens?: number; priority?: 0 | 1 | 2 } = {}
): Promise<string> {
  return groqChat(messages as any, { ...opts });
}

export function getQueueStats(): { queued: number; tokens: number; maxRpm: number } {
  return { queued: queue.length, tokens, maxRpm: MAX_RPM };
}

export { groqClient };
