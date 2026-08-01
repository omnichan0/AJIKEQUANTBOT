---
name: AJIKE Bot Architecture
description: Command map, key patterns, and feature locations for the AJIKE Telegram bot (api-server).
---

## Command map (artifacts/api-server/src/bot/index.ts)
- /start, /menu, /identity, /subscribe, /pay_btc, /tiers, /set_tier — account & subscription
- /link_bybit, /new_target, /status, /stop_target — Bybit trading
- /forex, /sentiment, /image, /media_help — market & media tools
- /save, /saved — bookmark AJIKE replies; uses `lastAjikeReply` Map<telegramId, string> in-memory; DB in saved_notes
- /grow — queues tool requests (tool_requests table); admin gets Approve/Deny inline keyboard (callback: tool_approve_<id> / tool_deny_<id>); on approve, appends to customDirectives
- /write — long-form writing via writeLongForm() in persona.ts; sends result as .txt document
- /teach, /directives, /forget_directives, /admin, /audit — admin only
- callback_query:data — tool_approve_/tool_deny_ (non-admin-gated for routing, admin check inside); admin:* (dashboard, settings)

## Key patterns
- `requireActiveSubscription(user)` — gates Bybit features; admin bypasses
- `miniAppButton()` — returns InlineKeyboard webApp button using MINIAPP_URL || REPLIT_DOMAINS env; added to /start, /menu
- `lastAjikeReply` Map — stored after every askAjike() call in message:text handler; cleared on bot restart (in-memory only)
- `documentCache` Map — PDF text stored per telegramId with 1h TTL
- `pendingAdminInput` Map — admin wizard state for dashboard setting changes

## DB tables (lib/db/src/schema/)
- users, target_boxes, trades, risk_events, subscriptions, bot_settings (standard)
- saved_notes — userId FK, content text, createdAt
- tool_requests — summary, reason, status(pending/approved/denied), requestedByTelegramId bigint, respondedAt

## Persona (artifacts/api-server/src/bot/ai/persona.ts)
- writeLongForm(topic, firstName, isCreator, customDirectives) — plan call (700 tok) + section calls (1800 tok each, up to 20 sections) → LongFormResult {title, content, sectionCount}
- askAjike() — LangGraph CoT/ToT pipeline: classify → research → respond
- narrateSentiment() — scheduler SPY PROTOCOL push

**Why:** Decisions recorded so future sessions don't re-discover the architecture by reading all files.
