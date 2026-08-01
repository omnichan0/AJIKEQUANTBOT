---
name: Kimi K2.6 response format + reasoning overhead
description: Kimi K2.6 uses OpenAI-compatible format (not legacy CF format) and needs token overhead for reasoning
---

## Rules

**Response format**: Kimi K2.6 returns `choices[0].message.content` (buffered) and `choices[0].delta.content` (streaming). The old Cloudflare format `result.response` / `{response:""}` SSE chunks do NOT work.

**Reasoning overhead**: Kimi K2.6 is a reasoning model. It spends tokens on internal chain-of-thought BEFORE generating content. Any `max_tokens` below ~500 exhausts the budget on reasoning and returns empty `content`.

**Fix applied**: `KIMI_REASONING_OVERHEAD = 700` is added to every `max_tokens` call in `cloudflare.ts`. So a request for 150 output tokens actually sends `max_tokens: 850` to the API.

**Why:** Without the overhead, classifyAndReason (150 tokens), ajikeRead (130 tokens), and other short calls always return empty, causing silent fallthrough to OpenRouter/Gemini.

**How to apply:** Any new call to `invokeCloudflare` or `invokeCloudflareStream` does NOT need to add overhead manually — it's baked into cloudflare.ts. Just pass the desired output length.
