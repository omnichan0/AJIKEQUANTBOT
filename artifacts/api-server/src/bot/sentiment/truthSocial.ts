/**
 * Truth Social intelligence scraper — no API key required.
 *
 * Truth Social exposes a Mastodon-compatible REST API at truthsocial.com/api.
 * Public timelines and search endpoints work without authentication, giving
 * AJIKE visibility into market-moving political commentary and breaking news
 * that often surfaces here before mainstream channels.
 *
 * Endpoints used (all public, no auth):
 *   GET /api/v1/timelines/public          — federated public timeline
 *   GET /api/v2/search?type=statuses&q=X  — full-text search by topic
 *   GET /api/v1/accounts/:id/statuses     — specific account feed (via lookup)
 */

import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const BASE = "https://truthsocial.com";
const UA = "Mozilla/5.0 (compatible; TruthSocialBot/1.0)";
const TIMEOUT_MS = 10_000;

// Key accounts to monitor (by username)
const WATCH_ACCOUNTS = [
  "realDonaldTrump",  // executive policy — market-moving in seconds
  "DonaldTrumpJr",
  "SenTedCruz",
  "RepMTG",
  "elonmusk",         // also posts here
];

// Search terms relevant to financial markets
const SEARCH_TERMS = ["bitcoin", "crypto", "tariff", "sanctions", "fed", "economy", "oil"];

interface TruthPost {
  id: string;
  content: string;
  url?: string;
  account?: { username?: string };
  created_at?: string;
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

// ── Public timeline ───────────────────────────────────────────────────────────

async function getPublicTimeline(limit = 20): Promise<SentimentSnippet[]> {
  try {
    const url = `${BASE}/api/v1/timelines/public?limit=${limit}&local=false`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const posts = (await res.json()) as TruthPost[];
    return posts.slice(0, limit).map((p) => ({
      title: `[Truth:@${p.account?.username ?? "?"}] ${stripHtml(p.content).slice(0, 100)}`,
      snippet: stripHtml(p.content),
      url: p.url ?? `${BASE}/@${p.account?.username ?? ""}`,
    }));
  } catch (err) {
    logger.warn({ err }, "[TruthSocial] Public timeline fetch failed");
    return [];
  }
}

// ── Topic search ──────────────────────────────────────────────────────────────

async function searchTopic(query: string, limit = 5): Promise<SentimentSnippet[]> {
  try {
    const params = new URLSearchParams({ q: query, type: "statuses", limit: String(limit) });
    const res = await fetch(`${BASE}/api/v2/search?${params}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { statuses?: TruthPost[] };
    return (data.statuses ?? []).slice(0, limit).map((p) => ({
      title: `[Truth:@${p.account?.username ?? "?"}/${query}] ${stripHtml(p.content).slice(0, 100)}`,
      snippet: stripHtml(p.content),
      url: p.url ?? `${BASE}/@${p.account?.username ?? ""}`,
    }));
  } catch (err) {
    logger.warn({ err, query }, "[TruthSocial] Search failed");
    return [];
  }
}

// ── Account lookup + feed ─────────────────────────────────────────────────────

async function getAccountFeed(username: string, limit = 3): Promise<SentimentSnippet[]> {
  try {
    // Step 1: resolve username → account ID
    const lookupRes = await fetch(
      `${BASE}/api/v1/accounts/lookup?acct=${encodeURIComponent(username)}`,
      {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!lookupRes.ok) return [];
    const acct = (await lookupRes.json()) as { id?: string; username?: string };
    if (!acct.id) return [];

    // Step 2: fetch recent statuses
    const feedRes = await fetch(
      `${BASE}/api/v1/accounts/${acct.id}/statuses?limit=${limit}&exclude_replies=true`,
      {
        headers: { "User-Agent": UA, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (!feedRes.ok) return [];
    const posts = (await feedRes.json()) as TruthPost[];
    return posts.slice(0, limit).map((p) => ({
      title: `[Truth:@${username}] ${stripHtml(p.content).slice(0, 100)}`,
      snippet: stripHtml(p.content),
      url: p.url ?? `${BASE}/@${username}`,
    }));
  } catch {
    return [];
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Pull intelligence from Truth Social in parallel:
 *  - Public timeline (general market/political sentiment)
 *  - Key account feeds (executive-level policy signals)
 *  - Coin/topic searches (specific market search terms)
 *
 * @param coinQuery  Specific coin or topic to search (e.g. "bitcoin", "tariff")
 */
export async function getTruthSocialPosts(coinQuery?: string): Promise<SentimentSnippet[]> {
  const searchQueries = coinQuery
    ? [coinQuery, ...SEARCH_TERMS.slice(0, 4)]
    : SEARCH_TERMS.slice(0, 5);

  const [timeline, ...rest] = await Promise.allSettled([
    getPublicTimeline(15),
    ...WATCH_ACCOUNTS.map((u) => getAccountFeed(u, 2)),
    ...searchQueries.map((q) => searchTopic(q, 3)),
  ]);

  const snippets: SentimentSnippet[] = [];
  for (const r of [timeline, ...rest]) {
    if (r.status === "fulfilled") snippets.push(...r.value);
  }
  logger.debug({ snippets: snippets.length }, "[TruthSocial] Scrape complete");
  return snippets;
}
