---
name: Neon SSL + dev boot fixes + Docker deployment architecture
description: Critical boot fixes, AI tier ordering, Docker/CF deployment strategy
---

## Rules

**Neon SSL:** Use `{ rejectUnauthorized: false }` for `*.neon.tech` hosts — auto-detected in lib/db/src/index.ts. Fully encrypted, just not CA-verified.

**Dev script:** `package.json` dev must be `"export NODE_ENV=development && pnpm run build && pnpm run start"` — no Ollama, no vLLM startup.

**Bybit geo-block on Replit:** Bybit public REST API (`getInstrumentsInfo`) returns 403 from Replit's IP (CloudFront block). `getAllBybitLinearSymbols()` falls back to 10 CORE_SYMBOLS. The `refreshSymbolUniverse()` guard: only expand WATCH_SYMBOLS if fetched list is LARGER than current — never shrink (geo-block returns 10, oracle seed has 28+).

**AI tier caching:** `persona.ts` caches vLLM/Ollama availability. In `NODE_ENV=production` without `CUDA_VISIBLE_DEVICES` AND without `OLLAMA_ENABLED=true`, skips both probes. `OLLAMA_ENABLED=true` overrides: always probe Ollama (for Docker deployments with real GGUF).

**OLLAMA_ENABLED=true:** Docker deployments set this env var. Disables the `isProductionHosted()` skip, makes Ollama Tier 0.5 (primary local brain). Includes 10s retry if model is still loading on startup.

**Bot self-healing:** `index.ts` wraps `bot.start()` in recursive `launchBot()` with exponential backoff (1s → 64s, capped 60s). Fresh bot instance per restart. SIGINT/SIGTERM re-registered each cycle.

**DB pool:** max 10 connections, idleTimeoutMillis: 30s, connectionTimeoutMillis: 10s. Pool errors logged but don't crash.

## Permanent Deployment Architecture (Docker + CF)

**Why this is permanent — Replit sleeps:** Docker on any always-on host (Oracle Cloud Free, Hetzner, etc.) + CF Worker as public face.

**Stack:**
- `deploy/docker-compose.yml` — Ollama + Ajike + Cloudflare Tunnel
- `deploy/Dockerfile` — multi-stage build from workspace root
- `deploy/setup.sh` — one-command setup for any Ubuntu server
- `cloudflare-worker/` — CF Worker as permanent Telegram webhook endpoint

**CF Worker flow:** Telegram → CF Worker (always up) → Docker backend (8s timeout) → if down: CF Workers AI emergency fallback (Llama 3.3 70B FP8) so Ajike never goes fully silent.

**Model:** Hermes-3 Llama 3.1 8B Q4_K_M via Ollama. Pull with:
`docker exec ajike-ollama ollama pull hf.co/NousResearch/Hermes-3-Llama-3.1-8B-GGUF:Q4_K_M`
Then copy to: `docker exec ajike-ollama ollama cp <above> ajike-brain`
Stored in `ollama_data` Docker volume — persists across restarts. OLLAMA_KEEP_ALIVE=24h keeps weights in RAM permanently.

**Cloudflare Worker AI model:** `@cf/meta/llama-3.3-70b-instruct-fp8-fast` for emergency fallback (uncensored-friendly, fast). Long-context tasks (>80k chars) auto-route to `@cf/moonshotai/kimi-k2.6`.

**How to apply:** After any schema change: `pnpm --filter @workspace/db exec tsc -b --force` then `pnpm --filter @workspace/db run push`.

## MoE Domain Context

`persona.ts` `buildSystemPrompt(isCreator, customDirectives, intent?)` injects domain-specific expert context based on LangGraph classified intent:
- `directive`/`status_query` → Trading & Quant Mode block
- `research` → Research & Analysis Mode block
- `chat` → Full Spectrum (no narrowing)
Domain contexts defined in `DOMAIN_CONTEXTS` map, exported as `getDomainContext(intent)`.

## Markets (Symbol Universe)

WATCH_SYMBOLS in `oracleLag.ts` is a `let` array, initialized to ORACLE_SEED (28 oracle union symbols). `refreshSymbolUniverse()` fetches all Bybit linear perps (400+) async at startup and every 30 min. Only expands, never shrinks. `addSymbolsToTradeFeed()` in `bybitTradeFeed.ts` sends live WS subscriptions without reconnecting.
