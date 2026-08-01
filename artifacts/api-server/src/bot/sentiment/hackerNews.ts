/**
 * Hacker News — Y Combinator's tech/finance/crypto community signal.
 *
 * HN surfaces exchange hacks, protocol exploits, regulatory announcements,
 * and market-moving technical analyses before most media outlets.
 * No API key required.
 *
 * Three modes:
 *   getHackerNewsItem(id)   — fetch a single item by ID (used by intelligenceStream
 *                             for real-time new-item tracking via maxitem polling)
 *   getHackerNewsTop()      — front-page signal (spy protocol batch use)
 *   searchHackerNews(q)     — Algolia full-text search — last 1 HOUR for real-time
 *                             alignment with streaming market data
 */

import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const HN_API  = "https://hacker-news.firebaseio.com/v0";
const ALGOLIA = "https://hn.algolia.com/api/v1";

// ── Shared item shape ─────────────────────────────────────────────────────────

export interface HNItem {
  id?: number;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  type?: string;
  /** Snippet built from story_text for callers that want inline context */
  snippet?: string;
}

// ── Single-item fetch (used by intelligenceStream for live tracking) ───────────

/**
 * Fetch a single HN item by ID. Returns null if the item is not a story,
 * has no title, or the fetch fails. Used by the 2-second maxitem poller
 * in intelligenceStream.ts to deliver new stories as fast as market ticks.
 */
export async function getHackerNewsItem(id: number): Promise<HNItem | null> {
  try {
    const res = await fetch(`${HN_API}/item/${id}.json`, {
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const item = (await res.json()) as HNItem & { story_text?: string; type?: string };
    if (!item?.title || item.type !== "story") return null;
    return {
      ...item,
      snippet: item.story_text
        ? item.story_text.replace(/<[^>]+>/g, "")
        : `Score: ${item.score ?? 0} · Comments: ${item.descendants ?? 0}`,
    };
  } catch {
    return null;
  }
}

// ── Top-ranked front-page stories (spy protocol batch) ───────────────────────

/** Top-ranked front-page stories — broad tech/finance signal. */
export async function getHackerNewsTop(limit = 5): Promise<SentimentSnippet[]> {
  try {
    const idsRes = await fetch(`${HN_API}/topstories.json`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!idsRes.ok) return [];
    const ids = ((await idsRes.json()) as number[]).slice(0, limit * 4);

    const stories = await Promise.allSettled(
      ids.map((id) =>
        fetch(`${HN_API}/item/${id}.json`, { signal: AbortSignal.timeout(4000) })
          .then((r) => r.json() as Promise<HNItem>),
      ),
    );

    const snippets: SentimentSnippet[] = [];
    for (const s of stories) {
      if (snippets.length >= limit) break;
      if (s.status !== "fulfilled" || !s.value?.title) continue;
      snippets.push({
        title:   `[HN] ${s.value.title}`,
        snippet: `Score: ${s.value.score ?? 0} · Comments: ${s.value.descendants ?? 0}`,
        url:     s.value.url ?? "https://news.ycombinator.com",
      });
    }
    return snippets;
  } catch (err) {
    logger.warn({ err }, "[HN] Top stories fetch failed");
    return [];
  }
}

/**
 * Algolia full-text search — last 1 HOUR only.
 *
 * Anything older than 60 minutes is stale relative to AJIKE's streaming
 * market data. The 24-hour window was designed for batch analysis; this
 * 1-hour window keeps the spy protocol aligned with live price action.
 */
export async function searchHackerNews(query: string, limit = 5): Promise<SentimentSnippet[]> {
  try {
    // One hour ago
    const cutoff = Math.floor(Date.now() / 1000) - 3_600;
    const params = new URLSearchParams({
      query,
      tags: "story",
      numericFilters: `created_at_i>${cutoff}`,
      hitsPerPage: String(limit),
    });
    const res = await fetch(`${ALGOLIA}/search?${params}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{ title?: string; url?: string; story_text?: string; points?: number; objectID?: string }>;
    };
    return (data.hits ?? []).slice(0, limit).map((h) => ({
      title:   `[HN] ${h.title ?? "(no title)"}`,
      snippet: (h.story_text ?? "").replace(/<[^>]+>/g, ""),
      url:     h.url ?? `https://news.ycombinator.com/item?id=${h.objectID ?? ""}`,
    }));
  } catch (err) {
    logger.warn({ err, query }, "[HN] Algolia search failed");
    return [];
  }
}
