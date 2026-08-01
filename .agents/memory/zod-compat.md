---
name: Zod 3.25 compatibility
description: Zod 3.25+ changes how the namespace import works; drizzle-zod@0.8.3 requires zod/v4 subpath; generated api.ts must use named import.
---

## The problem (two-way conflict)
- Zod ≥3.25 is **required** by `drizzle-zod@0.8.3` (imports `zod/v4` subpath)
- Zod 3.25+ **breaks** `import * as zod from 'zod'` → `zod.string()` throws `TypeError: stringType is not a function` because the namespace import bypasses Zod's Proxy compatibility shim

## The fix
`lib/api-zod/src/generated/api.ts` must use:
```ts
import { z } from 'zod';   // ✅ works — goes through the Proxy wrapper
// NOT: import * as zod from 'zod';  ❌ breaks in 3.25+
```

## Rule
**Never regenerate `api.ts` with orval and commit it without replacing `import * as zod` → `import { z }` first.** orval@8.18 generates the broken pattern by default.

**Why:** Zod 3.25 restructured internals for the v3→v4 migration. The named `z` export is a Proxy that correctly resolves factory functions; the namespace star import gets raw module exports that don't go through the same path.
