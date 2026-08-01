---
name: Mini app admin console
description: Admin-only control room page in the mini app and its API routes
---

## Rule
The admin console (`/admin` route in mini app, rendered at `artifacts/ajike-miniapp/src/pages/admin.tsx`) is only shown when `profile.isAdmin === true`. It uses tabs: Status (live stats + settings), Users (searchable list + subpoena drill-down + grant sub), Boxes (all boxes filtered by status).

API routes at `/api/miniapp/admin/*` are all gated by `requireAdmin()` which checks `req.telegramUser.id` against `TELEGRAM_ADMIN_CHAT_ID`. The check is server-side — client-side visibility is just UX.

The layout at `artifacts/ajike-miniapp/src/components/layout.tsx` uses `isAdmin` from profile to switch between:
- User nav: Console / Chat / Boxes / Access / Identity
- Admin nav: Console / Chat / Control / Boxes / Identity

The Chat page (`/chat`) uses `/api/miniapp/chat` POST, which injects full persistent memory + conversation history into the AI context. All users get the same AJIKE persona — same bot, same identity awareness.

**Why:** Admin needed a dedicated control room separate from normal user flow, while keeping chat available for both.

**How to apply:** Any new admin-only pages should check `profile.isAdmin` client-side for rendering AND have server-side `requireAdmin()` protection on their API routes.
