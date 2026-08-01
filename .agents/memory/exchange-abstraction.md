---
name: Exchange abstraction must be used everywhere, not just the autonomous engine
description: getExchangeClient(user.exchangeName) is the single entry point for all trading/balance/leverage/kline calls; direct ./bybit/client imports outside the bybit adapter are a regression.
---

Any module that reads balance, klines, positions, or places/closes orders for a *user* must go through
`getExchangeClient(user.exchangeName ?? "bybit")` from `src/bot/exchanges`, using `ExchangeCreds` (has an
`exchange` field, not the old plain `{apiKey, apiSecret, testnet}` shape).

**Why:** multi-exchange support was added by migrating `autonomous.ts` and `index.ts`, but `risk.ts` (the
5-minute drawdown/leverage risk sweep) was missed because it predates the exchange abstraction and still
imported `./bybit/client` directly — non-Bybit users' risk controls silently no-op'd on the real exchange.
Caught only by an explicit code-review pass, not by typecheck (both shapes compile fine).

**How to apply:** when adding a new user-facing trading feature, grep for `bybit/client` imports outside
`exchanges/bybit.ts` before considering the feature done — any hit is a bug. Public/symbol-agnostic calls
(e.g. spy-protocol market scan with no user) can default to `getExchangeClient("bybit")`.
