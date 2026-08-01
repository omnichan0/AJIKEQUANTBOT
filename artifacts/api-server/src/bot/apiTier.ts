/**
 * AJIKE Public API Tier
 * Anyone can create an API key — billed separately from platform subscription
 * Monthly:    $26.70
 * Bi-Annual:  $26.70 × 6 = $160.20 → with 10% discount = $144.18
 * Annual:     $26.70 × 12 = $320.40 → with 20% discount = $256.32
 * Lifetime:   $499 (optional premium)
 *
 * API gives access to:
 *   GET /external/prices        — live ticker (all assets)
 *   GET /external/sentiment     — current sentiment score per asset
 *   GET /external/signals       — AJIKE's current alpha signals
 *   GET /external/snapshot/:id  — user's portfolio snapshot (must own the key)
 *   POST /external/alert        — set a price alert remotely
 */
import { db }          from "@workspace/db";
import { apiKeysTable } from "@workspace/db";
import { eq, and }     from "drizzle-orm";
import crypto          from "crypto";


export const API_PRICING = {
  monthly:   { label: "Monthly",   months: 1,  priceUsdt: 26.70, discountPct: 0  },
  biannual:  { label: "Bi-Annual", months: 6,  priceUsdt: 144.18, discountPct: 10 },
  annual:    { label: "Annual",    months: 12, priceUsdt: 256.32, discountPct: 20 },
  lifetime:  { label: "Lifetime",  months: 0,  priceUsdt: 499.00, discountPct: 0  },
} as const;

export type BillingCycle = keyof typeof API_PRICING;

export function generateApiKey(): { raw: string; hash: string; prefix: string } {
  const raw    = "ajk_" + crypto.randomBytes(32).toString("hex");
  const hash   = crypto.createHash("sha256").update(raw).digest("hex");
  const prefix = raw.slice(0, 12);
  return { raw, hash, prefix };
}

export async function createApiKey(userId: number, label: string, cycle: BillingCycle) {
  const plan = API_PRICING[cycle];
  const { raw, hash, prefix } = generateApiKey();
  const expiresAt = plan.months > 0
    ? new Date(Date.now() + plan.months * 30 * 86_400_000)
    : null;
  await db.insert(apiKeysTable).values({
    userId, keyHash: hash, keyPrefix: prefix,
    label, billingCycle: cycle,
    priceUsdt: String(plan.priceUsdt),
    status: "pending_payment",
    expiresAt: expiresAt ?? undefined,
    rateLimit: 100,
  });
  return raw; // shown once — never stored
}

export async function resolveApiKey(rawKey: string): Promise<typeof apiKeysTable.$inferSelect | null> {
  const hash = crypto.createHash("sha256").update(rawKey).digest("hex");
  const [row] = await db.select().from(apiKeysTable).where(and(
    eq(apiKeysTable.keyHash, hash),
    eq(apiKeysTable.status, "active"),
  )).limit(1);
  if (!row) return null;
  // Update last used + request count
  await db.update(apiKeysTable).set({
    lastUsedAt: new Date(),
    requestCount: (row.requestCount ?? 0) + 1,
  }).where(eq(apiKeysTable.id, row.id));
  return row;
}

export async function activateApiKey(keyPrefix: string) {
  await db.update(apiKeysTable).set({ status: "active" })
    .where(eq(apiKeysTable.keyPrefix, keyPrefix));
}

export async function listUserApiKeys(userId: number) {
  return db.select({
    id: apiKeysTable.id, prefix: apiKeysTable.keyPrefix, label: apiKeysTable.label,
    billingCycle: apiKeysTable.billingCycle, priceUsdt: apiKeysTable.priceUsdt,
    status: apiKeysTable.status, expiresAt: apiKeysTable.expiresAt,
    lastUsedAt: apiKeysTable.lastUsedAt, requestCount: apiKeysTable.requestCount,
  }).from(apiKeysTable).where(eq(apiKeysTable.userId, userId));
}

export function formatApiPricing(): string {
  return (
    `🔑 *AJIKE API Access Pricing*\n\n` +
    `Monthly:   $26.70/month\n` +
    `Bi-Annual: $144.18 (10% off) = $24.03/mo\n` +
    `Annual:    $256.32 (20% off) = $21.36/mo\n` +
    `Lifetime:  $499.00 (unlimited)\n\n` +
    `Endpoints included:\n` +
    `GET /external/prices — all live prices\n` +
    `GET /external/signals — AJIKE's alpha signals\n` +
    `GET /external/sentiment — sentiment per asset\n` +
    `POST /external/alert — remote price alerts\n` +
    `GET /external/snapshot — your portfolio\n\n` +
    `Rate limit: 100 req/min\n\n` +
    `Use /api_key_create <label> <monthly|biannual|annual|lifetime> to generate your key.`
  );
}
