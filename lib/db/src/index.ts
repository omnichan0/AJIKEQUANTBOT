import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// SSL behaviour:
// - sslmode=disable in the URL → no SSL (e.g. local dev without SSL)
// - Neon / hosted providers (*.neon.tech, *.supabase.co, etc.) → SSL on,
//   rejectUnauthorized: false (their intermediate cert chain can fail strict
//   verification in older Node CA bundles while still being fully encrypted)
// - PGSSL_NO_VERIFY=true env override → same relaxed mode for any host
// - Everything else → SSL on with full cert verification (strictest)
const url = process.env.DATABASE_URL!;
const sslDisabled = url.includes("sslmode=disable");
const isHostedProvider =
  url.includes(".neon.tech") ||
  url.includes(".supabase.co") ||
  url.includes(".supabase.com") ||
  url.includes(".render.com") ||
  url.includes(".cockroachdb.com");
const sslNoVerify = process.env.PGSSL_NO_VERIFY === "true" || isHostedProvider;

const sslConfig = sslDisabled
  ? false
  : sslNoVerify
    ? { rejectUnauthorized: false }
    : true;

export const pool = new Pool({
  connectionString: url,
  ssl: sslConfig,
  // Connection pool tuning — keeps AJIKE stable over days/weeks without leaks
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

// Log pool errors so they don't crash the process silently
pool.on("error", (err) => {
  console.error("[DB Pool] Unexpected pool error:", err.message);
});

export const db = drizzle(pool, { schema });

export * from "./schema";
