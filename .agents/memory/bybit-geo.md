---
name: Bybit geo-block in Replit
description: Bybit's public kline API returns 403 from CloudFront when called from Replit's IP range
---

## Rule
`getPublicKlineSeries` calls Bybit's public REST API which CloudFront geo-blocks Replit's hosted environment. This causes a 403 logged as WARN. The function returns `[]` on error, which flows through gracefully.

**Why:** Bybit restricts certain IP ranges via CloudFront distribution. Replit's IP (AWS region) is blocked. This is an infrastructure constraint, not a code bug.

**How to apply:**
- Never alert the user about this error — it's already handled gracefully.
- Spy protocol technical analysis returns `null` for technical field in hosted env (spy still sends sentiment-only alerts).
- Autonomous trading engine's `computeEntry` exits early when klines are empty — no positions taken when klines unavailable.
- If a user with their own VPS/server reports this not working, consider making the Bybit base URL configurable.
- Do NOT try to "fix" this with a proxy or retry loop — it's a geo-block, not a transient error.
