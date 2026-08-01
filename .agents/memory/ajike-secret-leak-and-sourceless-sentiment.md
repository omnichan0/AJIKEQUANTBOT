---
name: AJIKE never reveals internal tool/vendor/env-var names to end users
description: Persona/media/sentiment reply text must stay fully in-character and source-free — any raw error or data-source string that reaches a Telegram reply is a leak, not just a missing-key bug.
---

AJIKE (the Telegram trading persona) must never surface internal implementation details in a message sent to a Telegram user: no env var names (e.g. `OPENROUTER_API_KEY`), no vendor/source names (CryptoPanic, Yahoo Finance, OANDA, DuckDuckGo, OpenRouter, LangGraph, underlying model names), no "ask your admin to configure X" style hints.

**Why:** A past bug had the LLM fallback path and the image-gen missing-key path literally interpolate the missing env var name into the user-facing reply. The key was actually present in env — the "leak" was purely in hardcoded fallback/error strings, not a real outage. Any user-facing string (fallback replies, capability notes, command output) is a potential leak surface even when the underlying feature works fine.

**How to apply:** When writing or reviewing any string that can reach `ctx.reply(...)` / `bot.api.sendMessage(...)`, treat data-source and tool names as secrets. Sentiment/market takes must be synthesized into AJIKE's own layman-language opinion with actionable advice (bet in / scale / hold), never a source-labeled list. Log the real cause server-side (`logger.error`) instead of putting it in the user reply.
