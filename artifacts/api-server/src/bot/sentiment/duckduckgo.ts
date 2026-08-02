/**
 * DuckDuckGo open-net search — no keyword gate, no API key.
 *
 * AJIKE sees the full public web for any query she constructs.
 * Multiple search angles run in parallel (recent news, Reddit signal,
 * Twitter/social signal, raw topic) so she gets breadth, not just
 * the top-10 results of a single vanilla query.
 *
 * `scoreHighImpact` is kept as a utility for callers that want to
 * quickly triage which snippets carry market-moving signal — but it
 * is never used as a filter/gate inside this file.
 */
import * as cheerio from "cheerio";
import { logger } from "../../lib/logger";

export interface SentimentSnippet {
  title: string;
  snippet: string;
  url: string;
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// ── Core DDG HTML scraper ─────────────────────────────────────────────────────

async function ddgSearch(query: string, limit: number): Promise<SentimentSnippet[]> {
  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&df=d`,
      {
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const results: SentimentSnippet[] = [];
    $(".result").each((_, el) => {
      if (results.length >= limit) return;
      const title   = $(el).find(".result__title").text().trim();
      const snippet = $(el).find(".result__snippet").text().trim();
      const url     = $(el).find(".result__url").text().trim();
      if (title || snippet) results.push({ title, snippet, url });
    });
    return results;
  } catch (err) {
    logger.debug({ query, msg: (err as any)?.message?.slice(0,60) }, "[DDG] Scrape error (network)");
    return [];
  }
}

// ── Multi-angle open-net search ───────────────────────────────────────────────

/**
 * Search DuckDuckGo across multiple angles in parallel so AJIKE sees:
 *   • latest news hits  (past 24 h)
 *   • Reddit crowd wisdom
 *   • Twitter/social signal
 *   • raw topic pages (wiki, whitepapers, official sources)
 *
 * No keyword filter — every result the engine returns comes through.
 *
 * @param query  The core topic (e.g. "bitcoin", "SEC enforcement action")
 * @param limit  Max results *per angle* (default 8 → up to 32 total)
 */
export async function searchDuckDuckGo(
  query: string,
  limit = 8,
): Promise<SentimentSnippet[]> {
  const angles = [
    `${query} news`,                      // latest news
    `${query} site:reddit.com`,           // Reddit discussion
    `${query} site:twitter.com OR site:x.com`, // social signal
    query,                                // raw — wikis, whitepapers, etc.
  ];

  const batches = await Promise.allSettled(
    angles.map((q) => ddgSearch(q, limit)),
  );

  // Deduplicate by URL
  const seen = new Set<string>();
  const snippets: SentimentSnippet[] = [];
  for (const b of batches) {
    if (b.status !== "fulfilled") continue;
    for (const s of b.value) {
      const key = s.url || s.title;
      if (!seen.has(key)) {
        seen.add(key);
        snippets.push(s);
      }
    }
  }
  return snippets;
}

// ── High-impact scorer (utility for callers — never a gate) ──────────────────

// Comprehensive keyword list covering macro, regulatory, geopolitical, crypto
const HIGH_IMPACT_KEYWORDS = [
  // Monetary policy / macro
  "fed", "fomc", "interest rate", "inflation", "cpi", "ppi", "nonfarm",
  "gdp", "recession", "stagflation", "tapering", "rate hike", "rate cut",
  "yield curve", "jackson hole", "powell", "lagarde", "boj", "pboc",
  "quantitative easing", "treasury", "debt ceiling",
  // Regulatory / legal
  "sec ", "cftc", "etf approval", "etf rejection", "etf denied", "ban",
  "regulation", "subpoena", "arrest", "indictment", "lawsuit", "settlement",
  "fine", "delisted", "halted", "emergency", "sanctions", "fincen",
  "money laundering", "aml", "kyc", "cbdc",
  // Crypto-specific events
  "hack", "exploit", "liquidation", "flash crash", "flash loan",
  "bridge exploit", "oracle manipulation", "rug pull", "exit scam",
  "depegged", "depeg", "stablecoin", "tether", "usdt", "usdc", "dai",
  "whale", "on-chain", "halving", "fork", "merge", "upgrade",
  "airdrop", "token launch", "ipo", "listing", "delisting",
  // Exchanges / major players
  "binance", "coinbase", "ftx", "celsius", "kraken", "okx", "bybit",
  "blackrock", "vanguard", "grayscale", "microstrategy", "galaxy",
  "gemini-exchange", "bitfinex", "huobi", "kucoin",
  // Geopolitical / OSINT
  "war", "attack", "missile", "nuclear", "airstrike", "explosion",
  "sanctions", "iran", "ukraine", "russia", "china", "taiwan",
  "north korea", "middle east", "coup", "assassination", "protest",
  "election", "referendum", "earthquake", "hurricane", "pandemic",
  "oil embargo", "energy crisis", "power outage",
  // Traditional markets
  "crash", "circuit breaker", "bankruptcy", "insolvency", "bailout",
  "rescue", "margin call", "short squeeze", "gamma squeeze",
  "nasdaq", "s&p", "dow jones", "vix", "oil", "gold", "silver",
  "dollar", "yen", "yuan", "ruble", "euro", "elon", "trump", "breaking",
];

export function scoreHighImpact(snippets: SentimentSnippet[]): {
  isHighImpact: boolean;
  matchedKeywords: string[];
} {
  const text = snippets
    .map((s) => `${s.title} ${s.snippet}`)
    .join(" ")
    .toLowerCase();
  const matched = HIGH_IMPACT_KEYWORDS.filter((kw) => text.includes(kw));
  return { isHighImpact: matched.length > 0, matchedKeywords: matched };
}
