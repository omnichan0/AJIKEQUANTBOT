---
name: Cloudflare AI Migration
description: AJIKE's AI brain migrated to Cloudflare Workers AI (Kimi K2.6) as primary, with OpenRouter and Gemini as fallbacks. Context caps lifted.
---

## Decision
Cloudflare Workers AI running Kimi K2.6 (`@cf/moonshotai/kimi-k2.6`) is AJIKE's primary AI brain.
- Endpoint: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/moonshotai/kimi-k2.6`
- Auth: `Authorization: Bearer ${CLOUDFLARE_API_TOKEN}`
- Client lives in: `artifacts/api-server/src/bot/ai/cloudflare.ts`
- Two exports: `invokeCloudflare()` (buffered) and `invokeCloudflareStream()` (SSE chunked)

## Fallback Chain (Tier 1 → 2 → 3)
1. Cloudflare Kimi K2.6 (primary)
2. OpenRouter cascade (OPENROUTER_API_KEY)
3. Direct Gemini (GEMINI_API_KEY)

## Context Window Lifted
- Kimi K2.6 = 262k token context
- `MSG_CHAR_CAP` raised to 50,000 chars (was 350)
- `HISTORY_CHAR_CAP` removed entirely — full history passed
- Document truncation raised to 200,000 chars (was 12,000)

## New Endpoints
- `POST /miniapp/chat/stream` — SSE streaming chat endpoint; pipes CF tokens live
- Uses `invokeWithFallbackStream()` exported from `persona.ts`

**Why:** User migrated to Cloudflare enterprise; Kimi K2.6 offers largest context and fastest latency for the streaming use case.
