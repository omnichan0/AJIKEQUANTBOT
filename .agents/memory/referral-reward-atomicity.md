---
name: Referral reward grants must claim atomically before paying out
description: Flip the referralRewardGranted flag with a conditional WHERE clause first; only the caller that flips it proceeds to grant days. Prevents double-grant races across concurrent subscription-activation checks.
---

Pattern: `UPDATE users SET referralRewardGranted = true WHERE id = $1 AND referralRewardGranted = false RETURNING *`.
If the update returns no row, another caller already claimed it — skip the grant.

**Why:** subscription activation is checked from multiple independent triggers (Telegram bot poller,
mini-app `/subscribe/check` endpoint, scheduler sweep) that can race on the same user's first-ever
activation. Checking `if (!user.referralRewardGranted)` on a stale in-memory `user` object and then
granting + marking as two separate steps allows both callers to pass the check before either writes,
double-crediting the referrer with free subscription days (a financial-abuse vector).

**How to apply:** any "reward on first X" idempotency check tied to a boolean flag should use a single
conditional UPDATE as the claim, not a read-then-write pair — regardless of how many code paths can
trigger the reward.
