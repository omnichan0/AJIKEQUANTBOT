import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const FEEDS: Record<string, string> = {
  crypto: "https://finance.yahoo.com/news/rssindex",
  market: "https://finance.yahoo.com/rss/topstories",
};

export async function getYahooFinanceHeadlines(feed: "crypto" | "market" = "market", limit = 10): Promise<SentimentSnippet[]> {
  const url = FEEDS[feed] ?? FEEDS.market!;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) {
      logger.warn({ status: res.status }, "Yahoo Finance RSS request failed");
      return [];
    }
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const items: SentimentSnippet[] = [];
    $("item").each((_, el) => {
      if (items.length >= limit) return;
      const title = $(el).find("title").text().trim();
      const description = $(el).find("description").text().trim();
      const link = $(el).find("link").text().trim();
      if (title) {
        items.push({ title, snippet: description.replace(/<[^>]+>/g, ""), url: link });
      }
    });
    return items;
  } catch (err) {
    logger.error({ err }, "Yahoo Finance RSS fetch errored");
    return [];
  }
}
