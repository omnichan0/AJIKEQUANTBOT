---
name: AI Code Proposals (Self-Modification Pipeline)
description: AJIKE proposes code changes stored in DB; admin reviews/edits/approves in admin console; approval writes files to disk.
---

## Architecture
DB table: `ai_code_proposals` (in `lib/db/src/schema/proposals.ts`)
Repo functions: `artifacts/api-server/src/bot/proposalRepo.ts`
Admin routes on `miniapp.ts`:
  - `GET /miniapp/admin/proposals[?status=pending]`
  - `GET /miniapp/admin/proposals/:id`
  - `PATCH /miniapp/admin/proposals/:id` (edit notes/files before approval)
  - `POST /miniapp/admin/proposals/:id/approve` → writes files to disk
  - `POST /miniapp/admin/proposals/:id/reject`
Admin UI: "Code" tab in admin.tsx `ProposalsPanel` component

## File Writing Safety
- `approveProposal()` resolves the workspace root as 4 levels up from `__dirname`
- Sanitizes paths — rejects any path that escapes workspace root
- Files are written synchronously with `fs.writeFile`

## Triggering Proposals
- Bot command `/grow <idea>` → `generateGrowTool()` in persona.ts → `createProposal()`
- Admin notified via Telegram on new pending proposal

**Why:** Allows AJIKE to propose her own capability expansions without admin having to write code, while keeping a human approval gate before any file is written.
