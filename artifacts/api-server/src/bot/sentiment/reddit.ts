/**
 * Reddit public JSON API — real-time crowd intelligence from key subreddits.
 *
 * Reddit's public endpoints return JSON for any public subreddit without
 * authentication (append .json to any listing URL). This gives AJIKE access
 * to the fastest crowd-sourced signal on the internet — retail sentiment,
 * breaking stories, and community reactions often appear here before
 * mainstream financial media picks them up.
 *
 * No API key required. Uses the public .json endpoints.
 */

import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const UA = "AJIKE-Intel/1.0 (market intelligence bot; contact admin)";

// Subreddit categories — tuned for market-moving signal, not noise
const FINANCE_SUBS = ["wallstreetbets", "stocks", "investing", "options", "SecurityAnalysis"];
const CRYPTO_SUBS = ["CryptoCurrency", "CryptoMarkets", "Bitcoin", "ethereum", "defi"];
const OSINT_SUBS = ["worldnews", "geopolitics", "Economics", "MiddleEast", "europe"];

export const DEFAULT_SUBS = [...FINANCE_SUBS, ...CRYPTO_SUBS, ...OSINT_SUBS];

interface RedditPost {
  data?: {
    title?: string;
    selftext?: string;
    url?: string;
    score?: number;
    num_comments?: number;
    permalink?: string;
    created_utc?: number;
    subreddit?: string;
  };
}

interface RedditListing {
  data?: { children?: RedditPost[] };
}

async function fetchSubreddit(sub: string, limit: number): Promise<SentimentSnippet[]> {
  const res = await fetch(`https://www.reddit.com/r/${sub}/new.json?limit=${limit}`, {
    headers: { "User-Agent": UA },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as RedditListing;
  return (data.data?.children ?? []).map((p) => ({
    title: `[r/${p.data?.subreddit ?? sub}] ${p.data?.title ?? ""}`.trim(),
    snippet: `↑${p.data?.score ?? 0} · ${p.data?.num_comments ?? 0} comments · ${(p.data?.selftext ?? "").slice(0, 150)}`,
    url: `https://reddit.com${p.data?.permalink ?? ""}`,
  }));
}

/**
 * Fetch recent posts from multiple subreddits in parallel.
 * Individual subreddit failures are silently dropped so one blocked sub
 * doesn't stop the rest.
 */
export async function getRedditPosts(
  subreddits: string[] = DEFAULT_SUBS,
  postsPerSub = 3,
): Promise<SentimentSnippet[]> {
  const results = await Promise.allSettled(subreddits.map((s) => fetchSubreddit(s, postsPerSub)));
  const snippets: SentimentSnippet[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") snippets.push(...r.value);
  }
  logger.debug({ count: snippets.length, subs: subreddits.length }, "[Reddit] Posts fetched");
  return snippets;
}
