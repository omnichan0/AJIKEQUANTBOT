---
name: Newsbroadcast startup grace period
description: RSS feed replays cached articles on boot; AI narration must be skipped for first 90s
---

## Rule

`newsbroadcast.ts` has a `STARTUP_GRACE_MS = 90_000` constant. During the first 90 seconds after startup, `ajikeRead()` returns `""` immediately (no AI call) and `generateAjikeImage()` is bypassed.

**Why:** The RSS intel feed queues all cached articles at boot, triggering 20+ concurrent AI calls within seconds. This exhausts all free-tier quotas (Cloudflare 10k neurons/day, Gemini 20 req/day, OpenRouter credits) before any user chat is answered.

**How to apply:** `STARTUP_TIME = Date.now()` is set at module load. Check `Date.now() - STARTUP_TIME < STARTUP_GRACE_MS` before any AI call in the broadcaster. News still broadcasts to users during grace — just without AI commentary.

## Related: OpenRouter credit level

As of project setup, the OpenRouter account had ~11 credits — not enough for image generation (needs 8000+ tokens). Add credits at openrouter.ai/settings/credits for image gen + chat fallback to work. $5 goes a long way at AJIKE's usage volume.
