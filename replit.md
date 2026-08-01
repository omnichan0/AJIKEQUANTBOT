# AJIKE — Telegram Trading Risk Officer

AJIKE is a Telegram bot that lets users run "Target Box" trading campaigns on their own Bybit account (capital, profit goal, deadline, purpose), while AJIKE enforces real risk controls (daily drawdown breaker, dynamic leverage caps, trailing profit lock), requires an active TRON/USDT subscription before live trading unlocks, and gives the admin a live dashboard + audit ledger across all users.

## READ THIS FIRST (Replit Agent)

This file is the authoritative project brief — read it in full before writing or changing any code. Below is the current state as of the last outside code-review pass, done without network access so it's manual review, not a full `tsc` build. Run `pnpm run typecheck` yourself first thing; treat any error it surfaces as higher priority than anything below.

### Just fixed (verify these still typecheck after any further changes)
- `lib/db/src/schema/apiKeys.ts` — missing `numeric` import from `drizzle-orm/pg-core`
- `lib/db/src/schema/targetBoxes.ts` — missing `boolean` import from `drizzle-orm/pg-core`
- `bot/risk.ts` — the "Wall Street boost" (force `isHighImpact` on imminent macro events) was computed but never applied to the returned result — now actually applied
- `bot/backtester.ts` — **rewritten**. Previously called `client.getKlines(...)`, a method that does not exist anywhere on `ExchangeClient` — hidden by `// @ts-nocheck`, so `/backtest` crashed at runtime for every user who ran it. Now: uses the new `getPublicKlineHistory()` (paginated real history, not one API page), deducts an assumed round-trip fee+slippage cost from every trade (0.176% — Bybit taker fee ×2 + slippage buffer), adds a trend-filtered `CONFLUENCE` strategy alongside the old naive RSI/EMA threshold cross, splits results into first-half/second-half so a strategy that only works in one regime is visible, and flags results with <30 trades as **not statistically meaningful** rather than reporting a misleadingly clean win rate.
- `bot/correlation.ts` — same dead `client.getKlines(...)` bug, same fix (`getPublicKlineHistory`)
- `bot/quantResearch.ts` — read `result.maxDrawdown` (doesn't exist) instead of `result.maxDrawdownPct` — always silently reported "N/A" to the AI interpreting the backtest
- `bot/exchanges/types.ts`, `bot/exchanges/bybit.ts`, `bot/exchanges/ccxtAdapter.ts` — added `getPublicKlineHistory(symbol, interval, count)` (paginates backward across multiple requests — real multi-year history, not the ~1000-candle single-page cap) and a `"D"` (daily) interval, needed for multi-year backtests without absurd request counts
- `bot/autonomous.ts` — removed a "Martingale Plan" block from the signal card shown to users (M2 → 2x size, M3 → 4x size "if stop hit"). No code path anywhere in the bot ever actually executed this — it was decorative text implying a doubling-down recovery plan that didn't exist. Worth knowing even though it's gone: martingale-after-loss is a gambler's-ruin pattern, not an edge — don't re-add it as real logic either.

### Known contradictions in this repo — pick one and update the other before building more on top
1. **AI provider**: `replit.md` (this file, below) and the user say "OpenRouter + LangGraph" / "Groq only" respectively, but `bot/ai/persona.ts` actually has SIX providers wired as fallback tiers: Groq (primary, comments say "Groq only, 28 req/min"), OpenRouter (incl. Kimi K2), Gemini, Cloudflare, vLLM, Ollama. Decide which is the real intended architecture and update both the code comments and this doc to match — don't just delete fallbacks without knowing why they were added.
2. **Demo/paper trading**: this doc says "Real trading only: no simulated/paper trading mode exists," but `bot/demoMode.ts` exists and `bot/autonomous.ts` takes an `isDemo` flag throughout. Either the doc is stale or demo mode is a since-added feature this file never got updated for.

### Structural risk — 74 files repo-wide start with `// @ts-nocheck`, including the entire 3,500-line `bot/index.ts` command dispatcher, `bot/scheduler.ts`, `bot/autoDerisking.ts`, and `bot/realTimeRiskMonitor.ts`. Every bug found above was hidden by exactly this flag. `pnpm run typecheck` currently cannot see errors in any of these 74 files at all. Recommended approach, in priority order (money-moving code first, cosmetic AI-flavor-text files last):
  1. `bot/index.ts`, `bot/scheduler.ts`, `bot/autoDerisking.ts`, `bot/realTimeRiskMonitor.ts`, `bot/risk.ts`-adjacent files — anything that places orders, sizes positions, or gates risk
  2. `bot/ai/*` — the reasoning/persona layer, since it's what a user actually talks to
  3. Everything else, especially clearly cosmetic/flavor files (`aiTradingMemes.ts`, `aiTradingBook.ts`-style novelty features) — lowest priority, do last
  For each file: remove the `// @ts-nocheck` line, run `pnpm run typecheck`, fix what surfaces, move to the next file. Don't batch-remove all 74 at once — you'll get an unreadable wall of errors with no way to tell which are real.

### Realistic limits on "years of backtest data" (asked for 5-10 years)
`runBacktest({ years: N })` now accepts a years-based lookback directly (see `bot/backtester.ts`). But the exchange doesn't have infinite history to give it:
- Bybit's BTCUSDT/ETHUSDT **linear perpetuals** only go back to ~2019-2020 — realistically ~5-6 years, not 10.
- Most altcoin perpetuals (SUIUSDT, INJUSDT, etc.) have far less — often 1-3 years since the perp itself was listed.
- `getPublicKlineHistory` pages backward until the exchange runs out and then stops — it will never fabricate data, so a "10 year" request on a 2-year-old symbol correctly returns ~2 years, not an error and not fake candles. Check `periodDays` in the result to see what you actually got.
- On hourly/15m timeframes, multi-year lookback means tens of thousands of paginated requests — genuinely slow. Use `timeframe: "D"` (daily) for anything beyond ~6 months of lookback; that's what actual quant backtests over years use anyway (daily bars, not hourly).

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server + Telegram bot (port 8080)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`, `BYBIT_KEY_ENCRYPTION_SECRET`, `TRON_MASTER_MNEMONIC` (or `MASTER_MNEMONIC` — code accepts either name)
- Optional env: `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` — see "AI provider" contradiction above before assuming which one is authoritative

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API + bot: Express 5, grammy (Telegram bot framework — migrated off Telegraf, see Gotchas)
- DB: PostgreSQL + Drizzle ORM
- Trading: `bybit-api` SDK (Bybit v5 Unified Account — real balance reads, real order placement)
- AI persona: real LangChain + LangGraph (`@langchain/core`, `@langchain/openai`, `@langchain/langgraph`) — a `StateGraph` with a classify (intent + chain-of-thought) node feeding a tree-of-thoughts response node, calling OpenRouter's OpenAI-compatible endpoint
- Sentiment: DuckDuckGo HTML scraping (`cheerio`) — no paid news/social API
- Subscriptions: per-user TRON (TRC20) deposit address derived on-demand from a single master mnemonic (`@scure/bip39`, `@scure/bip32`, `tronweb`); payment confirmation via free TronGrid public API polling — no paid key needed
- Scheduling: `node-cron` (5-min risk sweep, 5-min subscription sweep, 15-min sentiment sweep)

## Where things live

- Telegram bot + all trading logic: `artifacts/api-server/src/bot/`
  - `index.ts` — bot commands, `/new_target` wizard, subscription gating, admin dashboard (inline keyboard)
  - `bybit/client.ts` — Bybit REST wrapper (balance, positions, orders, leverage, klines)
  - `risk.ts` — drawdown breaker, trailing profit lock, dynamic leverage cap logic (thresholds read live from `bot_settings`)
  - `scheduler.ts` — cron jobs: risk engine, subscription payment/expiry sweep, spy protocol sweep
  - `sentiment/duckduckgo.ts` — free web-scraped market sentiment/news signal
  - `ai/persona.ts` — AJIKE's LangGraph reasoning graph (classify → chain-of-thought → tree-of-thoughts reply), personalized by first name
  - `wallet/tron.ts` — TRON address derivation (BIP44 path `m/44'/195'/0'/0/{userId}`) and TronGrid USDT transfer lookups
  - `subscription.ts` — subscription lifecycle (create/activate/expire/usable check)
  - `crypto.ts` — AES-256-GCM encryption for user-linked Bybit API keys
  - `repo.ts` — all DB reads/writes for users, target boxes, trades, risk events, subscriptions, bot settings
- DB schema (source of truth): `lib/db/src/schema/` (`users`, `targetBoxes`, `trades`, `riskEvents`, `subscriptions`, `settings`)

## Architecture decisions

- Multi-tenant: each Telegram user links their own Bybit API key via `/link_bybit`; keys are AES-256-GCM encrypted at rest, never stored in plaintext, and the linking message is deleted from chat immediately after processing.
- The bot runs in-process with the Express API server (single deployable).
- Sentiment/"Spy Protocol" uses free DuckDuckGo HTML scraping instead of paid X/Twitter or news APIs, per explicit user direction.
- Real trading only: no simulated/paper trading mode exists. All balance checks and orders hit the user's real linked Bybit account (testnet or live, user's choice).
- Subscriptions gate `/link_bybit` and `/new_target` only — `/status` and full history remain visible during lockdown (nothing is deleted on expiry, just re-locked).
- Every user gets an internal account code (`AJK-000123`) issued at first `/start`, shown before any Bybit linking is possible.
- Admin dashboard lives entirely inside Telegram (`/admin` command, admin-only, gated by `TELEGRAM_ADMIN_CHAT_ID`) — no separate web UI. Settings (drawdown %, base leverage, plan price, subscription days) are edited via inline keyboard + a plain-text follow-up reply, backed by an in-memory pending-action map.
- TRON keys are never stored — every deposit address is derived on-demand from `TRON_MASTER_MNEMONIC` using the user's internal numeric ID as the derivation index.

## Product

- `/start` — issues/shows internal account code, subscription deposit address for new users; re-greets returning users by first name and box count
- `/subscribe` — shows/re-checks TRON deposit address and activates subscription on qualifying payment
- `/link_bybit <apiKey> <apiSecret> [testnet|live]` — securely link a Bybit account (requires active subscription)
- `/new_target` — guided wizard to open a Target Box (requires active subscription; refuses to start if live Bybit balance is below stated capital)
- `/status` — user's own active Target Boxes with progress bars (always visible, even when subscription is locked)
- `/audit` — admin-only ledger of every user's Target Boxes
- `/admin` — admin-only dashboard to view/edit bot-wide risk & subscription settings, view live stats, or broadcast a message to all users
- Free-text chat — AJIKE responds via its LangGraph reasoning persona, aware of the user's live balance and active boxes, addressing them by name
- Automated risk engine (every 5 min per active box): dynamic daily drawdown breaker, trailing profit lock near target, dynamic leverage cap from volatility + days-to-deadline, deadline auto-close
- Subscription sweep (every 5 min): auto-activates on detected TRON payment, auto-expires and locks out overdue accounts
- Spy Protocol sweep (every 15 min): scans web sentiment for high-impact keywords and alerts the admin

## User preferences

- Real, live-money functionality only — no simulated/demo trading logic wanted.
- Sentiment/news signal must use free web scraping (DuckDuckGo), not paid third-party APIs (explicitly rejected Twitter/X firehose and paid news APIs) — this is currently in tension with the original spec's paid Twitter/X sentiment firehose and MT5/Oanda forex requirements, which are intentionally NOT built; flagged to user, awaiting direction.
- Wants real LangChain/LangGraph reasoning (not hand-rolled JSON prompting) — implemented as a `StateGraph`.
- Wants a Telegram Mini App front-end — not yet started; planned as a follow-up, likely a separate React+Vite artifact using the Telegram WebApp SDK.
- Asked for Replit vs Replit Autoscale hosting advice: Replit Autoscale is unsuitable for this bot (it scales to zero on idle, which breaks long-polling and the cron-based risk/subscription sweeps); a Reserved VM or an always-on host like Replit is required for genuine 24/7 uptime. Still needs to be discussed/decided with the user.

## Gotchas

- Migrated from Telegraf to grammy — Telegraf's bundled node-fetch v2 breaks under Node 24's native AbortSignal. `grammy`/`@grammyjs/*` must stay externalized in `build.mjs`'s esbuild config or bundling fails with a `platform.node` module error.
- The bot will not launch if `TELEGRAM_BOT_TOKEN` is unset — server still runs (health checks pass) but logs a warning and skips bot startup.
- `deriveTronAddress`/subscription checks will throw if `TRON_MASTER_MNEMONIC` is unset — required for any subscription flow to work at all.
- `/new_target` and any live risk-engine action fail silently into a logged error if a user's Bybit keys are invalid/expired — always check `/link_bybit` was re-run after rotating keys.
- Leverage cap, drawdown threshold, plan price, and subscription length are all live-editable via `/admin` (stored in the `bot_settings` singleton row) — no redeploy needed to tune them.
- Not yet built: Telegram Mini App, MT5/Oanda forex execution, paid sentiment firehose, and any options/derivatives beyond linear USDT perpetuals on Bybit.

## Replit Deployment

The project is configured for a **single Replit web service** — one process, one port, full stack.

### How the build works
1. `pnpm install --frozen-lockfile` — install all workspace deps
2. `PORT=8080 BASE_PATH=/ pnpm --filter @workspace/ajike-miniapp run build` — Vite compiles the mini app to `artifacts/ajike-miniapp/dist/public/`
3. `pnpm --filter @workspace/api-server run build` — esbuild bundles the server to `artifacts/api-server/dist/index.mjs`

### How the runtime works
`node --enable-source-maps artifacts/api-server/dist/index.mjs` starts the single Express process which:
- Handles `/api/*` routes (REST API + SSE stream)
- Starts the Telegram bot (long-poll)
- Runs cron sweeps (risk engine, subscription sweep, spy protocol)
- Serves Vite-built static assets from `artifacts/ajike-miniapp/dist/public/`
- Falls back to `index.html` for all unmatched routes (SPA routing via wouter)

### Steps to deploy on Replit
1. Push this repo to GitHub
2. In Replit: **New → Web Service → Connect your repo**
3. Replit auto-detects `render.yaml` — review and confirm settings
4. Set every `sync: false` env var in **Environment** tab before first deploy:
   - `DATABASE_URL` (from Replit Postgres or external provider)
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID`
   - `BYBIT_KEY_ENCRYPTION_SECRET`, `MASTER_MNEMONIC`, `SESSION_SECRET`
   - Optional: `MINIAPP_URL`, `OPENROUTER_API_KEY`, `CLOUDFLARE_*`, `GEMINI_API_KEY`, etc.
5. Run schema migration **once** before first start:
   `DATABASE_URL=<prod_url> pnpm --filter @workspace/db run push`
6. Deploy — Replit runs the build command then starts the service

### ⚠️ Plan requirement
Use at least the **Starter plan ($7/mo)**. The Free plan spins down after 15 min of inactivity, which kills the Telegram long-poll and all cron sweeps. The bot will appear to work but silently stop processing trades and subscriptions overnight.

### Files
- `render.yaml` — service definition, build/start commands, env var declarations
- `.node-version` — pins Node 24
- `.gitignore` — excludes `node_modules/`, `dist/`, secrets

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
