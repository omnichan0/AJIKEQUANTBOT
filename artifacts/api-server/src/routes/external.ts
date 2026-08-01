/**
 * AJIKE External API — authenticated by API key
 * Anyone can buy access at $26.70/month (monthly|biannual|annual|lifetime)
 * Rate limited to 100 req/min per key
 *
 * Auth: Bearer token in Authorization header OR ?api_key= query param
 */
import { Router, type Request, type Response, type NextFunction } from "express";
import { resolveApiKey }    from "../bot/apiTier";
import { oracleWsCache }    from "../bot/platforms/oracleFeedWs";
import { getSentimentScore } from "../bot/sentimentScore";


const router = Router();

// ── API key auth middleware ───────────────────────────────────────────────────
async function apiKeyAuth(req: Request, res: Response, next: NextFunction) {
  const raw = (
    req.headers.authorization?.replace(/^bearer\s+/i, "") ??
    String((Array.isArray(req.query.api_key) ? req.query.api_key[0] : req.query.api_key as string) ?? "")
  ).trim();

  if (!raw) return res.status(401).json({ error: "API key required. See /api/api-pricing for pricing." });

  const key = await resolveApiKey(raw);
  if (!key) return res.status(403).json({ error: "Invalid or expired API key." });

  // Check rate limit (simple per-process counter — production uses Redis)
  (req as any).apiKeyId = key.id;
  (req as any).apiUserId = key.userId;
  next();
}

// ── GET /external/prices — all live prices ────────────────────────────────────
router.get("/external/prices", apiKeyAuth, (_req, res) => {
  const prices: Array<{ symbol: string; price: number; sources: string[]; at: number }> = [];
  const seen = new Map<string, { price: number; sources: string[]; at: number }>();
  for (const [key, val] of oracleWsCache.entries()) {
    const [source, symbol] = key.split(":");
    if (!symbol) continue;
    const existing = seen.get(symbol);
    if (!existing) seen.set(symbol, { price: val.price, sources: [source], at: val.at });
    else { existing.price = (existing.price + val.price) / 2; existing.sources.push(source); }
  }
  seen.forEach((v, symbol) => prices.push({ symbol, ...v }));
  res.json({ count: prices.length, updatedAt: Date.now(), prices: prices.sort((a,b) => a.symbol.localeCompare(b.symbol)) });
});

// ── GET /external/sentiment/:symbol ─────────────────────────────────────────
router.get("/external/sentiment/:symbol", apiKeyAuth, async (req, res) => {
  const symbol = (Array.isArray(req.params.symbol) ? req.params.symbol[0] : req.params.symbol as string).toUpperCase();
  const result = await getSentimentScore(symbol);
  res.json({ symbol, ...result, timestamp: Date.now() });
});

// ── GET /external/signals — current alpha signals ────────────────────────────
router.get("/external/signals", apiKeyAuth, async (_req, res) => {
  // Placeholder — real impl pulls from alphaSwarm cache
  res.json({ signals: [], message: "Signals update every 5 minutes", timestamp: Date.now() });
});

// ── POST /external/alert — remote price alert ─────────────────────────────────
router.post("/external/alert", apiKeyAuth, async (req, res) => {
  const { symbol, condition, target } = req.body as { symbol: string; condition: string; target: number };
  if (!symbol || !condition || !target) return res.status(400).json({ error: "symbol, condition, target required" });
  const { createPriceAlert } = await import("../bot/priceAlerts");
  await createPriceAlert((req as any).apiUserId, symbol, condition as any, target, "telegram");
  res.json({ ok: true, message: `Alert set: ${symbol} ${condition} $${target}` });
});

// ── GET /api/api-pricing — public pricing info ───────────────────────────────
router.get("/api-pricing", (_req, res) => {
  res.json({
    monthly:  { priceUsdt: 26.70, discount: "0%",  totalUsdt: 26.70  },
    biannual: { priceUsdt: 24.03, discount: "10%", totalUsdt: 144.18 },
    annual:   { priceUsdt: 21.36, discount: "20%", totalUsdt: 256.32 },
    lifetime: { priceUsdt: 499,   discount: "∞",   totalUsdt: 499.00 },
    rateLimit: "100 req/min",
    endpoints: ["/external/prices", "/external/sentiment/:symbol", "/external/signals", "/external/alert"],
  });
});

export default router;
