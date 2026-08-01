/**
 * SearXNG meta-search — aggregates Google, Bing, DuckDuckGo, Brave, Qwant,
 * and dozens of other engines through community-operated public instances.
 *
 * SearXNG is open-source, privacy-preserving, and returns structured JSON.
 * Multiple instances are tried in sequence — if one is overloaded or
 * unreachable the next is used automatically. No API key required.
 *
 * Public instance list: https://searx.space/
 */

import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

// Community-operated public instances with JSON enabled.
// Listed roughly by reliability — add/remove freely as instances change.
const INSTANCES = [
  "https://searx.be",
  "https://searxng.world",
  "https://search.mdosch.de",
  "https://paulgo.io",
  "https://opnxng.com",
  "https://search.inetol.net",
  "https://priv.au",
];

interface SearxResult {
  title?: string;
  content?: string;
  url?: string;
  publishedDate?: string;
  engine?: string;
}

interface SearxResponse {
  results?: SearxResult[];
}

async function queryInstance(
  baseUrl: string,
  query: string,
  limit: number,
  category: string,
): Promise<SentimentSnippet[]> {
  const params = new URLSearchParams({
    q: query,
    format: "json",
    categories: category,
    time_range: "day",
    language: "en",
  });
  const res = await fetch(`${baseUrl}/search?${params}`, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; AJIKEBot/1.0)" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as SearxResponse;
  if (!data.results?.length) throw new Error("empty results");
  return data.results.slice(0, limit).map((r) => ({
    title: r.title ?? "(no title)",
    snippet: (r.content ?? ""),
    url: r.url ?? "",
  }));
}

/**
 * Query SearXNG for `query`, trying multiple public instances until one succeeds.
 * @param category  "news" for current events, "general" for broader web search.
 */
export async function searchSearXNG(
  query: string,
  limit = 8,
  category: "news" | "general" = "news",
): Promise<SentimentSnippet[]> {
  for (const instance of INSTANCES) {
    try {
      const results = await queryInstance(instance, query, limit, category);
      logger.debug({ instance, results: results.length }, "[SearXNG] Query succeeded");
      return results;
    } catch (err) {
      logger.debug({ instance, err: String(err) }, "[SearXNG] Instance failed, trying next");
    }
  }
  logger.warn({ query }, "[SearXNG] All instances failed");
  return [];
}

/**
 * Run multiple SearXNG queries in parallel and merge unique results.
 * Deduplicates by URL so the same article doesn't appear twice.
 */
export async function searchSearXNGMulti(
  queries: string[],
  limitPerQuery = 5,
): Promise<SentimentSnippet[]> {
  const results = await Promise.allSettled(
    queries.map((q) => searchSearXNG(q, limitPerQuery)),
  );
  const seen = new Set<string>();
  const merged: SentimentSnippet[] = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const s of r.value) {
      if (s.url && !seen.has(s.url)) {
        seen.add(s.url);
        merged.push(s);
      }
    }
  }
  return merged;
}
