/**
 * Twitter/X intelligence scraper — no API key required.
 *
 * Strategy (tried in order, first success wins per account):
 *   1. Twitter Syndication API  — `syndication.twitter.com/srv/timeline-profile/screen-name/:handle`
 *      Twitter's own embed endpoint, publicly accessible, returns structured JSON.
 *   2. Nitter public instances — open-source Twitter front-end mirrors;
 *      scraped via their RSS feeds (well-structured, no JS required).
 *
 * Watched accounts are split into tiers so a single unavailable tier
 * doesn't block the whole batch.
 */

import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";
import type { SentimentSnippet } from "./duckduckgo";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const TIMEOUT_MS = 8_000;

// ── Account list ─────────────────────────────────────────────────────────────
// Ordered: OSINT / breaking → regulatory → crypto → macro influencers
export const TWITTER_ACCOUNTS = [
  // Breaking / OSINT
  { handle: "disclosetv",        label: "Disclose.tv" },
  { handle: "WatcherGuru",       label: "Watcher Guru" },
  { handle: "unusual_whales",    label: "Unusual Whales" },
  { handle: "DeItaone",          label: "Delta One (FT)" },
  { handle: "markets",           label: "Bloomberg Markets" },
  // News wires
  { handle: "Reuters",           label: "Reuters" },
  { handle: "AP",                label: "AP" },
  { handle: "BBCBreaking",       label: "BBC Breaking" },
  { handle: "cnbc",              label: "CNBC" },
  // Regulatory
  { handle: "SECGov",            label: "SEC" },
  { handle: "CFTC",              label: "CFTC" },
  { handle: "federalreserve",    label: "Federal Reserve" },
  // Crypto
  { handle: "coindesk",          label: "CoinDesk" },
  { handle: "Cointelegraph",     label: "CoinTelegraph" },
  { handle: "Decrypt_Media",     label: "Decrypt" },
  { handle: "TheBlock__",        label: "The Block" },
  { handle: "whale_alert",       label: "Whale Alert" },
  { handle: "lookonchain",       label: "LookOnChain" },
  { handle: "zachxbt",           label: "ZachXBT (on-chain OSINT)" },
  // Market-moving voices
  { handle: "saylor",            label: "Michael Saylor" },
  { handle: "PeterSchiff",       label: "Peter Schiff" },
  { handle: "elonmusk",          label: "Elon Musk" },
  { handle: "realDonaldTrump",   label: "Trump" },
  { handle: "VitalikButerin",    label: "Vitalik" },
  { handle: "CryptoCapo_",       label: "Crypto Capo" },
  { handle: "rovercrc",          label: "Rover (quant)" },
];

// ── Nitter instances (fallback chain) ────────────────────────────────────────
const NITTER_INSTANCES = [
  "https://nitter.privacydev.net",
  "https://nitter.poast.org",
  "https://nitter.tiekoetter.com",
  "https://nitter.1d4.us",
  "https://nitter.kavin.rocks",
  "https://nitter.projectsegfau.lt",
];

// ── Syndication API ───────────────────────────────────────────────────────────

interface SyndicationTimeline {
  timeline?: {
    entries?: Array<{
      content?: {
        tweet?: {
          full_text?: string;
          id_str?: string;
          user?: { screen_name?: string };
        };
      };
    }>;
  };
}

async function fetchViaSyndication(
  handle: string,
  limit: number,
): Promise<string[]> {
  try {
    const url = `https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}?count=${limit * 2}&includeAvailabilityOfNextResults=true`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as SyndicationTimeline;
    const texts: string[] = [];
    for (const entry of data.timeline?.entries ?? []) {
      const tweet = entry.content?.tweet;
      if (tweet?.full_text) texts.push(tweet.full_text.replace(/https?:\/\/\S+/g, "").trim());
      if (texts.length >= limit) break;
    }
    return texts;
  } catch {
    return [];
  }
}

// ── Nitter RSS fallback ───────────────────────────────────────────────────────

async function fetchViaNitter(handle: string, limit: number): Promise<string[]> {
  for (const base of NITTER_INSTANCES) {
    try {
      const res = await fetch(`${base}/${handle}/rss`, {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const xml = await res.text();
      const $ = cheerio.load(xml, { xmlMode: true });
      const texts: string[] = [];
      $("item").each((_, el) => {
        if (texts.length >= limit) return;
        const raw = $(el).find("title").first().text().trim();
        if (raw && !raw.toLowerCase().startsWith("r to ") && raw.length > 10) {
          texts.push(raw.replace(/^RT by @\S+: /, "").trim());
        }
      });
      if (texts.length > 0) return texts;
    } catch {
      // try next instance
    }
  }
  return [];
}

// ── Public export ─────────────────────────────────────────────────────────────

interface TwitterAccount { handle: string; label: string }

async function scrapeAccount(
  acct: TwitterAccount,
  tweetsPerAccount: number,
): Promise<SentimentSnippet[]> {
  // Try syndication first (structured JSON), fall back to Nitter RSS
  let texts = await fetchViaSyndication(acct.handle, tweetsPerAccount);
  if (texts.length === 0) texts = await fetchViaNitter(acct.handle, tweetsPerAccount);
  return texts.map((t) => ({
    title: `[X:@${acct.handle}] ${t.slice(0, 100)}`,
    snippet: t,
    url: `https://twitter.com/${acct.handle}`,
  }));
}

/**
 * Scrape multiple Twitter/X accounts in parallel.
 * Returns snippets ordered by account tier (OSINT/breaking first).
 */
export async function getTwitterPosts(
  accounts: TwitterAccount[] = TWITTER_ACCOUNTS,
  tweetsPerAccount = 3,
): Promise<SentimentSnippet[]> {
  const results = await Promise.allSettled(
    accounts.map((a) => scrapeAccount(a, tweetsPerAccount)),
  );
  const snippets: SentimentSnippet[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") snippets.push(...r.value);
  }
  logger.debug(
    { accounts: accounts.length, snippets: snippets.length },
    "[Twitter] Scrape complete",
  );
  return snippets;
}
