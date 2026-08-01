---
name: Custodial HD wallet policy
description: Rules for per-user derived wallets (Polymarket/Polygon and any other chain) sharing the master mnemonic.
---

Every user gets a deterministic wallet derived from the single master mnemonic
(`TRON_MASTER_MNEMONIC`, reused across chains with chain-specific derivation paths — e.g.
Polygon/EVM uses `m/44'/60'/0'/0/{userId}`, Tron uses its own coin-type path). The database
only ever stores the derivation index and the resulting public address. Private keys are
derived fresh, in memory, for the single signing operation that needs them (a withdrawal,
an order signature) and are never logged, cached, or returned to any client — including the
wallet's own owner.

**Why:** the user explicitly confirmed this address-only, custodial model after being asked
directly — whoever holds a private key can drain that wallet directly, bypassing the app and
the database entirely, so a leaked key (to a user, in a log, in an API response) is a total
loss of that wallet's funds. Users interact with their balance only through deposit
addresses and an authenticated `/withdraw` flow that signs server-side.

**How to apply:** any new feature touching these wallets (funding, conversion, trading,
withdrawal) must go through server-side derive-sign-discard — never add an endpoint or bot
reply that surfaces a raw private key or the master mnemonic.
