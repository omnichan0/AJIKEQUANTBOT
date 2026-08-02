/**
 * GDELT Project v2 — global real-time news intelligence. No API key required.
 *
 * GDELT monitors print, broadcast, and web news from 10,000+ media outlets in
 * 100+ languages across 215 countries, updated every 15 minutes. It is the same
 * open data layer used by intelligence agencies, academic researchers, and
 * quantitative funds for event-driven signals.
 *
 * Docs: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
 */

import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const GDELT_API = "https://api.gdeltproject.org/api/v2/doc/doc";

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string;
  domain?: string;
  language?: string;
  sourcecountry?: string;
}

interface GdeltResponse {
  articles?: GdeltArticle[];
}

/**
 * Fetch recent global news articles matching `query`.
 * @param timespan  GDELT timespan string: "15min" | "1h" | "6h" | "24h" etc.
 */
export async function getGdeltNews(
  query: string,
  limit = 10,
  timespan = "15min",
): Promise<SentimentSnippet[]> {
  try {
    const params = new URLSearchParams({
      query,
      mode: "artlist",
      maxrecords: String(Math.min(limit, 250)),
      format: "json",
      timespan,
      sort: "DateDesc",
    });

    const res = await fetch(`${GDELT_API}?${params}`, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AJIKEBot/1.0)" },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      logger.debug({ status: res.status, query }, "[GDELT] Request failed");
      return [];
    }

    const data = (await res.json()) as GdeltResponse;
    return (data.articles ?? []).slice(0, limit).map((a) => ({
      title: a.title ?? "(no title)",
      snippet: [a.domain, a.sourcecountry, a.seendate].filter(Boolean).join(" · "),
      url: a.url ?? "",
    }));
  } catch (err) {
    logger.debug({ query, msg: (err as any)?.message?.slice(0,60) }, "[GDELT] Fetch error (network)");
    return [];
  }
}

/**
 * Run parallel GDELT queries across multiple topics and merge unique results.
 * Ideal for the spy protocol sweep where you want broad global coverage.
 */
export async function getGdeltMulti(queries: string[], limit = 8): Promise<SentimentSnippet[]> {
  const results = await Promise.allSettled(queries.map((q) => getGdeltNews(q, limit)));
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
