---
name: Multi-exchange auto-detect must not spray live credentials
description: When a feature accepts an API key/secret without the user naming which exchange it belongs to, never probe every supported exchange's authenticated endpoint with a LIVE credential to guess.
---

Rule: auto-detection-by-trial-authentication (looping over every supported exchange and calling an
authenticated endpoint with the user's key/secret to see which one accepts it) is acceptable for
**testnet** credentials only. For **live** credentials, require the user to name the exchange
explicitly instead of guessing.

**Why:** a live API key + secret sent to N unrelated exchanges' authenticated APIs is a real credential
exposure (the key materials leave the intended exchange's boundary) and can trip anti-fraud / abnormal-
access alerts or IP-based rate limiting on exchanges the user never intended to touch. This was flagged
as a publish-blocking finding by code review on the AJIKE trading bot's `/link_exchange` auto-detect
feature.

**How to apply:** any "figure out which provider this credential belongs to" convenience feature across
multiple financial/API providers should gate blind multi-provider probing behind a safe mode (sandbox/
testnet) and demand explicit provider selection once real money or live credentials are involved.
