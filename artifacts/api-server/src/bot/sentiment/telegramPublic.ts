/**
 * Public Telegram channel scraper — real-time OSINT from the world's fastest
 * breaking-news channels.
 *
 * Public Telegram channels expose a static preview page at t.me/s/{handle}
 * that can be scraped without authentication or a Telegram account. Many of
 * the fastest OSINT/geopolitical/crypto channels publish here minutes or hours
 * before mainstream media. No API key required.
 *
 * When a channel is unavailable or blocks scraping it is silently skipped —
 * the rest of the batch continues unaffected.
 */

import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

export interface TgChannel { handle: string; label: string }

// ── Channel list (50+ channels) ───────────────────────────────────────────────
// Ordered: OSINT/breaking first, then crypto/finance, then geopolitical, then government
export const WATCH_CHANNELS: TgChannel[] = [
  // ── Top-tier OSINT / real-time global intelligence ─────────────────────────
  { handle: "disclosetv",            label: "Disclose.tv" },
  { handle: "intelslava",            label: "Intel Slava Z" },
  { handle: "warmonitor1",           label: "War Monitor" },
  { handle: "WarMonitor3",           label: "War Monitor 3" },
  { handle: "intel_briefing",        label: "Intel Briefing" },
  { handle: "OSINTdefender",         label: "OSINT Defender" },
  { handle: "ArcticOSINT",           label: "Arctic OSINT" },
  { handle: "IntelligenceOSINT",     label: "Intelligence OSINT" },
  { handle: "breakingaviation",      label: "Breaking Aviation" },
  { handle: "operationszone",        label: "Operations Zone" },
  { handle: "ShadowBreaking",        label: "Shadow Breaking" },

  // ── Major wire services / mainstream news ─────────────────────────────────
  { handle: "bbcnews",               label: "BBC News" },
  { handle: "reuters",               label: "Reuters" },
  { handle: "AP",                    label: "AP Wire" },
  { handle: "aljazeera",             label: "Al Jazeera" },
  { handle: "cnbci",                 label: "CNBC International" },
  { handle: "financialtimes",        label: "Financial Times" },
  { handle: "bloombergmarkets",      label: "Bloomberg Markets" },
  { handle: "wsj",                   label: "Wall Street Journal" },
  { handle: "forexlive",             label: "ForexLive" },

  // ── Crypto / DeFi ─────────────────────────────────────────────────────────
  { handle: "cointelegraph",         label: "CoinTelegraph" },
  { handle: "coindesk",              label: "CoinDesk" },
  { handle: "whalewire",             label: "Whale Wire" },
  { handle: "whale_alert_io",        label: "Whale Alert" },
  { handle: "DecryptMedia",          label: "Decrypt" },
  { handle: "theblockresearch",      label: "The Block" },
  { handle: "BitcoinMagazine",       label: "Bitcoin Magazine" },
  { handle: "ajike-news",            label: "AJIKE News Feed" },
  { handle: "DeFiMillionaire",       label: "DeFi Millionaire" },
  { handle: "cryptochannel_io",      label: "Crypto Channel" },
  { handle: "AltcoinAlerts",         label: "Altcoin Alerts" },
  { handle: "CryptoAnalytics",       label: "Crypto Analytics" },
  { handle: "OnChainAlerts",         label: "On-Chain Alerts" },
  { handle: "nansen_alpha",          label: "Nansen Alpha" },
  { handle: "blockchaincenter_io",   label: "Blockchain Center" },

  // ── Trading / market signals ───────────────────────────────────────────────
  { handle: "markets_channel",       label: "Markets Channel" },
  { handle: "TradeIdeasHQ",          label: "Trade Ideas" },
  { handle: "MACROvore",             label: "MACROvore" },
  { handle: "CryptoSignals_org",     label: "Crypto Signals" },
  { handle: "QCPCapital",            label: "QCP Capital" },
  { handle: "GoldenEagleTrading",    label: "Golden Eagle Trading" },
  { handle: "binance_updates",       label: "Binance Updates" },
  { handle: "BybitAnnouncements",    label: "Bybit Announcements" },
  { handle: "OKXAnnouncements",      label: "OKX Announcements" },

  // ── Geopolitical / conflict zones ─────────────────────────────────────────
  { handle: "ukr_leaks_eng",         label: "Ukraine Leaks EN" },
  { handle: "RKadyrov_95",           label: "Kadyrov (Chechnya)" },
  { handle: "mod_russia_en",         label: "Russia MoD EN" },
  { handle: "UkraineNow",            label: "Ukraine Now" },
  { handle: "MiddleEastEye",         label: "Middle East Eye" },
  { handle: "IranIntl_En",           label: "Iran International EN" },
  { handle: "ChinaObserved",         label: "China Observed" },
  { handle: "taiwan_def_news",       label: "Taiwan Defense News" },
  { handle: "NorthKoreaNews",        label: "NK News" },

  // ── Regulatory / government / central banks ────────────────────────────────
  { handle: "federalreserveboard",   label: "Federal Reserve" },
  { handle: "SEC_News",              label: "SEC News" },
  { handle: "ECBComms",              label: "ECB" },
  { handle: "IMFNews",               label: "IMF News" },

  // ── Energy / commodities (oil moves crypto) ────────────────────────────────
  { handle: "energynews",            label: "Energy News" },
  { handle: "OilPriceNews",          label: "Oil Price News" },
  { handle: "GoldSilverNews",        label: "Gold & Silver News" },
];

async function scrapeChannel(
  ch: TgChannel,
  postsPerChannel: number,
): Promise<SentimentSnippet[]> {
  try {
    const res = await fetch(`https://t.me/s/${ch.handle}`, {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const items: SentimentSnippet[] = [];
    $(".tgme_widget_message").each((_, el) => {
      if (items.length >= postsPerChannel) return;
      const text = $(el)
        .find(".tgme_widget_message_text")
        .text()
        .replace(/\s+/g, " ")
        .trim();
      if (!text || text.length < 15) return;
      const href = $(el).find(".tgme_widget_message_date").attr("href") ?? "";
      items.push({
        title: `[TG:${ch.label}] ${text.slice(0, 120)}`,
        snippet: text,
        url: href,
      });
    });
    // Page lists oldest→newest; reverse so index 0 is the most recent post
    return items.reverse();
  } catch {
    return [];
  }
}

/**
 * Scrape multiple public Telegram channels in parallel.
 *
 * Channels run in batches of 20 at a time to avoid hammering Telegram's
 * server simultaneously — all still complete well within the spy protocol
 * timeout window.
 */
export async function getTelegramChannelPosts(
  channels: TgChannel[] = WATCH_CHANNELS,
  postsPerChannel = 3,
): Promise<SentimentSnippet[]> {
  // Fan out in chunks to be polite to Telegram's infrastructure
  const BATCH_SIZE = 20;
  const snippets: SentimentSnippet[] = [];

  for (let i = 0; i < channels.length; i += BATCH_SIZE) {
    const chunk = channels.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      chunk.map((c) => scrapeChannel(c, postsPerChannel)),
    );
    for (const r of results) {
      if (r.status === "fulfilled") snippets.push(...r.value);
    }
  }

  logger.debug(
    { channels: channels.length, snippets: snippets.length },
    "[TG] Public channel scrape done",
  );
  return snippets;
}
