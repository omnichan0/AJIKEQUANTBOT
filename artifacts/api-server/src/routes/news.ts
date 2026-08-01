/**
 * News feed endpoint — pulls from newsbroadcast.ts cached state
 * GET /api/miniapp/news → last N headlines with sentiment
 */
import { Router, type Request, type Response } from "express";
import { requireTelegramWebApp } from "../lib/telegramAuth";

const router = Router();

// News items are cached in-memory by newsbroadcast.ts
// We expose a simple getter here
let _newsCache: Array<{ title: string; source: string; url: string; sentiment: string; at: number }> = [];

export function updateNewsCache(items: typeof _newsCache) { _newsCache = items; }
export function getNewsCache() { return _newsCache; }

router.get("/miniapp/news", requireTelegramWebApp, (_req: Request, res: Response) => {
  res.json({ count: _newsCache.length, items: _newsCache.slice(0, 20) });
});

export default router;
