---
name: Grant free sub workflow
description: Admin can grant free subscriptions via /users button or /user command; requires derivationIndex placeholder
---

## Rule
`grantFreeSubscription(userId, days)` in repo.ts:
1. If a subscription row exists: `UPDATE` to extend expiry (stacks on current expiry or starts from now if expired).
2. If no row exists (user never ran /subscribe): `INSERT` with `derivationIndex: -1` as a placeholder. The real TRON address and derivation index are assigned on first `/subscribe` command.

`derivationIndex` is `NOT NULL` in the subscriptions table schema. When inserting an admin-granted row, use `-1` as the sentinel value meaning "not yet assigned a real address."

**Why:** Admin may want to grant access before a user has gone through /subscribe flow. The first /subscribe call after grant will either update the existing row (if sub exists with placeholder) or see an active subscription and skip creation.

**How to apply:** Any insert into `subscriptionsTable` must include `derivationIndex`. Use `-1` for admin grants, use the real wallet derivation index from TRON wallet generation for user-initiated subscriptions.
