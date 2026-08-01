/**
 * Multi-source RSS/Atom aggregator — global news, crypto, macro, regulatory.
 *
 * All feeds are free public RSS/Atom endpoints — no API keys required.
 * Covers mainstream newswires, crypto-native media, financial data, and
 * regulatory bodies whose announcements routinely move markets.
 *
 * Feeds are fetched in parallel with per-feed timeouts so a slow source
 * never blocks the rest.
 */

import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const UA = "Mozilla/5.0 (compatible; AJIKEBot/1.0)";

interface Feed { label: string; url: string }

// Extend this list freely — all public RSS/Atom, no auth needed
const FEEDS: Feed[] = [
  // ── Global mainstream newswires ───────────────────────────────────────────
  { label: "Reuters Business",  url: "https://feeds.reuters.com/reuters/businessNews" },
  { label: "BBC World",         url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { label: "AP Top News",       url: "https://feeds.apnews.com/rss/topnews" },
  { label: "Al Jazeera",        url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { label: "CNBC Markets",      url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },

  // ── Crypto-native media ───────────────────────────────────────────────────
  { label: "CoinDesk",          url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { label: "CoinTelegraph",     url: "https://cointelegraph.com/rss" },
  { label: "Decrypt",           url: "https://decrypt.co/feed" },
  { label: "The Block",         url: "https://www.theblock.co/rss.xml" },
  { label: "Bitcoin Magazine",  url: "https://bitcoinmagazine.com/.rss/full/" },

  // ── Macro / traditional finance ───────────────────────────────────────────
  { label: "Yahoo Finance Top", url: "https://finance.yahoo.com/rss/topstories" },
  { label: "Yahoo Finance News",url: "https://finance.yahoo.com/news/rssindex" },

  // ── Regulatory / central banks — high market impact ───────────────────────
  { label: "US Federal Reserve",url: "https://www.federalreserve.gov/feeds/press_all.xml" },
  { label: "SEC Press Releases",url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=&dateb=&owner=include&count=10&output=atom" },
];

async function parseFeed(feed: Feed, limitPerFeed: number): Promise<SentimentSnippet[]> {
  try {
    const res = await fetch(feed.url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const items: SentimentSnippet[] = [];
    $("item, entry").each((_, el) => {
      if (items.length >= limitPerFeed) return;
      const title = $(el).find("title").first().text().trim();
      if (!title) return;
      const desc = $(el)
        .find("description, summary, content")
        .first()
        .text()
        .replace(/<[^>]+>/g, "")
        
        .trim();
      const link =
        $(el).find("link").first().text().trim() ||
        $(el).find("link").first().attr("href") ||
        "";
      items.push({ title: `[${feed.label}] ${title}`, snippet: desc, url: link });
    });
    return items;
  } catch {
    return [];
  }
}

/**
 * Fetch all registered RSS feeds in parallel and return merged results.
 * @param limitPerFeed  Max items per individual feed (default 3).
 */
export async function getMultiSourceRss(limitPerFeed = 3): Promise<SentimentSnippet[]> {
  const results = await Promise.allSettled(FEEDS.map((f) => parseFeed(f, limitPerFeed)));
  const snippets: SentimentSnippet[] = [];
  let succeeded = 0;
  for (const r of results) {
    if (r.status === "fulfilled" && r.value.length > 0) {
      snippets.push(...r.value);
      succeeded++;
    }
  }
  logger.debug(
    { succeeded, total: FEEDS.length, snippets: snippets.length },
    "[RSS] Multi-feed fetch complete",
  );
  return snippets;
}
