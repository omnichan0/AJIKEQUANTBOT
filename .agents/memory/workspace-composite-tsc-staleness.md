---
name: Workspace TS composite project staleness
description: Editing a lib/* package's schema/source doesn't propagate to dependent packages' type-checking until the package's own dist declaration files are rebuilt.
---

In this pnpm monorepo, internal `lib/*` packages (e.g. `@workspace/db`) use composite TypeScript projects with `outDir: dist` and are consumed by other packages via project references. Even though the package's `package.json` `exports` field points at `./src/index.ts`, TypeScript's project-reference resolution for composite dependencies reads the **built `.d.ts` files in `dist/`**, not `src/` directly.

**Why:** Composite project references are designed for incremental builds — TS trusts the emitted declaration output as the contract, not the live source. So adding a column/field to a `lib/db` schema and immediately running `tsc --noEmit` in a dependent artifact (e.g. `api-server`) will show stale type errors (missing the new field) even though the source is correct.

**How to apply:** After changing source in any composite `lib/*` package that other packages import, rebuild its declarations before trusting a downstream typecheck: `pnpm --filter <pkg> exec tsc -b --force`. If errors persist, also clear stale `.tsbuildinfo` caches (`tsconfig.tsbuildinfo` in the package and in dependents) before re-running `tsc --noEmit`.
