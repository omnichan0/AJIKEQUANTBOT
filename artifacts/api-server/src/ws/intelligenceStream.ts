/**
 * AJIKE Intelligence Stream — real-time aggregator for every open-source signal feed.
 *
 * Architecture:
 *   • One singleton EventEmitter (`intelBus`) that every source writes to.
 *   • `liveStream.ts` listens and immediately pushes events to SSE clients —
 *     same latency path as Bybit price ticks.
 *   • Each source runs its own timer; individual failures are silently swallowed
 *     so one broken feed never blocks the others.
 *
 * Poll intervals per source (tuned to what each service can handle):
 *   HN         — 2 s via maxitem polling  (tracks new stories the instant they land)
 *   GDELT      — 15 s                     (their index refreshes every 15 min, but we check often)
 *   Twitter    — 25 s                     (fast enough to beat mainstream media alerts)
 *   RSS feeds  — 30 s
 *   Reddit     — 45 s
 *   Telegram   — 40 s
 *   Truth      — 50 s
 */

import { EventEmitter } from "events";
import { logger } from "../lib/logger";
import { getHackerNewsItem }          from "../bot/sentiment/hackerNews";
import { getGdeltMulti }              from "../bot/sentiment/gdelt";
import { getTwitterPosts }            from "../bot/sentiment/twitter";
import { getMultiSourceRss }          from "../bot/sentiment/rssMulti";
import { getRedditPosts }             from "../bot/sentiment/reddit";
import { getTelegramChannelPosts }    from "../bot/sentiment/telegramPublic";
import { getTruthSocialPosts }        from "../bot/sentiment/truthSocial";
import { searchDuckDuckGo }           from "../bot/sentiment/duckduckgo";
import { searchSearXNG }              from "../bot/sentiment/searxng";

// ── Event contract ────────────────────────────────────────────────────────────

export interface IntelEvent {
  source: "hn" | "gdelt" | "twitter" | "rss" | "reddit" | "telegram" | "truth" | "ddg" | "searx";
  title: string;
  snippet: string;
  url: string;
  ts: number;
}

// Singleton bus — liveStream.ts subscribes to 'intel' events
export const intelBus = new EventEmitter();
intelBus.setMaxListeners(50);

// ── Deduplication ─────────────────────────────────────────────────────────────

const MAX_SEEN = 600;
const seen = new Set<string>();

function dedupeKey(title: string, url: string) {
  return url || title.slice(0, 80);
}

function isNew(title: string, url: string): boolean {
  const key = dedupeKey(title, url);
  if (seen.has(key)) return false;
  seen.add(key);
  if (seen.size > MAX_SEEN) {
    // Drop oldest quarter when full — simple rolling window
    const arr = [...seen];
    seen.clear();
    arr.slice(arr.length / 4).forEach((k) => seen.add(k));
  }
  return true;
}

function emit(source: IntelEvent["source"], title: string, snippet: string, url: string) {
  if (!isNew(title, url)) return;
  const ev: IntelEvent = { source, title, snippet, url, ts: Date.now() };
  intelBus.emit("intel", ev);
}

// ── Hacker News — maxitem polling at 2 s ─────────────────────────────────────
// HN's Firebase API exposes the latest item ID. We poll every 2 s and immediately
// fetch any items that appeared since last poll. This gives sub-5 s latency on new
// front-page stories — same order of magnitude as the Bybit price feed.

let hnLastMax = 0;
let hnRunning = false;

async function pollHN() {
  if (hnRunning) return;
  hnRunning = true;
  try {
    const res = await fetch("https://hacker-news.firebaseio.com/v0/maxitem.json", {
      signal: AbortSignal.timeout(1_500), // 1.5s fetch timeout — no stalling
    });
    if (!res.ok) return;
    const max = (await res.json()) as number;
    if (hnLastMax === 0) { hnLastMax = max; return; } // bootstrap: mark current tip, don't flood
    if (max <= hnLastMax) return;

    // Fetch up to 8 new items in parallel (don't go too far back on restart)
    const newIds = Array.from({ length: Math.min(max - hnLastMax, 8) }, (_, i) => hnLastMax + 1 + i);
    hnLastMax = max;

    await Promise.allSettled(
      newIds.map(async (id) => {
        const item = await getHackerNewsItem(id);
        if (!item || !item.title) return;
        const title = `[HN] ${item.title}`;
        emit("hn", title, item.snippet ?? `Score: ${item.score ?? 0}`, item.url ?? `https://news.ycombinator.com/item?id=${id}`);
      }),
    );
  } catch { /* best-effort */ } finally {
    hnRunning = false;
  }
}

// ── Generic batch poller ──────────────────────────────────────────────────────

async function pollGdelt() {
  try {
    const items = await getGdeltMulti(["BTC", "ETH", "crypto", "fed", "oil", "war"], 10);
    for (const s of items) emit("gdelt", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollTwitter() {
  try {
    const items = await getTwitterPosts(undefined, 2);
    for (const s of items) emit("twitter", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollRss() {
  try {
    const items = await getMultiSourceRss(8);
    for (const s of items) emit("rss", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollReddit() {
  try {
    const items = await getRedditPosts(["CryptoCurrency", "wallstreetbets", "worldnews", "Economics"], 5);
    for (const s of items) emit("reddit", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollTelegram() {
  try {
    const items = await getTelegramChannelPosts(undefined, 2);
    for (const s of items) emit("telegram", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollTruth() {
  try {
    const items = await getTruthSocialPosts("bitcoin");
    for (const s of items) emit("truth", s.title, s.snippet, s.url);
  } catch { /* ignore */ }
}

async function pollDdgAndSearx() {
  const queries = ["bitcoin breaking news", "crypto regulation", "federal reserve"];
  try {
    const [ddg, searx] = await Promise.allSettled([
      Promise.all(queries.map((q) => searchDuckDuckGo(q, 5))).then((r) => r.flat()),
      searchSearXNG("crypto market breaking", 8),
    ]);
    if (ddg.status === "fulfilled")   ddg.value.forEach((s)   => emit("ddg",   s.title, s.snippet, s.url));
    if (searx.status === "fulfilled") searx.value.forEach((s) => emit("searx", s.title, s.snippet, s.url));
  } catch { /* ignore */ }
}

// ── Lifecycle ─────────────────────────────────────────────────────────────────

let started = false;
const timers: NodeJS.Timeout[] = [];

export function startIntelligenceStream() {
  if (started) return;
  started = true;

  // HN at 2 s — matches market data frequency
  timers.push(setInterval(() => void pollHN(),           500));

  // Market-correlated news sources — fast
  timers.push(setInterval(() => void pollGdelt(),        2_000));
  timers.push(setInterval(() => void pollRss(),          3_000));
  timers.push(setInterval(() => void pollTwitter(),      2_000));

  // Community / social sources — moderate
  timers.push(setInterval(() => void pollReddit(),       5_000));
  timers.push(setInterval(() => void pollTelegram(),     3_000));
  timers.push(setInterval(() => void pollTruth(),        5_000));

  // Meta-search — once per minute
  timers.push(setInterval(() => void pollDdgAndSearx(),  8_000));

  // Warm up immediately (don't wait for first interval)
  void pollHN();
  void pollGdelt();
  void pollRss();
  void pollTwitter();

  logger.info("[IntelStream] Live intelligence stream started — 8 sources active");
}

export function stopIntelligenceStream() {
  timers.forEach(clearInterval);
  timers.length = 0;
  started = false;
  logger.info("[IntelStream] Stopped");
}
