---
name: Conversation history persistence
description: How AJIKE's conversation history is stored — forever in DB, never pruned, only windowed for prompt injection
---

## Rule
`appendConversationTurn` inserts user+assistant rows into `conversation_history` and **never deletes** them. The `_maxHistory` parameter is vestigial (kept for API compatibility) and controls nothing in the DB.

`getConversationHistory(userId, limit)` queries the latest `limit*2` rows and returns them oldest-first for prompt injection. This is the only windowing — the DB keeps everything.

**Why:** The user explicitly required AJIKE to remember all conversations forever, even 20 years in. Pruning rows from the DB violates that contract. Prompt window is separate from storage.

**How to apply:** Never add a DELETE or prune loop inside `appendConversationTurn`. If storage costs become a concern, archive to cold storage — do not delete. The `getConversationHistory` call already handles the prompt window limit.
