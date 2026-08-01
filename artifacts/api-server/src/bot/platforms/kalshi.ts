/**
 * Kalshi official REST API client.
 *
 * Kalshi is a CFTC-regulated US prediction market exchange. AJIKE uses their
 * official REST API (no session hijacking) to trade macro/political event contracts.
 * This is a completely different asset class from crypto perps — Kalshi lets AJIKE
 * express views on Fed decisions, economic data, political outcomes, weather, etc.
 *
 * Authentication: email + password → bearer token (stored encrypted in DB per user).
 * All calls go to Kalshi's official trading API — no scraping, no browser mimicking.
 */

import { logger } from "../../lib/logger";

const KALSHI_BASE = "https://trading.kalshi.com/trade-api/v2";

// ── Auth ──────────────────────────────────────────────────────────────────────

export interface KalshiToken {
  token: string;
  expiresAt: Date;
}

/**
 * Logs in to Kalshi and returns a bearer token.
 * Tokens are short-lived (~24h). Callers should cache and reuse, re-logging on 401.
 */
export async function kalshiLogin(email: string, password: string): Promise<KalshiToken | null> {
  try {
    const res = await fetch(`${KALSHI_BASE}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, "Kalshi login failed");
      return null;
    }
    const data = (await res.json()) as { token?: string; member_id?: string };
    if (!data.token) return null;
    return { token: data.token, expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000) };
  } catch (err) {
    logger.warn({ err }, "Kalshi login threw");
    return null;
  }
}

// ── Market data ───────────────────────────────────────────────────────────────

export interface KalshiMarket {
  ticker: string;
  title: string;
  category: string;
  yes_bid: number;   // cents (0–100)
  yes_ask: number;
  volume: number;
  openInterest: number;
  closesAt: string;
}

/**
 * Lists open Kalshi markets, optionally filtered by event category.
 * Returns the most liquid ones first (by 24h volume).
 */
export async function getKalshiMarkets(
  token: string,
  opts?: { category?: string; limit?: number }
): Promise<KalshiMarket[]> {
  try {
    const params = new URLSearchParams({
      limit: String(opts?.limit ?? 50),
      status: "open",
      ...(opts?.category ? { event_ticker: opts.category } : {}),
    });
    const res = await fetch(`${KALSHI_BASE}/markets?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { markets?: {
      ticker: string; title: string; event_ticker: string;
      yes_bid: number; yes_ask: number; volume: number;
      open_interest: number; close_time: string;
    }[] };
    return (data.markets ?? [])
      .map((m) => ({
        ticker: m.ticker,
        title: m.title,
        category: m.event_ticker,
        yes_bid: m.yes_bid,
        yes_ask: m.yes_ask,
        volume: m.volume,
        openInterest: m.open_interest,
        closesAt: m.close_time,
      }))
      .sort((a, b) => b.volume - a.volume);
  } catch (err) {
    logger.warn({ err }, "Kalshi market list failed");
    return [];
  }
}

// ── Order execution ───────────────────────────────────────────────────────────

export interface KalshiOrderResult {
  orderId: string;
  status: string;
  filledContracts: number;
  costCents: number;
}

/**
 * Places a Kalshi order.
 * ticker  — market ticker, e.g. "FED-24DEC-T4.5"
 * action  — "buy" or "sell"
 * side    — "yes" or "no"
 * count   — number of contracts (each contract = $1 notional max)
 * price   — limit price in cents (1–99); for market, omit (server will fill at best ask)
 */
export async function placeKalshiOrder(params: {
  token: string;
  ticker: string;
  action: "buy" | "sell";
  side: "yes" | "no";
  count: number;
  price?: number;
}): Promise<KalshiOrderResult | null> {
  const { token, ticker, action, side, count, price } = params;
  try {
    const body: Record<string, unknown> = {
      ticker,
      action,
      side,
      count,
      type: price !== undefined ? "limit" : "market",
    };
    if (side === "yes" && price !== undefined) body["yes_price"] = price;
    if (side === "no" && price !== undefined) body["no_price"] = price;

    const res = await fetch(`${KALSHI_BASE}/portfolio/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "(no body)");
      logger.warn({ status: res.status, errText, ticker }, "Kalshi order failed");
      return null;
    }
    const data = (await res.json()) as {
      order?: { order_id?: string; status?: string; filled_count?: number; close_time?: string };
    };
    const order = data.order ?? {};
    return {
      orderId: order.order_id ?? "unknown",
      status: order.status ?? "submitted",
      filledContracts: order.filled_count ?? 0,
      costCents: (order.filled_count ?? 0) * (price ?? 50),
    };
  } catch (err) {
    logger.error({ err, ticker }, "Kalshi order threw");
    return null;
  }
}

// ── Portfolio ─────────────────────────────────────────────────────────────────

export interface KalshiPosition {
  ticker: string;
  title: string;
  yesContracts: number;
  noContracts: number;
  marketValue: number; // in cents
}

export async function getKalshiPositions(token: string): Promise<KalshiPosition[]> {
  try {
    const res = await fetch(`${KALSHI_BASE}/portfolio/positions?limit=50`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      market_positions?: {
        ticker: string; title?: string;
        position: number; market_exposure: number;
      }[];
    };
    return (data.market_positions ?? []).map((p) => ({
      ticker: p.ticker,
      title: p.title ?? p.ticker,
      yesContracts: p.position > 0 ? p.position : 0,
      noContracts: p.position < 0 ? Math.abs(p.position) : 0,
      marketValue: p.market_exposure,
    }));
  } catch (err) {
    logger.warn({ err }, "Kalshi positions fetch failed");
    return [];
  }
}

export async function getKalshiBalance(token: string): Promise<number> {
  try {
    const res = await fetch(`${KALSHI_BASE}/portfolio/balance`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { balance?: number };
    return (data.balance ?? 0) / 100; // cents → dollars
  } catch (err) {
    logger.warn({ err }, "Kalshi balance fetch failed");
    return 0;
  }
}
