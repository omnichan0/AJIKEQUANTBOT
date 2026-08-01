import { invokeWithFallback } from "./persona";
/**
 * AJIKE web intelligence toolkit.
 *
 * Exposes four capabilities to the reasoning graph:
 *   webSearch()        — multi-engine (SearXNG meta + DuckDuckGo), deduplicated
 *   fetchPageText()    — full-page text extraction from any URL (cheerio scrape)
 *   searchYoutube()    — YouTube search via ytInitialData parsing (no API key)
 *   (searchPerplexity removed — Groq-only architecture, no OpenRouter)
 *
 * All functions are graceful — they return empty / null on failure rather than
 * throwing, so a network hiccup never crashes the reasoning graph.
 */

import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";
import { searchDuckDuckGo } from "../sentiment/duckduckgo";
import { searchSearXNG } from "../sentiment/searxng";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export interface WebSearchResult {
  title: string;
  snippet: string;
  url: string;
}

/**
 * Multi-engine web search — SearXNG (aggregates Google/Bing/Brave/DDG/Qwant
 * and 70+ other engines) + DuckDuckGo run in parallel, results deduplicated by URL.
 *
 * If SearXNG's public instances are all down, DuckDuckGo results still come
 * through. If DDG is blocked, SearXNG results still come through. Resilient.
 */
export async function webSearch(query: string, limit = 6): Promise<WebSearchResult[]> {
  const [searxRes, ddgRes] = await Promise.allSettled([
    searchSearXNG(query, Math.ceil(limit * 0.7) + 2, "general"),
    searchDuckDuckGo(query, Math.ceil(limit * 0.7) + 2),
  ]);
  const seen = new Set<string>();
  const merged: WebSearchResult[] = [];
  for (const r of [searxRes, ddgRes]) {
    if (r.status !== "fulfilled") continue;
    for (const s of r.value) {
      const key = s.url || s.title;
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(s);
      }
    }
  }
  return merged.slice(0, limit);
}

/**
 * Fetch and extract readable text from any URL.
 * Strips scripts, styles, nav, headers, and footers — returns body prose only.
 */
export async function fetchPageText(url: string, maxChars = 4000): Promise<string> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok) return `Could not fetch page (status ${res.status}).`;
    const html = await res.text();
    const $ = cheerio.load(html);
    $("script, style, nav, footer, header, noscript, aside").remove();
    const text = $("body").text().replace(/\s+/g, " ").trim();
    return text.slice(0, maxChars);
  } catch (err) {
    logger.warn({ err, url }, "fetchPageText failed");
    return "Could not fetch that page.";
  }
}

// ── YouTube ──────────────────────────────────────────────────────────────────

export interface YoutubeVideoResult {
  title: string;
  videoId: string;
  url: string;
}

/**
 * Search YouTube by scraping the ytInitialData blob — no API key required.
 * Returns video titles + IDs; use fetchPageText on the video URL for description.
 */
export async function searchYoutube(query: string, limit = 5): Promise<YoutubeVideoResult[]> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      { headers: { "User-Agent": UA } },
    );
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    if (!match?.[1]) return [];
    const data = JSON.parse(match[1]) as unknown;
    const results: YoutubeVideoResult[] = [];
    const walk = (node: unknown) => {
      if (results.length >= limit || !node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if (obj["videoRenderer"] && typeof obj["videoRenderer"] === "object") {
        const vr = obj["videoRenderer"] as Record<string, unknown>;
        const videoId = vr["videoId"];
        const titleObj = vr["title"] as { runs?: { text?: string }[] } | undefined;
        const title = titleObj?.runs?.[0]?.text;
        if (typeof videoId === "string" && title) {
          results.push({ title, videoId, url: `https://www.youtube.com/watch?v=${videoId}` });
        }
        return;
      }
      for (const value of Object.values(obj)) {
        if (results.length >= limit) return;
        if (Array.isArray(value)) { for (const v of value) walk(v); }
        else if (value && typeof value === "object") walk(value);
      }
    };
    walk(data);
    return results.slice(0, limit);
  } catch (err) {
    logger.warn({ err, query }, "searchYoutube failed");
    return [];
  }
}

export async function fetchYoutubeTranscriptSummaryHint(videoId: string): Promise<string> {
  return `Video reference: https://www.youtube.com/watch?v=${videoId}. I can see its title and search context, but I cannot watch or transcribe the video itself yet — summarize based on the title/description and be upfront about that limit.`;
}

// ── Kimi K2.6 intelligence synthesis ─────────────────────────────────────────

/**
 * Synthesise raw intelligence snippets using Kimi K2.6 (AJIKE's primary brain).
 *
 * The pattern is: scrape first (zero-API sources give you current raw data),
 * then ask Kimi to reason over it. Kimi's 262k-token context can hold hundreds
 * of news snippets at once and extract the signal from the noise in one pass.
 *
 * No extra API key — uses the existing CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN.
 * Falls back gracefully to null if Cloudflare is not configured.
 *
 * @param question        What you want Kimi to answer or synthesise.
 * @param contextSnippets Raw text items (headlines, posts, RSS bodies) to reason over.
 * @param maxTokens       Answer length cap (default 600).
 */
export async function synthesizeWithKimi(
  question: string,
  contextSnippets: string[] = [],
  maxTokens = 600,
): Promise<string | null> {
  const contextBlock = contextSnippets.length
    ? `\n\nLive intelligence context (scraped in real time — use this as your source of truth for current events):\n${contextSnippets.slice(0, 50).map((s, i) => `[${i + 1}] ${s}`).join("\n")}`
    : "";
  const prompt = `${question}${contextBlock}`;
  try {
    return await invokeWithFallback([{ role: "user", content: prompt }], { maxTokens });
  } catch (err) {
    logger.warn({ err }, "[Kimi synthesis] invokeWithFallback threw");
    return null;
  }
}
