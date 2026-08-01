---
name: DataFlowReactor + MarketBrain
description: 7-platform particle visualization and live market intelligence pipeline wired into AJIKE's brain
---

## DataFlowReactor (platforms.tsx)
Canvas-based particle stream at top of Platforms/MARKETS page. 7 lanes: BYBIT(#fbbf24) / GMX(#3b82f6) / HL(#22c55e) / dYdX(#a855f7) / HELIX(#06b6d4) / KALSHI(#f97316) / POLY(#ec4899). Particles spawn on every WS tick proportional to price delta magnitude. Gold burst = oracle lag signal. Reservoir strip at bottom shows live price per platform for the selected symbol. SyncMatrix kept below as detail view. `_pId` is a module-level counter for particle IDs.

**Why:** User wants to visually SEE the latency arb — Bybit lane always densest (moves first), other lanes lag visibly.

**How to apply:** DataFlowReactor is exported from platforms.tsx line ~800. REACTOR_PLATFORMS and REACTOR_PRICE_KEY are module-level constants. The Particle interface and _pId counter are also module-level.

## bybitTradeFeed.ts
Public Bybit WS → `publicTrade.{symbol}` + `allLiquidation.linear`. No auth. Exports: tradeBus EventEmitter, getRecentTrades(), getRecentLiquidations(). Block threshold: $100k. Started from oracleLag.startOracleLagMonitor() via static import.

## marketBrain.ts
Consumes tradeBus events. Computes: rolling 60s aggressor pressure per symbol, block trade ring (last 20), liquidation burst detection (cascade within 10s, $50k threshold). Exports getMarketBrainContext() — injected into AJIKE's buildContextBlock() via lazy Promise import (avoids circular dep). Block trades + liq bursts also emit on intelBus so miniapp sees them immediately.

**Why:** AJIKE should organically reference live market events in chat ("$2M BTC liq just happened...").

## wsServer.ts wiring
tradeBus events broadcast immediately as `{type:"trade",trade:...}` and `{type:"liquidation",liquidation:...}` WS frames. Rings (30 trades, 10 liqs) defined AFTER wss + broadcastText to avoid closure TDZ issues.

## persona.ts / context
- AjikeContext: demoMode, demoBalance, isDemo on boxes
- buildContextBlock: MARKET_DATA (always-on WS) + MODE (demo with balance) + PLATFORMS (7 with owl-eyes detail) + getMarketBrainContext() live pulse
- AJIKE_PERSONA.md: OWL_EYES, LATENCY_ARB_MECHANISM, MARKET_AWARENESS_VIBE, updated SELF_CONCEPT

## User account creation (schema reference)
Auto-created on first Telegram message. demoMode=true by default, demoBalance=$10,000.
- EVM wallets (Hyperliquid, Polymarket): polymarketWallets table, derivationIndex, address only; key derived in-memory from MASTER_MNEMONIC
- TRON wallets (subscriptions): tronAddress + derivationIndex; for payment collection
- CEX (Bybit, Kalshi): user must link own API keys via /link_bybit or /link_exchange
