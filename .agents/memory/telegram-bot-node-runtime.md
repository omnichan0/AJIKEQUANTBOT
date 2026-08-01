---
name: Telegram bot library choice on Node runtime
description: Why telegraf was replaced with grammy for Telegram bots in this environment, and the esbuild externalization needed for grammy's native binding.
---

Telegraf 4.x bundles `node-fetch` v2 internally, whose `Request` class does an `instanceof AbortSignal` check that fails against modern Node's native `AbortSignal.timeout()` (Node 22+/24). This makes `bot.launch()` throw `TypeError: Expected signal to be an instanceof AbortSignal` on every poll — the bot never actually starts.

**Why:** node-fetch v2 is effectively unmaintained for this edge case; there's no reliable config flag to fix it from telegraf's side.

**How to apply:** Prefer `grammy` over `telegraf` for new Telegram bots in this environment — it uses native `fetch` and doesn't hit this bug. API differences: `bot.api.sendMessage` (not `bot.telegram.sendMessage`), `bot.start()` (not `bot.launch()`), `bot.stop()` takes no signal arg, use `@grammyjs/conversations` for wizard-style multi-step flows (`conversation.waitFor(...)`, `conversation.external(...)` for side effects like DB/API calls).

When bundling grammy with esbuild for a Node deploy target, it throws `Cannot find module './platform.node'` at runtime because it dynamically `require()`s a native binding relative to its own bundled location. Fix: add `"grammy"` and `"@grammyjs/*"` to the esbuild `external` list so it's loaded via normal `node_modules` resolution instead of being inlined into the bundle.
