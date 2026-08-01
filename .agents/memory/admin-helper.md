---
name: Admin identity helper
description: Single source of truth for isAdminId() — lives in src/lib/adminHelper.ts
---

## Rule
`isAdminId(telegramId: number)` lives in `artifacts/api-server/src/lib/adminHelper.ts`. It reads `TELEGRAM_ADMIN_CHAT_ID` from env and returns true if the ID matches.

Import it in:
- `src/bot/index.ts` — inline local function should be replaced with import if ever refactored
- `src/routes/miniapp.ts` — already imported as `checkIsAdmin`
- Any new route that needs admin gating

**Why:** Having the same logic in two places is a drift risk. Single source of truth prevents one copy being updated and the other not.

**How to apply:** Always import from `../lib/adminHelper` (in routes) or `./adminHelper` path as appropriate. Never inline the check.
