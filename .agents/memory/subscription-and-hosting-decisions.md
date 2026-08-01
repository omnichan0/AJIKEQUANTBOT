---
name: Subscription and hosting decisions for bot-style apps
description: Non-obvious design decisions for TRON/crypto subscription gating and 24/7 bot hosting on Replit — useful for any Telegram bot or long-polling service project.
---

## TRON subscription payments without a paid API
Per-user deposit addresses can be derived on-demand from a single BIP39 mnemonic (`TronWeb.fromMnemonic(mnemonic, "m/44'/195'/0'/0/{index}")`) — no need to store per-user private keys. Payment confirmation works via the free TronGrid public REST API (`api.trongrid.io/v1/accounts/{address}/transactions/trc20`), no paid key required.

**Why:** avoids custodying individual keys and avoids paid blockchain APIs, matching a "free APIs only" project constraint.

**How to apply:** use the user's internal numeric DB id as the derivation index so addresses are deterministic and never collide; never persist the mnemonic-derived private key, only the derived address.

## Replit Autoscale is wrong for long-polling bots / cron schedulers
Replit Autoscale deployments scale to zero on idle. Any service that does Telegram long-polling or runs `node-cron` background sweeps will silently stop working between requests once idle, because there's no incoming HTTP request to keep it alive.

**Why:** discovered while advising on hosting for a Telegram bot with 5-minute risk-check and subscription-check cron jobs.

**How to apply:** for any bot/cron-driven service, recommend a Reserved VM (Replit) or an always-on external host (e.g. Render) instead of Autoscale.
