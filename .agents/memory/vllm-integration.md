---
name: vLLM integration
description: vLLM replaces Ollama as Tier 0 AI brain; Ollama kept as Tier 0.5 backup; model is NousResearch/Hermes-3-Llama-3.1-8B (Safetensors).
---

## What changed

AJIKE's AI brain now uses a 3-tier local stack before hitting cloud:

- **Tier 0**: vLLM (`http://127.0.0.1:8000`) — PagedAttention + Safetensors `NousResearch/Hermes-3-Llama-3.1-8B`
- **Tier 0.5**: Ollama (`http://127.0.0.1:11434`) — GGUF backup, kept for dev/CPU-only
- **Tier 1+**: Cloudflare → OpenRouter → Gemini (unchanged)

## Files

- `artifacts/api-server/src/bot/ai/vllm.ts` — vLLM client (mirrors ollama.ts interface)
- `artifacts/api-server/src/bot/ai/persona.ts` — updated to call vLLM first in all 3 invoke paths
- `scripts/setup-vllm.sh` — one-time: installs pip, vllm, downloads model weights from HuggingFace
- `scripts/start-vllm.sh` — starts vLLM server with correct args for Hermes-3-8B
- `scripts/start-production.sh` — boots vLLM → Ollama → Node server in order

## Key env vars

| Var | Default | Purpose |
|-----|---------|---------|
| `VLLM_MODEL` | `NousResearch/Hermes-3-Llama-3.1-8B` | HuggingFace model ID |
| `VLLM_PORT` | `8000` | vLLM server port |
| `VLLM_HOST` | `http://127.0.0.1:8000` | Full host override |
| `VLLM_GPU_MEM_UTIL` | `0.90` | VRAM fraction |
| `VLLM_MAX_LEN` | `8192` | Max context |
| `VLLM_TP` | `1` | Tensor parallel size (use 2+ for multi-GPU) |
| `VLLM_CPU` | `0` | Set to 1 for CPU-only (slow) |

## On Replit dev (no GPU)

`isVllmAvailable()` returns false (2s timeout) → falls to Tier 0.5 Ollama → cloud. No code change needed.

## To deploy on GPU server

1. `bash scripts/setup-vllm.sh` — installs pip + vllm + downloads model (~16GB)
2. `bash scripts/start-vllm.sh` — starts vLLM on port 8000
3. Node server auto-detects via `/health` check

**Why:** vLLM's PagedAttention eliminates KV-cache fragmentation; continuous batching serves multiple requests concurrently (vs Ollama's serialized single-request model). Real fp16 Safetensors weights (no GGUF compression artifacts on reasoning tasks).

## Model choice rationale

`NousResearch/Hermes-3-Llama-3.1-8B`:
- Uncensored: will discuss trading strategies, risk, and leverage without refusals
- 8B params in bfloat16: ~16GB VRAM, fits on single A100/A10G/RTX 4090
- Built on Llama-3.1: strong reasoning, long context support
- Safetensors format: vLLM-native, no plugin needed

**Why:** `gurubot/topicalstorm-uncensored` was confirmed to be a renamed clone of `trading-bot`; both are GGUF quantizations with compression artifacts. Hermes-3 in Safetensors is the proper production upgrade.
