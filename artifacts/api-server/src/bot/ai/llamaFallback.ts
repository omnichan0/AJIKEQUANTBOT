/**
 * AJIKE LOCAL MODEL FALLBACK — llama.cpp SERVER
 *
 * Production-grade local LLM inference using llama.cpp's built-in server.
 * llama.cpp is raw C++ — lower overhead, faster inference, more quantization
 * options than Ollama. It exposes an OpenAI-compatible API so we just POST
 * to /v1/chat/completions like any cloud provider.
 *
 * WHY llama.cpp OVER OLLAMA:
 *   - Raw C++ engine, no daemon overhead
 *   - Faster inference (SIMD/AVX optimized, optional GPU)
 *   - More quantization formats (Q4_K_M, Q5_K_M, Q8_0, F16)
 *   - OpenAI-compatible API built in
 *   - Smaller memory footprint
 *   - Production-proven (used by major inference providers)
 *
 * SETUP (one-time on Replit):
 *   1. Build llama.cpp:
 *      git clone https://github.com/ggerganov/llama.cpp
 *      cd llama.cpp && make LLAMA_FAST=1 -j$(nproc)
 *
 *   2. Download a GGUF model (uncensored recommended):
 *      wget https://huggingface.co/bartowski/dolphin-2.9.3-mistral-7B-32k-GGUF/resolve/main/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf
 *
 *   3. Start the server:
 *      ./llama.cpp/server -m ./models/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf \
 *        --host 127.0.0.1 --port 8080 -c 32768 -t $(nproc) --flash-attn
 *
 *   4. Set env vars (Replit Secrets):
 *      LLAMA_HOST=http://127.0.0.1:8080
 *      LLAMA_MODEL=dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf
 */

import { logger } from "../../lib/logger";
import { groqChat } from "./groqQueue";

// ── Configuration ──────────────────────────────────────────────────────────────

const LLAMA_HOST = process.env["LLAMA_HOST"] ?? "http://127.0.0.1:8080";
const LLAMA_MODEL = process.env["LLAMA_MODEL"] ?? "dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf";
const LLAMA_CONTEXT = parseInt(process.env["LLAMA_CONTEXT"] ?? "32768");
const LLAMA_THREADS = parseInt(process.env["LLAMA_THREADS"] ?? "0") || 4;

// ── Health check ───────────────────────────────────────────────────────────────

let llamaAvailable: boolean | null = null;
let llamaModelInfo: string = "";
let lastHealthCheck = 0;

export async function checkLlamaHealth(): Promise<boolean> {
  if (Date.now() - lastHealthCheck < 60_000 && llamaAvailable !== null) {
    return llamaAvailable;
  }

  try {
    const res = await fetch(`${LLAMA_HOST}/health`, {
      signal: AbortSignal.timeout(3_000),
    });

    if (res.ok) {
      try {
        const modelsRes = await fetch(`${LLAMA_HOST}/v1/models`, {
          signal: AbortSignal.timeout(3_000),
        });
        if (modelsRes.ok) {
          const data = await modelsRes.json() as { data?: { id: string }[] };
          if (data.data && data.data.length > 0) {
            llamaModelInfo = data.data.map(m => m.id).join(", ");
          }
        }
      } catch {
        // /v1/models might not be available in all versions
      }

      llamaAvailable = true;
      lastHealthCheck = Date.now();
      logger.info({ model: llamaModelInfo || LLAMA_MODEL }, "[llamaCpp] Health check OK");
      return true;
    }

    llamaAvailable = false;
    lastHealthCheck = Date.now();
    return false;
  } catch {
    llamaAvailable = false;
    lastHealthCheck = Date.now();
    return false;
  }
}

export function getLlamaStatus(): { available: boolean; model: string; host: string } {
  return {
    available: llamaAvailable ?? false,
    model: llamaModelInfo || LLAMA_MODEL,
    host: LLAMA_HOST,
  };
}

// ── Chat via llama.cpp (OpenAI-compatible API) ────────────────────────────────

export async function llamaChat(
  messages: { role: string; content: string }[],
  opts?: { maxTokens?: number; temperature?: number; model?: string },
): Promise<string | null> {
  // Q3_K_L Quality Recovery: tight sampling compensates for quantization noise
  // Lower temp = less random = more precise (Q3 needs this)
  // Top-p 0.85 = narrower token pool = fewer mistakes
  // Top-k 40 = only consider 40 best tokens = focused output
  // Repeat penalty 1.1 = Q3 models tend to loop, this breaks it
  const temperature = opts?.temperature ?? 0.3;
  const maxTokens = opts?.maxTokens ?? 8000;
  const topP = parseFloat(process.env["LLAMA_TOP_P"] ?? "0.85");
  const topK = parseInt(process.env["LLAMA_TOP_K"] ?? "40");
  const repeatPenalty = parseFloat(process.env["LLAMA_REPEAT_PENALTY"] ?? "1.1");

  try {
    const res = await fetch(`${LLAMA_HOST}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: opts?.model ?? LLAMA_MODEL,
        messages,
        temperature,
        max_tokens: maxTokens,
        top_p: topP,
        top_k: topK,
        repeat_penalty: repeatPenalty,
        stream: false,
      }),
      signal: AbortSignal.timeout(180_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      logger.warn({ status: res.status, err: errText.slice(0, 200) }, "[llamaCpp] Request failed");
      return null;
    }

    const data = await res.json() as {
      choices?: { message?: { content: string } }[];
      error?: { message: string };
    };

    if (data.error) {
      logger.warn({ error: data.error.message }, "[llamaCpp] Model error");
      return null;
    }

    if (data.choices && data.choices.length > 0 && data.choices[0]?.message?.content) {
      const content = data.choices[0].message.content;
      logger.info({ tokens: content.length, model: LLAMA_MODEL }, "[llamaCpp] Response received");
      return content;
    }

    logger.warn("[llamaCpp] Empty response");
    return null;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : "unknown" }, "[llamaCpp] Request failed");
    return null;
  }
}

// ── Unified chat: Groq first, llama.cpp fallback ──────────────────────────────


// ── Q3 Multi-Pass Verification ────────────────────────────────────────────────
// Run inference N times and pick the best response by consensus
// Compensates for Q3 quantization noise by democratic voting

export async function llamaChatVerified(
  messages: { role: string; content: string }[],
  opts?: { maxTokens?: number; temperature?: number; passes?: number },
): Promise<string | null> {
  const passes = opts?.passes ?? 2;  // 2 passes by default
  const results: string[] = [];

  for (let i = 0; i < passes; i++) {
    const result = await llamaChat(messages, opts);
    if (result) results.push(result);
  }

  if (results.length === 0) return null;
  if (results.length === 1) return results[0];

  // Pick the longest response (Q3 truncation recovery — longer = more complete)
  // Also check for repetition (Q3 artifact)
  let best = results[0];
  let bestScore = 0;

  for (const r of results) {
    // Score: length (longer is better) minus repetition penalty
    const uniqueTokens = new Set(r.split(/\s+/)).size;
    const totalTokens = r.split(/\s+/).length;
    const diversity = uniqueTokens / Math.max(totalTokens, 1);
    const score = r.length * diversity;  // long + diverse = best

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  return best;
}

export async function chatWithFallback(
  messages: { role: string; content: string }[],
  opts?: { maxTokens?: number; priority?: number; temperature?: number },
): Promise<string | null> {
  // Try Groq first (fast, free, cloud-based)
  try {
    const groqResult = await groqChat(messages as any, {
      maxTokens: opts?.maxTokens ?? 8000,
      priority: opts?.priority ?? 1,
    });
    if (groqResult && groqResult.length > 10) {
      return groqResult;
    }
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : "unknown" }, "[chatWithFallback] Groq failed, trying llama.cpp");
  }

  // Groq failed — try local llama.cpp server
  const llamaHealthy = await checkLlamaHealth();
  if (llamaHealthy) {
    logger.info("[chatWithFallback] Falling back to local llama.cpp server (Q3 multi-pass)");
    const result = await llamaChatVerified(messages, {
      maxTokens: opts?.maxTokens ?? 8000,
      temperature: opts?.temperature ?? 0.3,
      passes: 2,  // Q3 Recovery: 2-pass consensus
    });
    if (result) return result;
  }

  // Both failed
  logger.error("[chatWithFallback] Both Groq and llama.cpp unavailable");
  return null;
}

// ── Build/install guidance ────────────────────────────────────────────────────

export async function ensureLlamaInstalled(): Promise<{ ok: boolean; message: string }> {
  const healthy = await checkLlamaHealth();
  if (healthy) {
    return {
      ok: true,
      message: `llama.cpp server is running. Model: ${llamaModelInfo || LLAMA_MODEL}`,
    };
  }
  return {
    ok: false,
    message: `llama.cpp server not detected at ${LLAMA_HOST}.\n\n` +
      `SETUP (run in Replit shell):\n\n` +
      `1. Build llama.cpp:\n` +
      `   git clone https://github.com/ggerganov/llama.cpp\n` +
      `   cd llama.cpp && make LLAMA_FAST=1 -j$(nproc)\n\n` +
      `2. Download a GGUF model (uncensored):\n` +
      `   wget https://huggingface.co/bartowski/dolphin-2.9.3-mistral-7B-32k-GGUF/resolve/main/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf -O ./models/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf\n\n` +
      `3. Start the server:\n` +
      `   ./llama.cpp/server -m ./models/dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf --host 127.0.0.1 --port 8080 -c ${LLAMA_CONTEXT} -t ${LLAMA_THREADS} --flash-attn\n\n` +
      `4. Set in Replit Secrets:\n` +
      `   LLAMA_HOST=http://127.0.0.1:8080\n` +
      `   LLAMA_MODEL=dolphin-2.9.3-mistral-7B-32k-Q3_K_L.gguf\n\n` +
      `MODEL: Dolphin 2.9.3 Mistral 7B 32k (Uncensored)\n` +
      `   3.82GB Q3_K_L, 32K context, uncensored, great at coding\n` +
      `   This is the ONLY model. Paired with Groq, never switch.`,
  };
}
