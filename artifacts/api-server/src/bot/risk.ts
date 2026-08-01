import type { TargetBox, User } from "@workspace/db";
import { decryptSecret } from "./crypto";
import { getExchangeClient, type ExchangeCreds } from "./exchanges";
import { searchDuckDuckGo, scoreHighImpact, type SentimentSnippet } from "./sentiment/duckduckgo";
import { searchSearXNG } from "./sentiment/searxng";
import { getGdeltMulti } from "./sentiment/gdelt";
import { getRedditPosts } from "./sentiment/reddit";
import { getMultiSourceRss } from "./sentiment/rssMulti";
import { getTelegramChannelPosts, WATCH_CHANNELS } from "./sentiment/telegramPublic";
import { getHackerNewsTop, searchHackerNews } from "./sentiment/hackerNews";
import { getTwitterPosts } from "./sentiment/twitter";
import { getTruthSocialPosts } from "./sentiment/truthSocial";
import { computeTechnicalDigest, type TechnicalDigest } from "./signals/technical";
import {
  updateTargetBoxStatus,
  resetTargetBoxDay,
  updateLeverageCap,
  logRiskEvent,
  lockUser,
  getBotSettings,
} from "./repo";
import { logger } from "../lib/logger";

function credsFor(user: User): ExchangeCreds | null {
  if (!user.bybitApiKeyEnc || !user.bybitApiSecretEnc) return null;
  return {
    exchange: user.exchangeName ?? "bybit",
    apiKey: decryptSecret(user.bybitApiKeyEnc),
    apiSecret: decryptSecret(user.bybitApiSecretEnc),
    testnet: user.bybitTestnet,
  };
}

/** 24h high/low/mean range on 1h candles — exchange-agnostic replacement for the old Bybit-only helper. */
async function getKlineVolatility(
  exchangeClient: ReturnType<typeof getExchangeClient>,
  symbol: string,
): Promise<number> {
  const candles = await exchangeClient.getPublicKlineSeries(symbol, "60", 24);
  if (candles.length === 0) return 0;
  const closes = candles.map((k) => k.close);
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
  return mean > 0 ? (high - low) / mean : 0;
}

export async function evaluateTargetBox(
  box: TargetBox,
  user: User,
  notify: (text: string) => Promise<void>,
) {
  // Demo users never touch their real exchange account — even if credentials are linked —
  // so the real-money drawdown breaker has nothing real to protect here.
  if (user.demoMode) return;

  const creds = credsFor(user);
  if (!creds) return;
  const exchangeClient = getExchangeClient(creds.exchange);

  try {
    const settings = await getBotSettings();
    const maxDailyDrawdownPct = Number(settings.maxDailyDrawdownPct);
    const baseMaxLeverage = settings.baseMaxLeverage;
    const balance = await exchangeClient.getUsdtBalance(creds);

    const dayStart = box.dayStartedAt ? new Date(box.dayStartedAt) : null;
    const isNewDay = !dayStart || Date.now() - dayStart.getTime() > 24 * 60 * 60 * 1000;
    if (isNewDay || !box.dayStartBalance) {
      await resetTargetBoxDay(box.id, String(balance));
    } else {
      const dayStartBalance = Number(box.dayStartBalance);
      const drawdownPct = dayStartBalance > 0 ? (dayStartBalance - balance) / dayStartBalance : 0;

      if (drawdownPct >= maxDailyDrawdownPct) {
        await exchangeClient.closeAllPositions(creds, box.symbol);
        await updateTargetBoxStatus(box.id, "breaker_locked");
        await lockUser(user.id, 24);
        await logRiskEvent(box.id, "drawdown_breaker", { drawdownPct, dayStartBalance, balance });
        await notify(
          `BREAKER SWITCH TRIPPED on your "${box.purpose}" box. You dropped ${(drawdownPct * 100).toFixed(1)}% today ` +
            `— past the ${(maxDailyDrawdownPct * 100).toFixed(0)}% line I drew for you. All positions closed, orders cancelled. ` +
            `You're locked out for 24 hours. Go touch grass, come back with a clear head.`,
        );
        return;
      }
    }

    const targetGoal = Number(box.targetGoal);
    const capital = Number(box.capital);
    const currentProfit = balance - capital;
    const progressPct = targetGoal - capital > 0 ? currentProfit / (targetGoal - capital) : 0;

    if (progressPct >= 0.85 && box.status === "active") {
      const volatility = await getKlineVolatility(exchangeClient, box.symbol);
      if (volatility > 0.04) {
        await exchangeClient.closeAllPositions(creds, box.symbol);
        await updateTargetBoxStatus(box.id, "trailing_locked");
        await logRiskEvent(box.id, "trailing_profit_lock", { currentProfit, progressPct, volatility });
        await notify(
          `We didn't hit the exact $${targetGoal.toFixed(2)} target on "${box.purpose}", but I saved your ` +
            `$${currentProfit.toFixed(2)} profit from a market nosedive. Thank me later. Box closed early.`,
        );
        return;
      }
    }

    const daysLeft = (new Date(box.deadline).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    if (daysLeft <= 0 && box.status === "active") {
      await exchangeClient.closeAllPositions(creds, box.symbol);
      await updateTargetBoxStatus(box.id, "completed");
      await logRiskEvent(box.id, "deadline_reached", { currentProfit });
      await notify(
        `Deadline's up on "${box.purpose}". Final result: $${currentProfit.toFixed(2)} of your $${(targetGoal - capital).toFixed(2)} goal. ` +
          `Positions closed, box archived. New campaign whenever you're ready.`,
      );
      return;
    }

    let newCap = baseMaxLeverage;
    const volatility = await getKlineVolatility(exchangeClient, box.symbol);
    if (volatility > 0.05) newCap = 2;
    else if (volatility > 0.03) newCap = 3;
    else if (daysLeft < 2) newCap = baseMaxLeverage; // user's configured leverage, no floor override
    if (newCap !== box.leverageCap) {
      await exchangeClient.setLeverage(creds, box.symbol, newCap);
      await updateLeverageCap(box.id, newCap);
      await logRiskEvent(box.id, "leverage_adjust", { from: box.leverageCap, to: newCap, volatility });
      const direction = newCap < box.leverageCap ? "down" : "up";
      const why =
        volatility > 0.05
          ? `${box.symbol}'s been swinging hard (${(volatility * 100).toFixed(1)}% range today) — pulling`
          : volatility > 0.03
            ? `${box.symbol}'s a bit choppy today — trimming`
            : `deadline's close on "${box.purpose}" so I'm easing`;
      await notify(
        `Dialed leverage ${direction} on "${box.purpose}" to ${newCap}x — ${why} risk to match. Balance: ${balance.toFixed(2)}.`,
      );
    }
  } catch (err) {
    logger.error({ err, boxId: box.id }, "Risk evaluation failed for target box");
  }
}

export interface SpyProtocolResult {
  isHighImpact: boolean;
  matchedKeywords: string[];
  headline?: string;
  snippets: SentimentSnippet[];
  technical: TechnicalDigest | null;
}

export async function runSpyProtocolCheck(symbol = "BTCUSDT"): Promise<SpyProtocolResult> {
  // ── Wall Street boost — if imminent macro event, isHighImpact = true regardless ──
  let wallStreetBoost: { isHighImpact: boolean; matchedKeywords: string[] } | null = null;
  try {
    const { getUpcomingEvents } = await import("./platforms/wallStreetSpy");
    const imminent = getUpcomingEvents(0.5); // within 30 min
    const highImpactEvents = imminent.filter((e) => e.impact === "extreme" || e.impact === "high");
    if (highImpactEvents.length > 0) {
      logger.info({ events: highImpactEvents.map(e => e.type) }, "[SpyProtocol] Wall Street imminent event — forcing HIGH IMPACT");
      // We still run full spy below but mark as high impact regardless of sentiment
      wallStreetBoost = {
        isHighImpact: true,
        matchedKeywords: highImpactEvents.map((e) => e.type),
      };
    }
  } catch { /* best-effort */ }
  const coin = symbol.replace(/USDT$|USDC$|PERP$/i, "") || "BTC";

  // All sources run in parallel — individual failures are isolated and silent.
  // Combined this gives AJIKE eyes across: global newswires, crypto media,
  // Reddit crowd intelligence, public Telegram OSINT channels, meta-search
  // across 70+ engines, GDELT's 10,000+ global sources, and HN tech signal.
  const [ddg, searx, gdelt, reddit, rss, telegram, hnTop, hnCoin, twitter, truth, candles] =
    await Promise.all([
      searchDuckDuckGo(`${coin} crypto price news today`, 6),
      searchSearXNG(`${coin} cryptocurrency market news`, 6),
      getGdeltMulti(
        [`${coin} cryptocurrency`, "bitcoin crypto market", "geopolitical financial crisis"],
        8,
      ),
      getRedditPosts(
        ["wallstreetbets", "CryptoCurrency", "worldnews", "geopolitics", "Bitcoin", "CryptoMarkets"],
        3,
      ),
      getMultiSourceRss(3),
      getTelegramChannelPosts(WATCH_CHANNELS, 3),
      getHackerNewsTop(5),
      searchHackerNews(coin, 3),
      getTwitterPosts(undefined, 2),
      getTruthSocialPosts(coin),
      getExchangeClient("bybit").getPublicKlineSeries(symbol, "60", 100),
    ]);

  const combined: SentimentSnippet[] = [
    ...ddg, ...searx, ...gdelt, ...reddit, ...rss, ...telegram, ...hnTop, ...hnCoin,
    ...twitter, ...truth,
  ];

  const score = scoreHighImpact(combined);
  const technical = computeTechnicalDigest(candles);
  const isHighImpact = score.isHighImpact || (wallStreetBoost?.isHighImpact ?? false);
  const matchedKeywords = wallStreetBoost
    ? [...score.matchedKeywords, ...wallStreetBoost.matchedKeywords]
    : score.matchedKeywords;
  return {
    ...score,
    isHighImpact,
    matchedKeywords,
    headline: combined[0]?.title,
    snippets: combined,
    technical,
  };
}
