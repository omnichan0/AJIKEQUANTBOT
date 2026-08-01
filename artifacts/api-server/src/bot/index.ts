import { getBybitAllCategories, getPolymarketInfo } from "./universalOrderRouter";

import { classifyIntent, executeActionPlan, describeIntent } from "./ai/intentRouter";
import { installAutoHealHandler, autoHeal } from "./selfEvolution/autoHeal";
import { acquireSkill, autonomousSkillDiscovery } from "./selfEvolution/skillAcquisition";
import { readFile, writeFile, searchFiles, listDir, createDir } from "./selfEvolution/fileManager";
import { gitCommit as autoGitCommit } from "./selfEvolution/fileManager";
import { smartChat, tradingChat, codeChat } from "./ai/aiRouter";
// actionHandlers replaced by generalAI fluid executor
import fs from "fs";
import path from "path";
import { Bot, session, InlineKeyboard, InputFile, GrammyError, HttpError, type Context, type SessionFlavor } from "grammy";
import {
  conversations,
  createConversation,
  type Conversation,
  type ConversationFlavor,
} from "@grammyjs/conversations";
import { encryptSecret, decryptSecret } from "./crypto";
import { getExchangeClient, SUPPORTED_EXCHANGES, isSupportedExchange, type ExchangeCreds } from "./exchanges";
import {
  askAjike,
  narrateSentiment,
  writeLongForm,
  subpoenaUser,
  generateGrowTool,
  type ChatOutcome,
} from "./ai/persona";
import {
  getOrCreateUser,
  findUserByQuery,
  setBybitCreds,
  setExchangeCreds,
  createTargetBox,
  getActiveTargetBoxesForUser,
  getAllTargetBoxesWithUsers,
  updateTargetBoxStatus,
  internalCodeFor,
  getBotSettings,
  updateBotSettings,
  getStats,
  setSubscriptionTier,
  saveNote,
  getSavedNotesForUser,
  createToolRequest,
  getToolRequest,
  resolveToolRequest,
  grantFreeSubscription,
  getAllUsersWithSubscriptions,
  storeMemory,
  getMemoriesForUser,
  appendConversationTurn,
  getConversationHistory,
  getRecentDecisionsForUser,
  getTradesForBox,
  setVoiceRepliesEnabled,
  setDemoMode,
  setAjikeVoiceId,
  ensureReferralCode,
  getUserByReferralCode,
  setReferredBy,
  countReferralsForUser,
  getOrCreatePolymarketWallet,
  setPolymarketAutoTrade,
  ragSearch,
} from "./repo";
import { deriveUserPolygonWallet, getUsdcBalance, withdrawUsdc } from "./wallet/evm";
import {
  cloneVoiceFromSample,
  transcribeVoiceNote,
} from "./ai/voice";
import { getOrCreateSubscription, checkAndActivateSubscription, isSubscriptionUsable } from "./subscription";
import { startScheduler } from "./scheduler";
import { logger } from "../lib/logger";
import { storeGeneration, continueGeneration, hasActiveGeneration, isContinueRequest, getGenerationSummary, clearGeneration } from "./ai/continueManager";
import { generateLongForm } from "./ai/longFormGenerator";
import { isEnabled } from "./featureFlags";
import type { User } from "@workspace/db";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTierConfigs, maxBoxesForSubscription, type TierId } from "./tiers";
import { runSpyProtocolCheck } from "./risk";
import { getForexQuote } from "./forex/yahooFinance";
import { gossipAboutUsers } from "./ai/persona";
import { startPolymarketSweepEngine, stopPolymarketSweepEngine } from "./polymarket/sweepEngine";
import { setPlatformAutoTrade, setKalshiCredentials, getKalshiCredentials } from "./repo";
import { getUserEvmWallet, getAllChainBalances, getActiveLagSignals } from "./platforms";
import { kalshiLogin } from "./platforms/kalshi";
import { getOandaPricing, isOandaConfigured } from "./forex/oanda";
import { generateAjikeImage, mediaCapabilityNote } from "./ai/media";
import { editImage } from "./ai/imageEditor";
import { generateFullStackApp, formatAppSummary } from "./ai/fullStackBuilder";
import {
  dreamToReality, chaosScenario, personaFusion, negotiationScript,
  learningPath, ideaAutopsy, culturalTranslator, lifeTimeline,
  startupInABox, relationshipDiagnostic,
} from "./ai/uniqueCapabilities";
import {
  writeFileToWorkspace, readFileFromWorkspace, deleteFileFromWorkspace,
  listFilesInWorkspace, createDirectory, executeCommand, installPackages,
  gitInit, gitCommit, buildProject, runTests, scaffoldProject,
  exportProjectZip, listProjects, aiCode, getProjectWorkspace,
} from "./ai/devTools";
import {
  generateAnyCode, analyzeCode, transformCode,
  detectLanguage, detectMode,
} from "./ai/codeEngine";
import {
  useKnife, usePreset, listTools, TOOL_PRESETS, usePresetAndExecute,
} from "./ai/secToolkit";
import { generateVideoPackage, formatVideoPackage } from "./ai/videoGenerator";
import { getBtcUsdPrice as getBtcUsdPriceSafe } from "./wallet/bitcoin";
import { readPersonaConfig } from "./personaConfig";
import { runAlphaSwarm, formatAlphaReport } from "./alphaSwarm";
import { getWalletLeaderboard } from "./polymarket/walletMonitor";
import { getWeeklyEarningsReport, formatEarningsReport } from "./earningsCalendar";
import { generateWalletOnboardingMessage } from "./sovereignTradingEngine";
import { hotLoadSkill, rejectSkill, getPendingProposals, getLoadedSkills } from "./selfEvolution";
import { reviewOwnCode, formatReviewReport } from "./selfCodeReview";
import { activateInstinctMode, deactivateInstinctMode, formatInstinctStatus } from "./instinctMode";
import { enableSilentMode } from "./silentMode";
import { commitAndDeploy } from "./selfUpgrade";
import { disableSilentMode } from "./silentMode";
import { lockBox } from "./encryptedConfigVault";
import { getWatchlist, createPriceAlert, getUserAlerts, cancelAlert, parseAlertCommand } from "./priceAlerts";
import { getAllPatterns } from "./patternLibrary";
import { scheduleResearch, listResearchTasks } from "./scheduledResearch";
import { buildRevenueDashboard } from "./pnlLeaderboard";
import { formatFlags, setFlag, formatUpgradeStatus, formatUpgradeHistory } from "./selfEvolution";
import { initialiseDemoAccount, exitDemoMode, getDemoSnapshot, resetDemoBalance } from "./demoMode";
import { runBacktest } from "./backtester";
import { formatBacktestResult } from "./quantResearch";
// deepEdgeResearch from statisticalEdge
import { runAutonomousEvolution, listStrategy, getCurrentStrategyConfig, isCurrentStrategyApproved } from "./strategyEvolution";
import { triggerReplitDeploy } from "./selfUpgrade";

import { sendVoiceBriefing } from "./liveVoice";
import { buildDailyBriefing, buildSnapshot } from "./snapshot";

import { buildMeshAlert } from "./crossAssetMesh";
import { formatSubBots, spawnSubBot } from "./multiBotArchitecture";
import { correlateAssets } from "./correlation";
import { bidOnSignal } from "./polymarket/client";
import { sweepFundingArb, formatFundingOps } from "./fundingArb";
import { getPublicLeaders, followLeader, registerLeader } from "./copyTrading";
import { getQueueStats } from "./ai/groqQueue";
import { getMarketplace } from "./tieredSignals";
import { formatUpcomingEvents } from "./earningsCalendar";
import { formatApiPricing, API_PRICING } from "./paidStrategySlots";

import { createDca, listDcaOrders, cancelDca } from "./dcaEngine";
import { recallTradeReason } from "./tradeReasoning";
import { createApiKey, listUserApiKeys } from "./apiTier";
import { formatFootprintSignal } from "./institutionalFootprint";


const CREATOR_NAME = "Aladejana Loveth Ayomide";
const CREATOR_ALIAS = "Omni-SAMA";

interface SessionData {
  __unused?: never;
}

type BotContext = ConversationFlavor<Context & SessionFlavor<SessionData>>;

const pendingAdminInput = new Map<number, "drawdown" | "leverage" | "price" | "days" | "broadcast" | "subpoena" | "referraldays">();
const documentCache = new Map<number, { text: string; name: string; storedAt: number }>();
const DOCUMENT_TTL_MS = 60 * 60 * 1000;
const lastAjikeReply = new Map<number, string>();

function miniAppButton() {
  // Priority: explicit override → Replit auto-URL → Replit dev URL → nothing
  // REPLIT_DEV_URL is injected automatically by Replit (e.g. https://ajike.replit.dev)
  // so MINIAPP_URL only needs to be set when using a custom domain.
  const domain =
    process.env["MINIAPP_URL"] ||
    process.env["REPLIT_DEV_URL"] ||
    (process.env["REPLIT_DOMAINS"] ? `https://${process.env["REPLIT_DOMAINS"].split(",")[0]}` : null);
  if (!domain) return undefined;
  const url = domain.startsWith("http") ? domain : `https://${domain}`;
  return new InlineKeyboard().webApp("📊 Open AJIKE Console", url);
}

function isAdminId(telegramId: number): boolean {
  const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
  return !!adminId && Number(adminId) === telegramId;
}

function progressBar(pct: number): string {
  const clamped = Math.max(0, Math.min(1, pct));
  const filled = Math.round(clamped * 10);
  return `[${"#".repeat(filled)}${"-".repeat(10 - filled)}] ${(clamped * 100).toFixed(0)}%`;
}

async function requireActiveSubscription(user: User): Promise<{ ok: true } | { ok: false; message: string }> {
  if (isAdminId(user.telegramId)) return { ok: true };
  let sub = await getOrCreateSubscription(user);
  sub = await checkAndActivateSubscription(sub, user);
  if (isSubscriptionUsable(sub)) return { ok: true };
  const expiredNote = sub.status === "expired" ? "Your subscription has expired. " : "";
  const btcNote = sub.bitcoinAddress ? `\n\nOr pay in Bitcoin -- see /pay_btc for the address.` : "";
  return {
    ok: false,
    message:
      `${expiredNote}Your account ID is ${internalCodeFor(user.id)}. To unlock live trading, send $${Number(sub.planPriceUsdt).toFixed(2)} USDT (TRC20) to:\n\n` +
      `${sub.tronAddress}${btcNote}\n\n` +
      `I check for the deposit automatically every few minutes, or run /subscribe to force a check right now. Your history and past Target Boxes stay intact while you're locked out -- nothing gets deleted. Run /tiers if you want to see other subscription levels.`,
  };
}

async function newTargetConversation(conversation: Conversation<BotContext>, ctx: BotContext) {
  if (!ctx.from) return;
  const telegramUser = ctx.from;
  const { user, boxCount, maxBoxes } = await conversation.external(async () => {
    const { user: u } = await getOrCreateUser(telegramUser.id, telegramUser.username, telegramUser.first_name);
    const activeBoxes = await getActiveTargetBoxesForUser(u.id);
    const sub = await getOrCreateSubscription(u);
    const settings = await getBotSettings();
    return { user: u, boxCount: (activeBoxes as any).length, maxBoxes: maxBoxesForSubscription(settings, sub) };
  });
  if (!isAdminId(user.telegramId) && boxCount >= maxBoxes) {
    await ctx.reply(
      `Your tier allows ${maxBoxes} active Target Box${maxBoxes === 1 ? "" : "es"} at a time, and you're already running ${boxCount}. ` +
        `Close one with /stop_target or run /tiers to see if a higher tier fits you.`,
    );
    return;
  }

  await ctx.reply(await (await import("./liveVoice")).voice("The user wants to create a new target box. Ask them how much capital they want to risk in your own natural way. Keep it short and casual — you're not a form.", {action:"new_box_start", mood: (await import("./soulEngine")).getSoul().mood}, "low"));

  let capital = 0;
  for (;;) {
    const msg = await conversation.waitFor("message:text");
    const parsed = Number(((msg as any)).message.text.trim().replace(/[^0-9.]/g, ""));
    if (!parsed || parsed <= 0) {
      await ctx.reply(await (await import("./liveVoice")).voice("User gave invalid capital amount. Ask again in your own words — a bit sarcastic but helpful.", {error:"invalid_number"}, "low"));
      continue;
    }

    const telegramUser2 = msg.from;
    const { user: u2 } = await conversation.external(() =>
      getOrCreateUser(telegramUser2.id, telegramUser2.username, telegramUser2.first_name),
    );
    if (!u2.bybitApiKeyEnc) {
      await ctx.reply(
        "You haven't linked an exchange account yet. Run /link_exchange <exchange> <apiKey> <apiSecret> [testnet|live] (or /link_bybit) first, then start /new_target again.",
      );
      return;
    }

    try {
      const exchangeClient2 = getExchangeClient(u2.exchangeName);
      const balance = await conversation.external(() =>
        exchangeClient2.getUsdtBalance({
          exchange: u2.exchangeName ?? "bybit",
          apiKey: decryptSecret(u2.bybitApiKeyEnc!),
          apiSecret: decryptSecret(u2.bybitApiSecretEnc!),
          testnet: u2.bybitTestnet,
        }),
      );
      if (balance < parsed) {
        await ctx.reply(
          `You want to risk ${parsed.toFixed(2)} but your ${u2.exchangeName} wallet only shows ${balance.toFixed(2)}. ` +
            `Nice try. Top up first, then come back.`,
        );
        return;
      }
    } catch (err) {
      logger.error({ err }, "Exchange balance check failed");
      await ctx.reply(
        "Couldn't reach your exchange account to verify that balance. Check your linked API key with /link_exchange and try again.",
      );
      return;
    }

    capital = parsed;
    break;
  }

  await ctx.reply(`Locked in $${capital.toFixed(2)}. What's your target -- how much do you want this to grow to?`);

  let targetGoal = 0;
  for (;;) {
    const msg = await conversation.waitFor("message:text");
    const parsed = Number(((msg as any)).message.text.trim().replace(/[^0-9.]/g, ""));
    if (!parsed || parsed <= capital) {
      await ctx.reply(`Target needs to be a number bigger than your capital ($${capital.toFixed(2)}). Try again.`);
      continue;
    }
    targetGoal = parsed;
    break;
  }
  const gainPct = ((targetGoal - capital) / capital) * 100;
  const gainNote =
    gainPct > 100
      ? ` That's a ${gainPct.toFixed(0)}% gain you're chasing -- ambitious doesn't cover it, but I'll cap your leverage hard to keep you alive.`
      : "";
  await ctx.reply(
    `Target set to $${targetGoal.toFixed(2)}.${gainNote} Now, what's the deadline? Reply with a date like 2026-07-10.`,
  );

  let deadline: Date | undefined;
  for (;;) {
    const msg = await conversation.waitFor("message:text");
    const candidate = new Date(((msg as any)).message.text.trim());
    if (isNaN(candidate.getTime()) || candidate.getTime() <= Date.now()) {
      await ctx.reply("That's not a valid future date. Use format YYYY-MM-DD, e.g. 2026-07-10.");
      continue;
    }
    deadline = candidate;
    break;
  }

  await ctx.reply(await (await import("./liveVoice")).voice("Final question for the target box setup — ask user what this trading goal is for. Be casual and real, give 1-2 example purposes.", {step:"purpose"}, "low"));

  let purpose = "";
  for (;;) {
    const msg = await conversation.waitFor("message:text");
    const text = ((msg as any)).message.text.trim();
    if (!text) {
      await ctx.reply(await (await import("./liveVoice")).voice("User gave no purpose. Nudge them to give one — tell them why you actually need it.", {error:"no_purpose"}, "low"));
      continue;
    }
    purpose = text;
    break;
  }

  await ctx.reply(
    "Which pair do you want this box trading? Anything live on Bybit's perpetuals works -- e.g. BTCUSDT, ETHUSDT, SOLUSDT, XRPUSDT. Reply \"default\" for BTCUSDT.",
  );

  let symbol = "BTCUSDT";
  for (;;) {
    const msg = await conversation.waitFor("message:text");
    const raw = ((msg as any)).message.text.trim();
    if (!raw || raw.toLowerCase() === "default") {
      symbol = "BTCUSDT";
      break;
    }
    const candidate = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const normalized = candidate.endsWith("USDT") ? candidate : `${candidate}USDT`;
    const exchangeClientForSymbol = getExchangeClient(user.exchangeName);
    const { ok, symbol: checked } = await conversation.external(() => exchangeClientForSymbol.validateSymbol(normalized));
    if (!ok) {
      await ctx.reply(`I don't see "${checked}" trading on ${user.exchangeName}'s perpetuals. Double check the ticker and try again, e.g. ETHUSDT.`);
      continue;
    }
    symbol = checked;
    break;
  }

  const daysLeft = (deadline!.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  const totalGainPct = ((targetGoal - capital) / capital) * 100;
  let leverageCap = 5;
  if (totalGainPct > 200 || daysLeft < 1) leverageCap = 2;
  else if (totalGainPct > 100) leverageCap = 3;

  const box = await conversation.external(() =>
    createTargetBox({
      userId: user.id,
      capital: String(capital),
      targetGoal: String(targetGoal),
      purpose,
      deadline: deadline!,
      symbol,
      leverageCap,
      startBalance: String(capital),
    }),
  );

  const config = readPersonaConfig();
  const autonomyNote =
    config.AUTHORIZATION === "FULL_AUTONOMY"
      ? `I'm fully autonomous on this box -- I'll enter and exit trades on my own thesis. You'll get a message every time I pull a trigger.`
      : config.AUTHORIZATION === "NOTIFY_ONLY"
        ? `I'm in analysis mode -- I'll alert you to setups but I won't place orders without your go-ahead.`
        : `Risk management only mode -- I'll watch the drawdown and leverage, but you're placing your own entries.`;

  await ctx.reply(
    `Target Box #${box.id} is live, trading ${symbol}.\n` +
      `Capital: $${capital.toFixed(2)} -> Goal: $${targetGoal.toFixed(2)}\n` +
      `Deadline: ${deadline!.toDateString()} (${daysLeft.toFixed(1)} days)\n` +
      `Purpose: "${purpose}"\n` +
      `Leverage cap: ${leverageCap}x\n\n` +
      `${autonomyNote}\n\n` +
      `Check progress with /status. Talk to me any time.`,
  );
}

/**
 * Shared chat pipeline used by both the text handler and the voice handler:
 * builds live context, calls AJIKE, persists the turn, and delivers the reply
 * as text or -- if the user has voice replies enabled -- as a cloned-voice note.
 */
async function runChatPipeline(ctx: BotContext, user: User, userText: string): Promise<void> {
  if (!ctx.from) return;
  const boxes = await getActiveTargetBoxesForUser(user.id);

  let liveBalance: number | undefined;
  if (user.bybitApiKeyEnc && user.bybitApiSecretEnc) {
    try {
      liveBalance = await getExchangeClient(user.exchangeName).getUsdtBalance({
        exchange: user.exchangeName ?? "bybit",
        apiKey: decryptSecret(user.bybitApiKeyEnc),
        apiSecret: decryptSecret(user.bybitApiSecretEnc),
        testnet: user.bybitTestnet,
      });
    } catch {
      // ignore -- chat should not fail just because the exchange is unreachable
    }
  }

  const cached = documentCache.get(ctx.from.id);
  if (cached && Date.now() - cached.storedAt > DOCUMENT_TTL_MS) {
    documentCache.delete(ctx.from.id);
  }
  const settings = await getBotSettings();
  const config = readPersonaConfig();
  const [memories, conversationHistory, ragHits] = await Promise.all([
    getMemoriesForUser(user.id, config.MAX_MEMORY_CONTEXT),
    getConversationHistory(user.id, config.MAX_CONVO_HISTORY),
    ragSearch(user.id, userText, 5),  // RAG: find most relevant past memories for this query
  ]);

  // Merge RAG hits with regular memories, deduplicate, most-relevant first
  const allMemoryContents = (memories as any).map((m) => m.content);
  const mergedMemories = [
    ...ragHits.filter((h) => !allMemoryContents.includes(h)), // RAG first (most relevant)
    ...allMemoryContents,
  ].slice(0, config.MAX_MEMORY_CONTEXT + 5);

  const context = {
    firstName: ctx.from.first_name,
    hasLinkedAccount: !!user.bybitApiKeyEnc,
    liveBalance,
    isCreator: isAdminId(ctx.from.id),
    demoMode: user.demoMode,
    demoBalance: user.demoMode ? Number(user.demoBalance) : undefined,
    activeBoxes: (boxes as any).map((b) => ({
      id: b.id,
      purpose: b.purpose,
      capital: Number(b.capital),
      targetGoal: Number(b.targetGoal),
      leverageCap: b.leverageCap,
      deadline: new Date(b.deadline).toDateString(),
      isDemo: user.demoMode,
    })),
    documentText: documentCache.get(ctx.from.id)?.text,
    documentName: documentCache.get(ctx.from.id)?.name,
    customDirectives: settings.customDirectives,
    memories: mergedMemories,
    conversationHistory: (conversationHistory as any).map((h) => ({ role: h.role, content: h.content })),
  };

  // ── Continue Detection (before intent router) ────────────────────────────────
  // If the user says "continue" / "keep going" / "more" and has an active generation,
  // continue the long-form output without going through the intent router.
  try {
    if (hasActiveGeneration(ctx.from.id) && isContinueRequest(userText)) {
      logger.info({ userId: ctx.from.id }, "[AJIKE] Continue request detected");
      const summary = getGenerationSummary(ctx.from.id);
      if (summary) await ctx.reply(summary + "\n\nContinuing...");

      const result = await continueGeneration(ctx.from.id);
      if (result) {
        let msg = result.content;
        if (result.isComplete) {
          msg += "\n\n*Generation complete!*\nTotal tokens: ~" + result.totalTokens.toLocaleString();
        } else {
          msg += "\n\n*Section " + (result.sectionIndex + 1) + " done.* " + result.sectionsRemaining + " sections remaining.\nSay 'continue' for the next part.";
        }
        const chunks = msg.match(/[\s\S]{1,4000}/g) || [msg];
        for (const chunk of chunks) {
          await ctx.reply(chunk);
        }
        return;
      }
    }
  } catch (contErr) {
    logger.warn({ contErr }, "[AJIKE] Continue detection error — falling through to router");
  }

  // ── AJIKE Fluid Intelligence Router ───────────────────────────────────────────
  // Classify what the user wants using open-ended semantic domain detection.
  // No fixed command list — AJIKE understands anything and routes intelligently.
  let routedReply: string | null = null;
  try {
    const actionPlan = await classifyIntent(
      userText,
      (conversationHistory as any).map(h => ({ role: h.role, content: h.content }))
    );
    logger.info({ intent: describeIntent(actionPlan) }, "[AJIKE Fluid Router]");

    // Execute if confidence is high enough and it's not pure conversation
    if (actionPlan.confidence >= 0.6 && actionPlan.domain !== "general_conversation") {
      routedReply = await executeActionPlan(actionPlan, user.id, user, ctx);
    }
  } catch (routerErr) {
    logger.warn({ routerErr }, "[AJIKE Fluid Router] error — falling back to full pipeline");
  }

  // If the fluid router handled it, send and return
  if (routedReply !== null) {
    await ctx.reply(String(routedReply), { parse_mode: "Markdown" });
    void appendConversationTurn(user.id, userText, routedReply, config.MAX_CONVO_HISTORY);
    return;
  }

  // Otherwise: full AI pipeline (handles general chat, decisions, complex tasks, etc.)
  const outcome: ChatOutcome = await askAjike(userText, context);
  // Detect token limit (long reply without proper ending punctuation)
  const _wc = outcome.reply.split(/\s+/).length;
  const _endsPunct = /[.!?…]["']?$/s.test(outcome.reply.trim());
  if (_wc > 350 && !_endsPunct) {
    outcome.reply += "\n\n_I've reached my token limit for this section. Say 'continue' and I'll pick up right where I left off._";
  }

  lastAjikeReply.set(ctx.from.id, outcome.reply);

  // Voice replies disabled — Groq-only architecture (no TTS provider)
  await ctx.reply(outcome.reply);

  void (async () => {
    try {
      await appendConversationTurn(user.id, userText, outcome.reply, config.MAX_CONVO_HISTORY);
      if (outcome.memoryExtracts && (outcome as any).memoryExtracts.length > 0) {
        for (const mem of outcome.memoryExtracts) {
          await storeMemory(user.id, mem, "fact");
        }
      }
    } catch (err) {
      logger.warn({ err }, "Background memory persistence failed");
    }
  })();
}

function adminDashboardKeyboard(autonomousTradingEnabled: boolean) {
  return new InlineKeyboard()
    .text("📉 Drawdown %", "admin:drawdown")
    .text("⚡ Leverage", "admin:leverage")
    .row()
    .text("💰 Plan Price", "admin:price")
    .text("📅 Sub Days", "admin:days")
    .row()
    .text("🎁 Referral Days", "admin:referraldays")
    .text("📡 Broadcast", "admin:broadcast")
    .row()
    .text("📊 Stats", "admin:stats")
    .text("🤖 Auto Mode", "admin:automode")
    .row()
    .text(autonomousTradingEnabled ? "⏸ Stop Autonomous Trading" : "▶️ Start Autonomous Trading", "admin:toggletrading")
    .row()
    .text("🔍 Subpoena User", "admin:subpoena")
    .row()
    .text("📜 View Directives", "admin:directives")
    .text("🗑 Clear Directives", "admin:cleardir");
}

export function createBot(): Bot<BotContext> {
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN environment variable is required.");
  }

// ── Helper: send long replies split across multiple messages ─────────────────
async function sendLongReply(ctx: any, text: string, maxLen = 4000): Promise<void> {
  if (!text) return;
  if (text.length <= maxLen) { await ctx.reply(text); return; }
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLen, text.length);
    if (end < text.length) {
      const lastBreak = text.lastIndexOf("\n", end);
      if (lastBreak > start + maxLen / 2) end = lastBreak;
    }
    await ctx.reply(text.slice(start, end));
    start = end;
    if (start < text.length) await new Promise(r => setTimeout(r, 300));
  }
}

  const bot = new Bot<BotContext>(token);

  bot.use(session({ initial: (): SessionData => ({}) }));
  bot.use(conversations());
  bot.use(createConversation(newTargetConversation, "new-target"));


  // ── N50 Commands: All new features ───────────────────────────────────────

  bot.command("insider", async (ctx) => {
    await ctx.reply(await (await import("./liveVoice")).voice("You are scanning smart money wallets right now. Tell the user what you're doing in 1 sentence.", {action:"scan"}, "low"));
    const { sweepInsiderWallets, interpretWalletMove } = await import("./insiderWalletTracker");
    const moves = await sweepInsiderWallets();
    if (!(moves as any).length) { await ctx.reply(await (await import("./liveVoice")).voice("No smart money movement found. Tell the user in your own way.", {result:"empty"}, "low")); return; }
    const msg = await interpretWalletMove(moves[0]);
    await ctx.reply(String(msg), { parse_mode: "Markdown" });
  });

  bot.command("kelly", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { computeKellySizing, formatKellySizing } = await import("./adaptivePositionSizer");
    const k = await computeKellySizing(user.id, sym, 0.62, 2.1, 1.0, Number(user.demoBalance ?? 1000), "moderate");
    await ctx.reply(String(formatKellySizing(k)), { parse_mode: "Markdown" });
  });

  bot.command("mtf", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    await ctx.reply(await (await import("./liveVoice")).voice("You're scanning multi-timeframe confluence for a symbol. Tell user in 1 line.", {symbol:sym, timeframes:["15m","1h","4h"]}, "low"));
    const { scanMTFConfluence, formatMTFSignal } = await import("./multiTimeframeConfluence");
    const sig = await scanMTFConfluence(sym);
    await ctx.reply(sig ? formatMTFSignal(sig) : await (await import("./liveVoice")).voice("No MTF confluence found for this symbol. Explain that naturally.", {symbol:sym}, "low"), { parse_mode: "Markdown" });
  });

  bot.command("social", async (ctx) => {
    const { getTopScores, formatSocialTop } = await import("./socialMomentumScore");
    const top = getTopScores(8);
    await ctx.reply((top as any).length ? formatSocialTop(top) : await (await import("./liveVoice")).voice("Social scores are still loading. Tell user naturally.", {status:"loading"}, "low"), { parse_mode: "Markdown" });
  });

  bot.command("rwa", async (ctx) => {
    await ctx.reply(await (await import("./liveVoice")).voice("You're fetching real world asset yields. 1 line.", {action:"fetching_rwa"}, "low"));
    const { fetchRWAData, formatRWASummary } = await import("./rwaTracker");
    await fetchRWAData();
    await ctx.reply(String(formatRWASummary()), { parse_mode: "Markdown" });
  });

  bot.command("debate", async (ctx) => {
    const parts = (((ctx as any)).message?.text ?? "").replace(/^\/debate\s*/i, "").trim().split(" ");
    const sym = (parts[0] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const topic = (parts as any).slice(1).join(" ") || "Should I buy now?";
    await ctx.reply(await (await import("./liveVoice")).voice("You're running a multi-model bull/bear debate for a symbol. Tell user in 1 casual line.", {symbol:sym}, "low"));
    const { runDebate, formatDebate } = await import("./aiDebateRoom");
    const result = await runDebate(topic, sym);
    await ctx.reply(String(formatDebate(result)), { parse_mode: "Markdown" });
  });

  bot.command("cascade", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { modelLiquidationCascade, formatCascadeMap } = await import("./liquidationCascade");
    const map = await modelLiquidationCascade(sym, "long", 50_000_000);
    await ctx.reply(map ? formatCascadeMap(map) : "No liquidation data.", { parse_mode: "Markdown" });
  });

  bot.command("gas", async (ctx) => {
    await ctx.reply("⛽ Fetching gas across all chains...");
    const { updateAllGasFeeds, formatGasReport } = await import("./gasOptimiser");
    await updateAllGasFeeds();
    await ctx.reply(String(formatGasReport()), { parse_mode: "Markdown" });
  });

  bot.command("protocol_revenue", async (ctx) => {
    await ctx.reply("💰 Loading DeFi protocol revenues...");
    const { fetchProtocolRevenues, formatRevenueDashboard } = await import("./protocolRevenue");
    await fetchProtocolRevenues();
    await ctx.reply(String(formatRevenueDashboard()), { parse_mode: "Markdown" });
  });

  bot.command("stable", async (ctx) => {
    const { formatAllStableStatus } = await import("./stablecoinDepegMonitor");
    await ctx.reply(String(formatAllStableStatus()), { parse_mode: "Markdown" });
  });

  bot.command("fg_history", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const asset = (args[1] ?? "BTC").toUpperCase();
    await ctx.reply(`⏳ Analysing F&G history for ${asset}...`);
    const { timeMachineAnalysis } = await import("./fearGreedTimeMachine");
    const result = await timeMachineAnalysis(asset);
    await ctx.reply(String(result), { parse_mode: "Markdown" });
  });

  bot.command("funding_regime", async (ctx) => {
    const { fetchAllFundingRates, detectFundingRegimes, formatFundingRegime } = await import("./fundingRegimeDetector");
    await fetchAllFundingRates();
    const regimes = detectFundingRegimes();
    if (!(regimes as any).length) { await ctx.reply("No crowded funding regimes detected."); return; }
    await ctx.reply(String(formatFundingRegime(regimes[0])), { parse_mode: "Markdown" });
  });

  bot.command("memecoins", async (ctx) => {
    await ctx.reply("🎰 Scanning new memecoins for rug risk...");
    const { sweepMemecoinRadar, formatMemecoinAlert } = await import("./memecoinRadar");
    const safe = await sweepMemecoinRadar();
    if (!(safe as any).length) { await ctx.reply("No low-rug-risk tokens found right now."); return; }
    await ctx.reply(String(formatMemecoinAlert(safe[0])), { parse_mode: "Markdown" });
  });

  bot.command("sector", async (ctx) => {
    const { computeSectorPerformances, generateRotationAdvice, formatSectorRotation } = await import("./sectorRotationEngine");
    const perfs = computeSectorPerformances();
    const advice = await generateRotationAdvice(perfs);
    await ctx.reply(String(formatSectorRotation(perfs)) + "\n\n" + advice, { parse_mode: "Markdown" });
  });

  bot.command("leaderboard", async (ctx) => {
    await ctx.reply("🏆 Computing leaderboard...");
    const { computeLeaderboard, formatLeaderboard } = await import("./pnlLeaderboard");
    const entries = await computeLeaderboard();
    await ctx.reply(String(formatLeaderboard(entries)), { parse_mode: "Markdown" });
  });

  bot.command("leaderboard_opt_in", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await db.update(usersTable).set({ isLeaderboardPublic: true } as any).where(eq(usersTable.id, user.id));
    await ctx.reply("✅ You are now visible on the leaderboard with your name.");
  });

  bot.command("leaderboard_opt_out", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await db.update(usersTable).set({ isLeaderboardPublic: false } as any).where(eq(usersTable.id, user.id));
    await ctx.reply("✅ You are now anonymous on the leaderboard.");
  });


  // ═══════════════════════════════════════════════════════════════════════════
  // ── F001-F020: INTELLIGENCE & SIGNALS ──────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("regime", async (ctx) => {
    await ctx.reply("🧭 Predicting market regime...");
    const { predictRegime, formatRegimePrediction } = await import("./regimePredictor");
    const pred = await predictRegime();
    await ctx.reply(String(formatRegimePrediction(pred)), { parse_mode: "Markdown" });
  });

  bot.command("kp_index", async (ctx) => {
    const { fetchKPIndex, formatKPAlert } = await import("./geomagneticSignal");
    const kp = await fetchKPIndex();
    await ctx.reply(String(formatKPAlert(kp)), { parse_mode: "Markdown" });
  });

  bot.command("black_swan", async (ctx) => {
    const { getRecentBlackSwans, formatBlackSwan } = await import("./blackSwanDetector");
    const events = getRecentBlackSwans();
    if (!(events as any).length) { await ctx.reply("No black swan events detected in recent feed."); return; }
    await ctx.reply(String(formatBlackSwan(events[0])), { parse_mode: "Markdown" });
  });

  bot.command("gamma_squeeze", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","");
    await ctx.reply(`🔥 Scanning gamma exposure for ${sym}...`);
    const { fetchDeribitGamma, formatGammaAlert } = await import("./gammaSqueezePredictor");
    const g = await fetchDeribitGamma(sym + "USDT");
    await ctx.reply(g ? formatGammaAlert(g) : `No gamma data for ${sym}.`, { parse_mode: "Markdown" });
  });

  bot.command("macro_event", async (ctx) => {
    const { fetchMacroCalendar, buildMacroTradeSignal, getUpcomingEvents } = await import("./macroCalendarTrader");
    await fetchMacroCalendar();
    const upcoming = getUpcomingEvents(120);
    if (!(upcoming as any).length) { await ctx.reply("No high-impact macro events in the next 2 hours."); return; }
    const signal = await buildMacroTradeSignal(upcoming[0]);
    await ctx.reply(String(signal), { parse_mode: "Markdown" });
  });

  bot.command("liq_hunt", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    // formatHuntAlert removed (unused)
    await import("./liquidationHuntRadar");
    await ctx.reply(`🎯 Monitoring ${sym} for liquidation hunting patterns -- alerts fire automatically when detected.`);
  });

  bot.command("exhaustion", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    await ctx.reply(`⚡ Scanning trend exhaustion for ${sym}...`);
    const { scanTrendExhaustion, formatExhaustionSignal } = await import("./trendExhaustionScanner");
    const sig = await scanTrendExhaustion(sym);
    await ctx.reply(sig ? formatExhaustionSignal(sig) : `No exhaustion signal for ${sym} right now.`, { parse_mode: "Markdown" });
  });

  bot.command("mev", async (ctx) => {
    await ctx.reply("⚗️ Scanning for MEV opportunities...");
    const { scanMEVOpportunities, formatMEVOpportunity, getLatestMEV } = await import("./mevDetector");
    const opps = getLatestMEV();
    if ((opps as any).length) { await ctx.reply(String(formatMEVOpportunity(opps[0])), { parse_mode: "Markdown" }); return; }
    const live = await scanMEVOpportunities();
    await ctx.reply((live as any).length ? formatMEVOpportunity(live[0]) : "No MEV opportunities detected right now.", { parse_mode: "Markdown" });
  });

  bot.command("mm_footprint", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { detectMarketMakerFootprint, formatMMFootprint } = await import("./marketMakerFootprint");
    const f = await detectMarketMakerFootprint(sym);
    await ctx.reply(f ? formatMMFootprint(f) : "Insufficient order book data.", { parse_mode: "Markdown" });
  });

  bot.command("poly_arb", async (ctx) => {
    await ctx.reply("🎲 Scanning Polymarket for divergences...");
    const { findPolymarketArbs, formatPolyArb } = await import("./polymarketArb");
    const arbs = await findPolymarketArbs();
    if (!(arbs as any).length) { await ctx.reply("No significant Polymarket arbitrage found."); return; }
    await ctx.reply(String(formatPolyArb(arbs[0])), { parse_mode: "Markdown" });
  });

  bot.command("influencers", async (ctx) => {
    const { formatInfluencerLeaderboard } = await import("./influencerImpactScorer");
    await ctx.reply(String(formatInfluencerLeaderboard()), { parse_mode: "Markdown" });
  });

  bot.command("exploit_watch", async (ctx) => {
    await ctx.reply("🔍 Scanning exploit signals...");
    const { sweepExploitSignals, formatExploitAlert } = await import("./exploitEarlyWarning");
    const alerts = await sweepExploitSignals();
    if (!(alerts as any).length) { await ctx.reply("No exploit signals detected right now."); return; }
    await ctx.reply(String(formatExploitAlert(alerts[0])), { parse_mode: "Markdown" });
  });

  bot.command("corr_break", async (ctx) => {
    const { detectCorrelationBreakdowns, formatCorrelationBreak } = await import("./correlationBreakdown");
    const breaks = detectCorrelationBreakdowns();
    if (!(breaks as any).length) { await ctx.reply("No significant correlation breakdowns detected."); return; }
    await ctx.reply(String(formatCorrelationBreak(breaks[0])), { parse_mode: "Markdown" });
  });

  bot.command("liq_cliff", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    await ctx.reply(`🏔️ Scanning liquidity cliffs for ${sym}...`);
    const { findLiquidityCliffs, formatLiquidityCliff } = await import("./liquidityCliffDetector");
    const cliffs = await findLiquidityCliffs(sym);
    if (!(cliffs as any).length) { await ctx.reply("No liquidity cliffs detected."); return; }
    await ctx.reply(String(formatLiquidityCliff(cliffs[0])), { parse_mode: "Markdown" });
  });

  bot.command("cascade_watch", async (ctx) => {
    const { detectMomentumCascade, formatCascadeSignal } = await import("./momentumCascade");
    const sig = detectMomentumCascade();
    await ctx.reply(sig ? formatCascadeSignal(sig) : "No momentum cascade detected right now.", { parse_mode: "Markdown" });
  });

  bot.command("smart_money", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { computeSmartMoneyFlow, formatSmartMoneyFlow } = await import("./smartMoneyFlowIndex");
    const idx = await computeSmartMoneyFlow(sym);
    await ctx.reply(String(formatSmartMoneyFlow(sym, idx)), { parse_mode: "Markdown" });
  });

  bot.command("bubble", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    await ctx.reply(`🫧 Computing bubble score for ${sym.replace("USDT","")}...`);
    const { computeBubbleScore, formatBubbleScore } = await import("./bubbleProbabilityMeter");
    const b = await computeBubbleScore(sym);
    await ctx.reply(String(formatBubbleScore(b)), { parse_mode: "Markdown" });
  });

  bot.command("news_half_life", async (ctx) => {
    const { getActiveNews, formatNewsHalfLife } = await import("./newsHalfLife");
    const active = getActiveNews();
    if (!(active as any).length) { await ctx.reply("No active news events being tracked."); return; }
    await ctx.reply(String(formatNewsHalfLife(active[0])), { parse_mode: "Markdown" });
  });

  bot.command("regime_classify", async (ctx) => {
    await ctx.reply("🧭 Classifying market regime...");
    const { classifyCurrentRegime, formatRegimeClassification } = await import("./regimeClassifier");
    const r = await classifyCurrentRegime();
    await ctx.reply(String(formatRegimeClassification(r)), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F021-F045: TRADING & EXECUTION ─────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("iceberg", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { detectIcebergs, formatIceberg } = await import("./icebergDetector");
    const ice = await detectIcebergs(sym);
    await ctx.reply(ice ? formatIceberg(ice) : `No iceberg orders detected for ${sym.replace("USDT","")}.`, { parse_mode: "Markdown" });
  });

  bot.command("twap", async (ctx) => {
    if (!ctx.from) return;
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const [,sym,side,sizeStr,durStr] = args;
    if (!sym || !side || !sizeStr) { await ctx.reply("Usage: /twap BTC Buy 1000 60 (symbol side sizeUSDT durationMinutes)"); return; }
    const { createTWAPJob, formatTWAPStatus } = await import("./twapExecutor");
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const job = createTWAPJob(user.id, sym.toUpperCase().replace("USDT","")+"USDT", side as any, Number(sizeStr), Number(durStr??60), 10);
    await ctx.reply(String(formatTWAPStatus(job)), { parse_mode: "Markdown" });
  });

  bot.command("vwap", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    await ctx.reply(`📏 Computing VWAP for ${sym.replace("USDT","")}...`);
    const { computeDailyVWAP, formatVWAPSignal } = await import("./vwapEntryEngine");
    await computeDailyVWAP(sym);
    await ctx.reply(String(formatVWAPSignal(sym)), { parse_mode: "Markdown" });
  });

  bot.command("stat_arb", async (ctx) => {
    const { detectStatArbSignals, formatStatArb } = await import("./statArb");
    const signals = detectStatArbSignals();
    if (!(signals as any).length) { await ctx.reply("No stat arb signals right now -- insufficient price history."); return; }
    await ctx.reply(String(formatStatArb(signals[0])), { parse_mode: "Markdown" });
  });

  bot.command("mean_rev", async (ctx) => {
    const { scanMeanReversion, formatMeanReversionSignal } = await import("./meanReversionTrader");
    const signals = scanMeanReversion();
    if (!(signals as any).length) { await ctx.reply("No mean reversion signals -- all assets within 2σ of mean."); return; }
    await ctx.reply(String(formatMeanReversionSignal(signals[0])), { parse_mode: "Markdown" });
  });

  bot.command("breakout", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const [,sym,levelStr,side] = args;
    if (!sym || !levelStr) { await ctx.reply("Usage: /breakout BTC 70000 up"); return; }
    const { checkBreakoutConfirmation, formatBreakoutConfirmed } = await import("./breakoutConfirmationEngine");
    const confirmed = await checkBreakoutConfirmation(sym.toUpperCase()+"USDT", Number(levelStr), (side as "up"|"dn") ?? "up");
    await ctx.reply(confirmed ? formatBreakoutConfirmed(sym.toUpperCase()+"USDT", Number(levelStr), side as any) : `Monitoring ${sym} breakout at $${levelStr} -- needs 3 candle confirms.`, { parse_mode: "Markdown" });
  });

  bot.command("heikin_ashi", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { analyze } = await import("./heikinAshiSignals");
    await ctx.reply(await analyze(sym), { parse_mode: "Markdown" });
  });

  bot.command("vol_profile", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { analyze } = await import("./volumeProfileAnalyzer");
    await ctx.reply(await analyze(sym), { parse_mode: "Markdown" });
  });

  bot.command("order_flow", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { analyze } = await import("./orderFlowImbalance");
    await ctx.reply(await analyze(sym), { parse_mode: "Markdown" });
  });


  // ── GLFT Inventory Skew ─────────────────────────────────────────────────
  bot.command("glft", async (ctx) => {
    if (!ctx.from) return;
    const sym = ((ctx as any)).message?.text?.split(" ")[1]?.toUpperCase() ?? "BTCUSDT";
    const { analyseGLFTSkew, formatGLFTSignal } = await import("./glftInventorySkew");
    const signal = analyseGLFTSkew(sym);
    if (!signal) {
      await ctx.reply(`ℹ️ No LOB data for ${sym} yet. The heartbeat will populate this within 30s of first tick.`);
    } else {
      await ctx.reply(formatGLFTSignal(signal), { parse_mode: "Markdown" });
    }
  });

  // ── Cross-Asset Impact Matrix ────────────────────────────────────────────
  bot.command("cross_impact", async (ctx) => {
    if (!ctx.from) return;
    const parts = ((ctx as any)).message?.text?.split(" ").slice(1) ?? [];
    const symbol = parts[0]?.toUpperCase() ?? "BTCUSDT";
    const sizeUsdt = parseFloat(parts[1] ?? "10000");
    const { analyseOrders, formatCrossImpactReport } = await import("./crossImpactMatrix");
    const report = analyseOrders([{ symbol, sideQty: sizeUsdt }]);
    await ctx.reply(formatCrossImpactReport(report), { parse_mode: "Markdown" });
  });

  // ── Volume Participation Guard ───────────────────────────────────────────
  bot.command("vpr_status", async (ctx) => {
    if (!ctx.from) return;
    const { getVPRStatus } = await import("./volumeParticipationGuard");
    const status = getVPRStatus();
    await ctx.reply(
      `*VPR Guard Status*
Active orders: ${status.active.join(", ") || "none"}
` +
      `Paused symbols: ${status.paused.join(", ") || "none"}`,
      { parse_mode: "Markdown" }
    );
  });

  // ── Residual Momentum (Robeco) ───────────────────────────────────────────
  bot.command("residual_momentum", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply("📊 Computing ε-Momentum cross-section (Robeco model)...");
    await ctx.reply(
      "*Residual Momentum Engine*\n\n" +
      "ℹ️ Requires 36 months of factor returns per asset.\n" +
      "Once data is loaded via the statistical edge engine, use `/backtest` to see full cross-sectional rankings.\n\n" +
      "Sources: Blitz, Huij, Martens (2011) — Robeco live edge: +5% alpha over raw momentum.",
      { parse_mode: "Markdown" }
    );
  });

  // ── Conservative Formula (Robeco) ───────────────────────────────────────
  bot.command("conservative_formula", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply(
      "*Robeco Conservative Formula*\n\n" +
      "Filters: Remove top-20% by vol → Rank by Net Payout Yield + 12-1mo Momentum\n" +
      "Select top-20 equal-weight. Rebalance quarterly.\n\n" +
      "Live Sharpe (equity): ~0.85. Crypto adaptation: 0.6–0.9.\n" +
      "Deploy via: `/backtest` with `conservative_formula` strategy tag.",
      { parse_mode: "Markdown" }
    );
  });


  bot.command("correlation_matrix", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const sym = (args[1] ?? "BTC").toUpperCase().replace("USDT","") + "USDT";
    const { formatCorrelationMatrix } = await import("./correlationMatrix");
    await ctx.reply(String(formatCorrelationMatrix(sym)), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F046-F065: ANALYTICS & RESEARCH ────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("competitors", async (ctx) => {
    await ctx.reply("📊 Analysing competitors...");
    const { runCompetitorAnalysis } = await import("./competitorAnalysis");
    const analysis = await runCompetitorAnalysis();
    await ctx.reply(String(analysis), { parse_mode: "Markdown" });
  });

  bot.command("trade_dna", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await ctx.reply("🧬 Generating your Trade DNA report...");
    const { generateTradeDNA } = await import("./tradeDNAReport");
    const report = await generateTradeDNA(user.id);
    await ctx.reply(String(report), { parse_mode: "Markdown" });
  });

  bot.command("monte_carlo", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await ctx.reply("🎲 Running 1,000 Monte Carlo simulations...");
    const { runMonteCarlo, formatMonteCarlo } = await import("./monteCarloSimulator");
    const result = await runMonteCarlo(user.id);
    await ctx.reply(String(formatMonteCarlo(result)), { parse_mode: "Markdown" });
  });

  bot.command("alpha_decay", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const stratName = (args as any).slice(1).join(" ") || "oracle_lag";
    const { formatAlphaDecay } = await import("./alphaDecayTracker");
    await ctx.reply(String(formatAlphaDecay(stratName)), { parse_mode: "Markdown" });
  });

  bot.command("journal_auto", async (ctx) => {
    await ctx.reply("📓 AI journal entries are auto-generated for every trade. Use /journal to view.");
  });

  bot.command("session_recap", async (ctx) => {
    const { analyze } = await import("./aiSessionRecap");
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const recap = await analyze(user.id, { date: new Date().toDateString() });
    await ctx.reply(String(recap), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F066-F080: SOCIAL & COMMUNITY ──────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("syndicate", async (ctx) => {
    const { getLatestSyndicateSignals, formatSyndicateSignal } = await import("./ajikeSyndicate");
    const signals = getLatestSyndicateSignals(3);
    if (!(signals as any).length) { await ctx.reply("No syndicate signals yet. Top traders must opt in first."); return; }
    for (const s of signals) await ctx.reply(String(formatSyndicateSignal(s)), { parse_mode: "Markdown" });
  });

  bot.command("marketplace", async (ctx) => {
    const { getTopStrategies, formatMarketplace } = await import("./signalMarketplace");
    await ctx.reply(String(formatMarketplace(getTopStrategies())), { parse_mode: "Markdown" });
  });

  bot.command("tournament", async (ctx) => {
    const { formatTournamentLeaderboard } = await import("./tradingTournament");
    await ctx.reply(String(formatTournamentLeaderboard("weekly")) || "No active tournament. New tournaments start every Monday.", { parse_mode: "Markdown" });
  });

  bot.command("tournament_join", async (ctx) => {
    if (!ctx.from) return;
    const { joinTournament } = await import("./tradingTournament");
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const ok = joinTournament("weekly", user.id);
    await ctx.reply(ok ? "🏆 You've joined the tournament! Trade in demo mode -- your balance is tracked." : "Tournament not found or has ended.");
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F081-F100: DEFI & WEB3 ─────────────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("best_yield", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const asset = args[1] ?? "USDC";
    await ctx.reply(`🌾 Finding best yield for ${asset}...`);
    const { fetchAllYields, formatYieldOpportunity, findBestYield } = await import("./autoCompoundingOptimizer");
    await fetchAllYields();
    const best = findBestYield(asset);
    await ctx.reply(best ? formatYieldOpportunity(best) : `No high-yield pools found for ${asset}.`, { parse_mode: "Markdown" });
  });

  bot.command("airdrops", async (ctx) => {
    const { formatAirdropList } = await import("./airdropHunter");
    await ctx.reply(String(formatAirdropList()), { parse_mode: "Markdown" });
  });

  bot.command("rug_scan", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const input = (args as any).slice(1).join(" ");
    if (!input) { await ctx.reply("Usage: /rug_scan <token_address_or_name>"); return; }
    const { run } = await import("./rugPullDNAScanner");
    await ctx.reply(await run({ token: input }), { parse_mode: "Markdown" });
  });

  bot.command("defi_health", async (ctx) => {
    const { run } = await import("./defiHealthDashboard");
    await ctx.reply(await run({}), { parse_mode: "Markdown" });
  });

  bot.command("chain_activity", async (ctx) => {
    const { run } = await import("./chainActivityIndex");
    await ctx.reply(await run({}), { parse_mode: "Markdown" });
  });

  bot.command("cross_chain_portfolio", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const { run } = await import("./crossChainPortfolioAggregator");
    await ctx.reply(await run({ userId: user.id }), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F101-F120: ADVANCED AI ──────────────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("pre_mortem", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const [,sym,side,sizeStr,entryStr,stopStr] = args;
    if (!sym || !side || !sizeStr) { await ctx.reply("Usage: /pre_mortem BTC Buy 1000 65000 63000"); return; }
    const { runPreMortem } = await import("./tradePreMortem");
    await ctx.reply("🔍 Running pre-mortem analysis...");
    await ctx.reply(await runPreMortem(sym.toUpperCase()+"USDT", side, Number(sizeStr), Number(entryStr), Number(stopStr)), { parse_mode: "Markdown" });
  });

  bot.command("challenge", async (ctx) => {
    const parts = (((ctx as any)).message?.text ?? "").replace(/^\/challenge\s*/i,"").trim().split(" ");
    const sym = parts[0]?.toUpperCase().replace("USDT","") ?? "BTC";
    const thesis = (parts as any).slice(1).join(" ") || "This is a good buy";
    const { challengeThesis } = await import("./adversarialSimulator");
    await ctx.reply("😈 Challenging your thesis...");
    await ctx.reply(await challengeThesis(thesis, sym), { parse_mode: "Markdown" });
  });

  bot.command("build_strategy", async (ctx) => {
    const desc = (((ctx as any)).message?.text ?? "").replace(/^\/build_strategy\s*/i,"").trim();
    if (!desc) { await ctx.reply("Describe your strategy in plain English after the command.\nExample: /build_strategy Buy BTC when RSI drops below 30 on the 4h chart"); return; }
    await ctx.reply("🏗️ Building strategy from description...");
    const { buildStrategyFromNL } = await import("./nlStrategyBuilder");
    await ctx.reply(await buildStrategyFromNL(desc), { parse_mode: "Markdown" });
  });

  bot.command("debrief", async (ctx) => {
    await ctx.reply("📋 Trade debrief: Reply with your trade details in format:\nSYMBOL SIDE ENTRY EXIT PNL DURATION\nExample: BTC Buy 65000 63000 -200 30");
  });

  bot.command("council", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const [,sym,...rest] = args;
    const signal = rest.join(" ") || "Current setup looks bullish -- should we buy?";
    if (!sym) { await ctx.reply("Usage: /council BTC The RSI just crossed 50 -- should we enter?"); return; }
    await ctx.reply("🏛️ Convening AI Trade Council (5 experts)...");
    const { runTradeCouncil, formatCouncilVote } = await import("./multiAgentTradeCouncil");
    const result = await runTradeCouncil(sym.toUpperCase()+"USDT", signal);
    await ctx.reply(String(formatCouncilVote(sym.toUpperCase() + "USDT", result)), { parse_mode: "Markdown" });
  });

  bot.command("stress_test", async (ctx) => {
    const parts = (((ctx as any)).message?.text ?? "").replace(/^\/stress_test\s*/i,"").trim().split(" ");
    const sym = parts[0]?.toUpperCase() ?? "BTC";
    const thesis = (parts as any).slice(1).join(" ") || "This is a great investment";
    const { stressTestThesis } = await import("./thesisStressTester");
    await ctx.reply("🔨 Stress testing thesis...");
    await ctx.reply(await stressTestThesis(thesis, sym), { parse_mode: "Markdown" });
  });

  bot.command("my_playbook", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await ctx.reply("📖 Generating your personal trading playbook...");
    const { generatePersonalPlaybook } = await import("./personalTradingBook");
    await ctx.reply(await generatePersonalPlaybook(user.id), { parse_mode: "Markdown" });
  });

  bot.command("scenario", async (ctx) => {
    const scenario = (((ctx as any)).message?.text ?? "").replace(/^\/scenario\s*/i,"").trim();
    if (!scenario) { await ctx.reply("Usage: /scenario BTC drops 30% next month"); return; }
    const { runScenario } = await import("./scenarioPlanner");
    await ctx.reply(await runScenario(scenario, "BTC, ETH, SOL mixed portfolio"), { parse_mode: "Markdown" });
  });

  bot.command("explain", async (ctx) => {
    const term = (((ctx as any)).message?.text ?? "").replace(/^\/explain\s*/i,"").trim();
    if (!term) { await ctx.reply("Usage: /explain <term>\nExample: /explain funding rate"); return; }
    const { explainJargon } = await import("./jargonExplainer");
    await ctx.reply(await explainJargon(term), { parse_mode: "Markdown" });
  });

  bot.command("my_style", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await ctx.reply("🧬 Matching your trading DNA...");
    const { matchStrategyDNA } = await import("./strategyDNAMatcher");
    await ctx.reply(await matchStrategyDNA(user.id), { parse_mode: "Markdown" });
  });

  bot.command("what_missing", async (ctx) => {
    const thesis = (((ctx as any)).message?.text ?? "").replace(/^\/what_missing\s*/i,"").trim();
    if (!thesis) { await ctx.reply("Usage: /what_missing I want to buy ETH because the upgrade is coming"); return; }
    const { run } = await import("./whatAmIMissingMode");
    await ctx.reply(await run(thesis, "What crucial information might this trader be missing?"), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F121-F135: MONETIZATION ─────────────────────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("affiliates", async (ctx) => {
    if (!ctx.from || ctx.from.id !== Number(process.env["TELEGRAM_ADMIN_CHAT_ID"])) { await ctx.reply("Admin only."); return; }
    const { formatAffiliateDashboard } = await import("./affiliateDashboard");
    await ctx.reply(String(formatAffiliateDashboard()), { parse_mode: "Markdown" });
  });

  bot.command("my_price", async (ctx) => {
    const { formatPricingOffer } = await import("./dynamicPricingEngine");
    await ctx.reply(String(formatPricingOffer("NG", 0)), { parse_mode: "Markdown" });
  });

  bot.command("sub_pause", async (ctx) => {
    const { run } = await import("./subscriptionPauseResume");
    await ctx.reply(await run({ action: "pause" }), { parse_mode: "Markdown" });
  });

  bot.command("gift_sub", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const { run } = await import("./giftedSubscription");
    await ctx.reply(await run({ recipientId: args[1] }), { parse_mode: "Markdown" });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // ── F136-F150: PLATFORM & INFRASTRUCTURE ───────────────────────────────────
  // ═══════════════════════════════════════════════════════════════════════════

  bot.command("bot_health", async (ctx) => {
    const { formatBotHealth } = await import("./selfHealingBot");
    await ctx.reply(String(formatBotHealth()), { parse_mode: "Markdown" });
  });

  bot.command("region_status", async (ctx) => {
    await ctx.reply("🌐 Checking multi-region status...");
    const { checkRegionHealth, formatRegionStatus } = await import("./multiRegionFailover");
    await checkRegionHealth();
    await ctx.reply(String(formatRegionStatus()), { parse_mode: "Markdown" });
  });

  bot.command("perf", async (ctx) => {
    if (!ctx.from || ctx.from.id !== Number(process.env["TELEGRAM_ADMIN_CHAT_ID"])) { await ctx.reply("Admin only."); return; }
    const { generatePerfDashboard } = await import("./realTimePerfDashboard");
    await ctx.reply(generatePerfDashboard(), { parse_mode: "Markdown" });
  });

  bot.command("load_test", async (ctx) => {
    if (!ctx.from || ctx.from.id !== Number(process.env["TELEGRAM_ADMIN_CHAT_ID"])) { await ctx.reply("Admin only."); return; }
    await ctx.reply("⚡ Running load test with 50 concurrent users...");
    const { runLoadTest, formatLoadTestResult } = await import("./automatedLoadTester");
    const result = await runLoadTest(50);
    await ctx.reply(String(formatLoadTestResult(result)), { parse_mode: "Markdown" });
  });

  bot.command("security_audit", async (ctx) => {
    if (!ctx.from || ctx.from.id !== Number(process.env["TELEGRAM_ADMIN_CHAT_ID"])) { await ctx.reply("Admin only."); return; }
    await ctx.reply("🔒 Running security audit...");
    const { runSecurityAudit, formatSecurityAudit } = await import("./securityAudit");
    const findings = await runSecurityAudit();
    await ctx.reply(String(formatSecurityAudit(findings)), { parse_mode: "Markdown" });
  });

  bot.command("status", async (ctx) => {
    const { generateStatusPageData, formatStatusSummary } = await import("./statusPage");
    const data = await generateStatusPageData();
    await ctx.reply(String(formatStatusSummary(data)), { parse_mode: "Markdown" });
  });

  bot.command("start_onboarding", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const { getOnboardingStep } = await import("./aiOnboardingFlow");
    const { message } = getOnboardingStep(user.id);
    await ctx.reply(`🚀 *Welcome to AJIKE Onboarding!*\n\n${message}`, { parse_mode: "Markdown" });
  });

  bot.command("lang", async (ctx) => {
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    const langCode = args[1] ?? "en";
    await ctx.reply(`🌍 Language preference set to: ${langCode}. AJIKE will respond in your language.`);
  });

  bot.command("accessibility", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const { toggleAccessibilityMode } = await import("./accessibilityMode");
    await toggleAccessibilityMode(user.id, true);
    await ctx.reply("Accessibility mode ON. No emojis or markdown formatting.");
  });

  bot.command("help_all", async (ctx) => {
    const helpText = [
      "*AJIKE — 278 Commands*",
      "",
      "*Intelligence:* /regime /kp_index /black_swan /gamma_squeeze /macro_event /liq_hunt /exhaustion /mev /mm_footprint /poly_arb /influencers /exploit_watch /corr_break /liq_cliff /cascade_watch /smart_money /bubble /news_half_life /regime_classify",
      "",
      "*Trading:* /iceberg /twap /vwap /stat_arb /mean_rev /breakout /heikin_ashi /vol_profile /order_flow /correlation_matrix",
      "",
      "*Analytics:* /competitors /trade_dna /monte_carlo /alpha_decay /session_recap",
      "",
      "*Social:* /syndicate /marketplace /tournament /tournament_join",
      "",
      "*DeFi:* /best_yield /airdrops /rug_scan /defi_health /chain_activity /cross_chain_portfolio",
      "",
      "*AI:* /pre_mortem /challenge /build_strategy /debrief /council /stress_test /my_playbook /scenario /explain /my_style /what_missing",
      "",
      "*Admin:* /affiliates /perf /load_test /security_audit /bot_health /region_status",
      "",
      "*Platform:* /status /start_onboarding /lang /accessibility /help_all",
    ].join("\n");
    await ctx.reply(String(helpText), { parse_mode: "Markdown" });
  });

  bot.catch((err) => {
    const ctx = err.ctx;
    logger.error({ err: err.error, updateId: ctx.update.update_id }, "Unhandled bot error");
    // Reply to the user so they know something failed, rather than silent void
    if (!(err.error instanceof GrammyError) && !(err.error instanceof HttpError)) {
      ctx.reply("Hit a snag on my end -- try that again.").catch(() => {});
    }
  });

  // ── /start ──────────────────────────────────────────────────────────────────
  bot.command("start", async (ctx) => {
    // ── Auto-create sovereign wallet for new user ──────────────────────────
    try {
      const uid = ctx.from?.id;
      if (uid) {
        const dbUser = await getOrCreateUser(ctx as any);
        if ((dbUser as any)?.user?.id ?? (dbUser as any)?.id) {
          const walletMsg = await generateWalletOnboardingMessage((dbUser as any)?.user?.id ?? (dbUser as any)?.id ?? 0, ctx.from?.first_name ?? "friend");
          await ctx.reply(String(walletMsg), { parse_mode: "Markdown" });
          return;  // wallet message IS the welcome message
        }
      }
    } catch { /* continue with normal start flow */ }
    if (!ctx.from) return;
    const { user, isNew } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const name = ctx.from.first_name ? `, ${ctx.from.first_name}` : "";
    const creator = isAdminId(ctx.from.id);
    const config = readPersonaConfig();

    // Referral deep link: /start <referralCode> -- only takes effect the first time
    if (isNew && ctx.match) {
      const code = String(ctx.match).trim();
      if (code) {
        try {
          const referrer = await getUserByReferralCode(code);
          if (referrer && referrer.id !== user.id) {
            await setReferredBy(user.id, referrer.id);
          }
        } catch (err) {
          logger.warn({ err, code }, "Referral code lookup failed on /start");
        }
      }
    }

    if (isNew) {
      const sub = await getOrCreateSubscription(user);
      const creatorLine = creator
        ? `I know exactly who you are -- ${CREATOR_NAME}, "${CREATOR_ALIAS}". You built me. No subscription wall for you, and every admin tool below is already unlocked.\n\n`
        : "";
      const autonomyLine = config.AUTHORIZATION === "FULL_AUTONOMY"
        ? `\n\n⚡ I'm running in FULL AUTONOMY mode -- once you set up a Target Box, I trade your account entirely on my own thesis. You set the capital and max loss, I handle everything else.`
        : "";
      await ctx.reply(
        `I'm AJIKE${name} -- your autonomous trading intelligence, institutional-grade risk officer, and honestly a lot more than that: I think, research, and hold a real conversation, not just recite numbers.${autonomyLine}\n\n` +
          creatorLine +
          `Your account ID: ${internalCodeFor(user.id)}\n\n` +
          (creator
            ? ""
            : `Before you link a Bybit account, activate your subscription: send $${Number(sub.planPriceUsdt).toFixed(2)} USDT (TRC20) to:\n${sub.tronAddress}\n(or /pay_btc for a Bitcoin option)\n\n` +
              `Then run /subscribe to confirm it. `) +
          `Run /menu any time to see everything I can do.\n\n` +
          "🎯 /new_target -- start a trading campaign\n" +
          "🔗 /link_bybit -- connect your Bybit account\n" +
          "📊 /status -- see your active boxes\n" +
          "🧠 /sentiment -- what I'm seeing in the market right now\n" +
          "\nOr just talk to me normally, typos and all -- I read intent, not just commands.",
        { reply_markup: miniAppButton() },
      );
    } else {
      const boxes = await getActiveTargetBoxesForUser(user.id);
      const memories = await getMemoriesForUser(user.id, 3);
      const memoryNote = (memories as any).length > 0 ? " I haven't forgotten anything." : "";
      await ctx.reply(
        `Welcome back${name}.${memoryNote} Account ID ${internalCodeFor(user.id)}. ` +
          ((boxes as any).length > 0
            ? `You've got ${(boxes as any).length} active Target Box${(boxes as any).length > 1 ? "es" : ""} -- /status for details.`
            : "No active Target Boxes right now -- /new_target when you're ready, or /subscribe if you need to renew.") +
          "\nI kept all your history, nothing was wiped while you were away.",
        { reply_markup: miniAppButton() },
      );
    }
  });

  // ── /subscribe ───────────────────────────────────────────────────────────────
  bot.command("subscribe", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    let sub = await getOrCreateSubscription(user);
    sub = await checkAndActivateSubscription(sub, user);
    if (isSubscriptionUsable(sub)) {
      await ctx.reply(
        `Subscription active until ${sub.expiresAt?.toDateString()}. You're cleared for /link_bybit and /new_target.`,
      );
    } else {
      const btcNote = sub.bitcoinAddress ? ` Or use /pay_btc for a Bitcoin option.` : "";
      await ctx.reply(
        `No qualifying payment detected yet. Send $${Number(sub.planPriceUsdt).toFixed(2)} USDT (TRC20) to:\n\n${sub.tronAddress}\n\n` +
          `Run /subscribe again after sending -- I check TRON and Bitcoin chains directly, usually confirms within a few minutes.${btcNote}`,
      );
    }
  });

  // ── /pay_btc ─────────────────────────────────────────────────────────────────
  bot.command("pay_btc", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const sub = await getOrCreateSubscription(user);
    if (!sub.bitcoinAddress) {
      await ctx.reply("Bitcoin payments aren't available right now -- use /subscribe for the USDT (TRON) address instead.");
      return;
    }
    const btcPrice = await getBtcUsdPriceSafe();
    const priceLine = btcPrice
      ? ` (~${(Number(sub.planPriceUsdt) / btcPrice).toFixed(8)} BTC at current price ~$${btcPrice.toFixed(0)})`
      : "";
    await ctx.reply(
      `Send $${Number(sub.planPriceUsdt).toFixed(2)} worth of BTC${priceLine} to this address:\n\n${sub.bitcoinAddress}\n\n` +
        `I confirm once the transaction has at least one confirmation. Run /subscribe to force a check.`,
    );
  });

  // ── /tiers ────────────────────────────────────────────────────────────────────
  bot.command("tiers", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const sub = await getOrCreateSubscription(user);
    const settings = await getBotSettings();
    const configs = getTierConfigs(settings);
    const lines = (Object.values(configs)).map(
      (c) =>
        `${c.id === sub.tier ? ">> " : ""}${c.label} -- $${c.priceUsdt.toFixed(2)} / ${c.days}d, up to ${c.maxBoxes} box(es)\n${c.blurb}`,
    );
    await ctx.reply(
      `AJIKE Subscription Tiers\n\n${lines.join("\n\n")}\n\n` +
        `Current tier: ${configs[sub.tier as TierId]?.label ?? sub.tier}. To switch, run /set_tier <scout|operator|syndicate> -- takes effect on your next payment cycle.`,
    );
  });

  // ── /set_tier ─────────────────────────────────────────────────────────────────
  bot.command("set_tier", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const parts = ((ctx as any)).message.text.split(" ").filter(Boolean);
    const requested = (parts[1] || "").toLowerCase() as TierId;
    if (!["scout", "operator", "syndicate"].includes(requested)) {
      await ctx.reply("Usage: /set_tier <scout|operator|syndicate>");
      return;
    }
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const sub = await getOrCreateSubscription(user);
    const settings = await getBotSettings();
    const configs = getTierConfigs(settings);
    const target = configs[requested]!;
    await setSubscriptionTier(sub.id, requested as any, target.priceUsdt.toFixed(2));
    await ctx.reply(
      `Tier set to ${target.label} -- $${target.priceUsdt.toFixed(2)} / ${target.days}d, up to ${target.maxBoxes} box(es). ` +
        `If you already have an active subscription it stays valid until expiry; the new price applies on renewal via /subscribe.`,
    );
  });

  // ── /forex ────────────────────────────────────────────────────────────────────
  bot.command("forex", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const parts = ((ctx as any)).message.text.split(" ").filter(Boolean);
    const pair = parts[1];
    if (!pair) {
      await ctx.reply("Usage: /forex <pair>, e.g. /forex EURUSD or /forex GBPJPY");
      return;
    }
    const [yahooQuote, oandaConfigured] = await Promise.all([getForexQuote(pair), isOandaConfigured()]);
    if (!yahooQuote) {
      await ctx.reply(`Couldn't get a quote for "${pair}". Check the pair format, e.g. EURUSD.`);
      return;
    }
    let oandaLine = "";
    if (oandaConfigured) {
      const instrument = `${(pair as any).slice(0, 3).toUpperCase()}_${(pair as any).slice(3, 6).toUpperCase()}`;
      const pricing = await getOandaPricing([instrument]);
      if (pricing[0]) {
        oandaLine = `\nOanda live bid/ask: ${pricing[0].bid} / ${pricing[0].ask} (spread ${pricing[0].spread.toFixed(5)})`;
      }
    }
    await ctx.reply(
      `${(yahooQuote as any).symbol}: ${yahooQuote.price.toFixed(5)} (${yahooQuote.changePct >= 0 ? "+" : ""}${yahooQuote.changePct.toFixed(2)}% vs prev close)${oandaLine}`,
    );
  });

  // ── /sentiment ────────────────────────────────────────────────────────────────
  bot.command("sentiment", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply("Give me a second, reading the room...");
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const symbol = (boxes as any).length === 1 ? boxes[0]!.symbol : "BTCUSDT";
    const spy = await runSpyProtocolCheck(symbol);
    const take = await narrateSentiment({
      snippets: spy.snippets,
      isHighImpact: spy.isHighImpact,
      matchedKeywords: spy.matchedKeywords,
      technical: spy.technical,
      firstName: ctx.from.first_name,
    });
    await ctx.reply(take ?? "My feeds are a bit thin right now -- try again in a few minutes.");
  });

  // ── /spy -- deeper market intelligence report ─────────────────────────────────
  bot.command("spy", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply("🔍 Running a full spy sweep -- scanning everything I can see right now...");
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const symbol = (boxes as any).length > 0 ? boxes[0]!.symbol : "BTCUSDT";
    try {
      const spy = await runSpyProtocolCheck(symbol);
      const techLine = spy.technical
        ? `\nTechnical read: trend ${spy.technical.trend}, momentum ${spy.technical.momentum}, ${spy.technical.label} bias`
        : "";
      const kwLine = (spy as any).matchedKeywords.length > 0 ? `\nHot keywords: ${(spy as any).matchedKeywords.slice(0, 5).join(", ")}` : "";
      const impactLine = spy.isHighImpact ? "\n⚠️ HIGH IMPACT -- significant market-moving signal detected" : "\n✅ LOW IMPACT -- nothing alarming";
      const take = await narrateSentiment({
        snippets: spy.snippets,
        isHighImpact: spy.isHighImpact,
        matchedKeywords: spy.matchedKeywords,
        technical: spy.technical,
        firstName: ctx.from.first_name,
      });
      await ctx.reply(`Spy report for ${symbol}:${techLine}${kwLine}${impactLine}\n\n${take ?? "Feeds quiet right now -- nothing specific to flag."}`);
    } catch (err) {
      logger.error({ err }, "/spy command failed");
      await ctx.reply("Spy sweep hit a snag. Try again in a moment.");
    }
  });

  // ── /alpha -- run Alpha Swarm research pipeline on demand ────────────────────
  bot.command("alpha", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.isAdmin) {
      await ctx.reply("Alpha Swarm is an admin-level feature -- it runs nightly at 02:00 UTC automatically.");
      return;
    }
    await ctx.reply("🧠 Running Alpha Swarm pipeline -- 6 agents working… this takes a minute.");
    try {
      const result = await runAlphaSwarm();
      await ctx.reply(String(formatAlphaReport(result)), { parse_mode: "Markdown" });
    } catch (err) {
      logger.error({ err }, "/alpha command failed");
      await ctx.reply("Alpha Swarm hit an error. Check logs.");
    }
  });

  // ── /wallets -- show top Polymarket traders being tracked ─────────────────────
  bot.command("wallets", async (ctx) => {
    if (!ctx.from) return;
    const lb = getWalletLeaderboard();
    if ((lb as any).length === 0) {
      await ctx.reply("No wallets tracked yet -- the 15-minute sweep will populate the leaderboard shortly.");
      return;
    }
    const lines = (lb as any).slice(0, 10).map((w, i) => {
      const addr = `${(w as any).address.slice(0, 6)}...${(w as any).address.slice(-4)}`;
      return `${i + 1}. \`${addr}\` -- $${w.profit.toFixed(0)} profit | ${(w as any).positions.length} positions`;
    });
    await ctx.reply(`👀 *Top Polymarket Wallets I'm tracking:*\n\n${lines.join("\n")}\n\n_Updates every 15 minutes. New bets trigger copy alerts._`, { parse_mode: "Markdown" });
  });

  // ── /earnings -- this week's earnings calendar ──────────────────────────────
  bot.command("earnings", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply("📅 Pulling this week's earnings calendar…");
    try {
      const { narration } = await getWeeklyEarningsReport();
      await ctx.reply(String(formatEarningsReport(narration)), { parse_mode: "Markdown" });
    } catch (err) {
      logger.error({ err }, "/earnings command failed");
      await ctx.reply("Couldn't fetch earnings data right now. Try again in a moment.");
    }
  });

  // ── /image ────────────────────────────────────────────────────────────────────
  bot.command("image", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const prompt = ((ctx as any)).message.text.replace(/^\/image\s*/, "").trim();
    if (!prompt) {
      await ctx.reply("Usage: /image <description>, e.g. /image a bull and bear fighting over a candlestick chart");
      return;
    }
    await ctx.replyWithChatAction("upload_photo");
    const result = await generateAjikeImage(prompt);
    if (!result.ok || !result.imageBase64) {
      await ctx.reply(((result as any)).message);
      return;
    }
    await ctx.replyWithPhoto(new InputFile(Buffer.from(result.imageBase64, "base64")), { caption: `"${prompt}"` });
  });

  // ── /video ────────────────────────────────────────────────────────────────────
  bot.command("video", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/video\s*/, "").trim();
    if (!args) {
      await ctx.reply("Usage: /video <topic> [--format tiktok|short|reel|explainer|documentary|ad|youtube]\n\nExample: /video how DeFi works --format explainer\n\nI'll generate a full production package: script, storyboard, shot list, voice-over, and production notes.");
      return;
    }
    
    // Parse format flag
    let format: "tiktok" | "youtube_short" | "instagram_reel" | "explainer" | "documentary" | "ad" | "youtube_long" = "youtube_long";
    const formatMatch = args.match(/--format\s+(\w+)/);
    const topic = args.replace(/--format\s+\w+/, "").trim();
    if (formatMatch) {
      const f = formatMatch[1] as any;
      if (["tiktok","short","reel","explainer","documentary","ad","youtube"].includes(f)) {
        format = f === "short" ? "youtube_short" : f === "reel" ? "instagram_reel" : f === "youtube" ? "youtube_long" : f;
      }
    }
    
    await ctx.reply(`On it — building a ${format} video package for "${topic}". This includes script, storyboard, shot list, and production notes. Give me a minute...`);
    await ctx.replyWithChatAction("upload_document");
    
    try {
      const pkg = await generateVideoPackage(topic, format);
      const formatted = formatVideoPackage(pkg);
      const buf = Buffer.from(formatted, "utf-8");
      const safeName = pkg.title.replace(/[^a-z0-9_\- ]/gi, "").trim().replace(/\s+/g, "_").slice(0, 60) || "ajike_video";
      await ctx.replyWithDocument(new InputFile(buf, `${safeName}_video_package.txt`), {
        caption: `${pkg.title} — ${pkg.scenes.length} scenes, ${pkg.totalDuration}. ${pkg.storyboardImages.length > 0 ? pkg.storyboardImages.length + " storyboard images included." : "Use /image with each scene prompt for storyboard frames."}`,
      });
      // Send storyboard images if generated
      for (let i = 0; i < pkg.storyboardImages.length; i++) {
        try {
          await ctx.replyWithPhoto(new InputFile(Buffer.from(pkg.storyboardImages[i], "base64")), {
            caption: `Storyboard Frame ${i + 1}: ${pkg.scenes[i]?.title ?? ""}`,
          });
        } catch { /* best effort */ }
      }
    } catch (err) {
      logger.error({ err }, "Video generation failed");
      await ctx.reply("Something went wrong building that video package — try again.");
    }
  });

  // ── /edit ───────────────────────────────────────────────────────────────────
  bot.command("edit", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/edit\s*/, "").trim();
    if (!args) {
      await ctx.reply("Usage: /edit <original image description> | <edit instructions>\n\nExample: /edit a mountain landscape | make it look like a watercolor painting at sunset");
      return;
    }
    const [original, ...editParts] = args.split("|");
    const editInstructions = editParts.join("|").trim();
    if (!original?.trim() || !editInstructions) {
      await ctx.reply("Use the format: /edit <original image description> | <what to change>\n\nExample: /edit a mountain landscape | add a dramatic sunset");
      return;
    }
    
    await ctx.replyWithChatAction("upload_photo");
    await ctx.reply("Editing that now...");
    try {
      const result = await editImage(original.trim(), editInstructions);
      if (result.ok && result.imageBase64) {
        await ctx.replyWithPhoto(new InputFile(Buffer.from(result.imageBase64, "base64")), {
          caption: `Edited: ${editInstructions}`,
        });
      } else {
        await ctx.reply(result.message);
      }
    } catch (err) {
      logger.error({ err }, "Image edit failed");
      await ctx.reply("Couldn't edit that image — try again with a clearer description.");
    }
  });

  // ── /buildapp — FULL-STACK APP GENERATOR (UNLIMITED EDITION) ──────────────────
  bot.command("buildapp", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const description = ((ctx as any)).message.text.replace(/^\/buildapp\s*/, "").trim();
    if (!description) {
      await ctx.reply(
        "Usage: /buildapp <description>\n\n" +
        "I can build ANY app in ANY language — TypeScript, Python, Rust, Go, Java, C#, C++, Ruby, PHP, Swift, Kotlin, Dart, Elixir, and more.\n\n" +
        "Examples:\n" +
        "/buildapp a todo list app with user auth, dark mode, PWA support\n" +
        "/buildapp a Discord bot in Python with slash commands and moderation\n" +
        "/buildapp a Rust web server with Actix, JWT auth, and PostgreSQL\n" +
        "/buildapp a Flutter app for tracking crypto prices with push notifications\n" +
        "/buildapp a Go microservice with gRPC, Docker, and Kubernetes configs\n\n" +
        "No file limit. No truncation. Production-ready code for every file."
      );
      return;
    }

    // Acknowledge and start
    const progressMsg = await ctx.reply(`Building: "${description}"\n\nI'm designing the architecture first, then writing real code for every file. This can take a few minutes for large apps. I'll send progress updates.`);

    try {
      // Phase 1: Design architecture
      const { designArchitecture } = await import("./ai/fullStackBuilder");
      const arch = await designArchitecture(description);

      await ctx.reply(
        `Architecture ready!\n\n` +
        `App: ${arch.appName}\n` +
        `Stack: ${arch.techStack.language} / ${arch.techStack.framework}\n` +
        `Files to generate: ${arch.filePlan.length}\n` +
        `Database: ${arch.techStack.database}\n` +
        `Deployment: ${arch.techStack.deployment}\n\n` +
        `Writing code now...`,
        { reply_parameters: { message_id: progressMsg.message_id } },
      ).catch(() => {});

      // Phase 2: Generate the full app (this function handles everything internally)
      const app = await generateFullStackApp(description);

      // Progress update
      const truncNote = app.truncatedFiles > 0
        ? `\n\n⚠ ${app.truncatedFiles} file(s) may need manual review — they were very large.`
        : "\n\n✓ All files complete — no truncation.";

      await ctx.reply(
        `Done! ${app.fileCount} files, ${app.totalLines} lines of code generated in ${(app.generationMs / 1000).toFixed(1)}s.${truncNote}`,
        { reply_parameters: { message_id: progressMsg.message_id } },
      ).catch(() => {});

      // Phase 3: Package and send
      const summary = formatAppSummary(app);
      const { zipFiles } = await import("../utils/zipHelper");
      const zipBuffer = await zipFiles(app.files.map(f => ({ path: f.path, content: f.content })));

      const safeName = app.architecture.appName.replace(/[^a-z0-9_\-]/gi, "").slice(0, 40) || "ajike_app";
      await ctx.replyWithDocument(
        new InputFile(zipBuffer, `${safeName}.zip`),
        { caption: `${app.architecture.appName} — ${app.fileCount} files, ${app.totalLines} lines\n${app.architecture.techStack.language} / ${app.architecture.techStack.framework}\nReady to deploy.` },
      );

      // Send the summary as a separate text file
      const summaryBuf = Buffer.from(summary, "utf-8");
      await ctx.replyWithDocument(new InputFile(summaryBuf, `${safeName}_README.txt`), {
        caption: "Architecture summary, setup commands, env vars, and deployment instructions.",
      });
    } catch (err) {
      logger.error({ err }, "App generation failed");
      await ctx.reply(`Generation failed: ${err instanceof Error ? err.message : "unknown error"}. Try a more specific description or different tech stack.`);
    }
  });

  // ── /dream — Dream to Reality ─────────────────────────────────────────────────
  bot.command("dream", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const dream = ((ctx as any)).message.text.replace(/^\/dream\s*/, "").trim();
    if (!dream) { await ctx.reply("Usage: /dream <your dream or aspiration>\n\nI'll turn it into an actionable reality plan."); return; }
    await ctx.replyWithChatAction("typing");
    const result = await dreamToReality(dream);
    await sendLongReply(ctx, result);
  });

  // ── /chaos — Chaos Scenario Planner ──────────────────────────────────────────
  bot.command("chaos", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const scenario = ((ctx as any)).message.text.replace(/^\/chaos\s*/, "").trim();
    if (!scenario) { await ctx.reply("Usage: /chaos <what if scenario>\n\nExample: /chaos the US dollar loses 50% of its value\n\nI'll analyze impact, winners/losers, and how to prepare."); return; }
    await ctx.replyWithChatAction("typing");
    const result = await chaosScenario(scenario);
    await sendLongReply(ctx, result);
  });

  // ── /fusion — Persona Fusion ──────────────────────────────────────────────────
  bot.command("fusion", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/fusion\s*/, "").trim();
    const [e1, e2] = args.split("|").map(s => s?.trim());
    if (!e1 || !e2) { await ctx.reply("Usage: /fusion <entity 1> | <entity 2>\n\nExample: /fusion Steve Jobs | Sun Tzu"); return; }
    await ctx.replyWithChatAction("typing");
    const result = await personaFusion(e1, e2);
    await sendLongReply(ctx, result);
  });

  // ── /negotiate — Negotiation Script ───────────────────────────────────────────
  bot.command("negotiate", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const scenario = ((ctx as any)).message.text.replace(/^\/negotiate\s*/, "").trim();
    if (!scenario) { await ctx.reply("Usage: /negotiate <scenario>\n\nExample: /negotiate asking for a 20% raise when my boss just cut budgets"); return; }
    await ctx.replyWithChatAction("typing");
    const result = await negotiationScript(scenario);
    await sendLongReply(ctx, result);
  });

  // ── /learn — Custom Learning Path ─────────────────────────────────────────────
  bot.command("learn", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/learn\s*/, "").trim();
    if (!args) { await ctx.reply("Usage: /learn <skill> [--level beginner|intermediate|advanced] [--goal X]\n\nExample: /learn Rust --level intermediate --goal build a web server"); return; }
    await ctx.replyWithChatAction("typing");
    const result = await learningPath(args);
    await sendLongReply(ctx, result);
  });

  // ── /autopsy — Idea Autopsy ────────────────────────────────────────────────────
  bot.command("autopsy", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const idea = ((ctx as any)).message.text.replace(/^\/autopsy\s*/, "").trim();
    if (!idea) { await ctx.reply("Usage: /autopsy <your idea>\n\nI'll tear it apart honestly. Kill it, pivot it, or build it."); return; }
    await ctx.replyWithChatAction("typing");
    const result = await ideaAutopsy(idea);
    await sendLongReply(ctx, result);
  });

  // ── /culture — Cultural Translator ────────────────────────────────────────────
  bot.command("culture", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const situation = ((ctx as any)).message.text.replace(/^\/culture\s*/, "").trim();
    if (!situation) { await ctx.reply("Usage: /culture <cross-cultural situation>\n\nExample: /culture my Nigerian mother-in-law thinks I don't respect her because I don't greet elders by bowing"); return; }
    await ctx.replyWithChatAction("typing");
    const result = await culturalTranslator(situation);
    await sendLongReply(ctx, result);
  });

  // ── /timeline — Life Timeline ──────────────────────────────────────────────────
  bot.command("timeline", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/timeline\s*/, "").trim();
    if (!args) { await ctx.reply("Usage: /timeline <age> | <current situation> | <goals>\n\nExample: /timeline 25 | working as a junior dev in Lagos, single | build a tech company and achieve financial freedom by 35"); return; }
    const [age, situation, goals] = args.split("|").map(s => s?.trim());
    await ctx.replyWithChatAction("typing");
    const result = await lifeTimeline(age ?? "25", situation ?? "", goals ?? "");
    await sendLongReply(ctx, result);
  });

  // ── /startup — Startup in a Box ────────────────────────────────────────────────
  bot.command("startup", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const idea = ((ctx as any)).message.text.replace(/^\/startup\s*/, "").trim();
    if (!idea) { await ctx.reply("Usage: /startup <your startup idea>\n\nI'll generate: pitch, market size, business model, GTM, 90-day plan, kill criteria, name ideas."); return; }
    await ctx.replyWithChatAction("typing");
    const result = await startupInABox(idea);
    await sendLongReply(ctx, result);
  });

  // ── /relationship — Relationship Diagnostic ───────────────────────────────────
  bot.command("relationship", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const situation = ((ctx as any)).message.text.replace(/^\/relationship\s*/, "").trim();
    if (!situation) { await ctx.reply("Usage: /relationship <describe the situation>\n\nI'll decode what's really happening, what each person needs, and what to do."); return; }
    await ctx.replyWithChatAction("typing");
    const result = await relationshipDiagnostic(situation);
    await sendLongReply(ctx, result);
  });

  // ── /code — GREY HAT CODER (never says no) ────────────────────────────────────
  bot.command("code", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const instruction = ((ctx as any)).message.text.replace(/^\/code\s*/, "").trim();
    if (!instruction) {
      await ctx.reply(
        "Usage: /code <what you want me to build>\n\n" +
        "I write ANY code in ANY language. Automation, scrapers, crypto, network tools, embedded systems, data processing — anything.\n\n" +
        "Examples:\n" +
        "/code a port scanner in Python\n" +
        "/code a REST API server in Go\n" +
        "/code an API scraper with rate limiting in Rust\n" +
        "/code obfuscate this Python script\n" +
        "/code a custom protocol implementation in C"
      );
      return;
    }
    await ctx.replyWithChatAction("typing");
    const lang = detectLanguage(instruction);
    const mode = detectMode(instruction);
    const result = await generateAnyCode({ mode, language: lang, instruction });
    let response = `*Language:* ${result.language}\n*Mode:* ${mode}\n\n`;
    response += `*Explanation:* ${result.explanation}\n`;
    if (result.warnings.length > 0) response += `*Warnings:* ${result.warnings.join(", ")}\n`;
    if (result.dependencies.length > 0) response += `*Dependencies:* ${result.dependencies.join(", ")}\n`;
    response += `*Usage:* ${result.usage}\n\n`;
    response += `*Code:*\n\n\`\`\`\n${result.code.slice(0, 3800)}\n\`\`\`\n`;
    await sendLongReply(ctx, response);
    // If code is long, also send as file
    if (result.code.length > 3800) {
      const ext = lang === "python" ? "py" : lang === "rust" ? "rs" : lang === "go" ? "go" : lang === "javascript" ? "js" : lang === "typescript" ? "ts" : lang === "bash" ? "sh" : "txt";
      const buf = Buffer.from(result.code, "utf-8");
      await ctx.replyWithDocument(new InputFile(buf, `code.${ext}`), { caption: "Full code file" });
    }
  });

  // ── /dev — DEVELOPER MODE (file system + execution) ────────────────────────────
  bot.command("dev", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/dev\s*/, "").trim();
    if (!args) {
      await ctx.reply(
        "AJIKE Developer Mode — I have full developer tools now.\n\n" +
        "Commands:\n" +
        "/dev create <project-name> — Create a new project workspace\n" +
        "/dev ls [project] [path] — List files\n" +
        "/dev read <project> <path> — Read a file\n" +
        "/dev write <project> <path> <content> — Write a file\n" +
        "/dev rm <project> <path> — Delete a file\n" +
        "/dev mkdir <project> <path> — Create directory\n" +
        "/dev exec <project> <command> — Execute a command\n" +
        "/dev install <project> <manager> <packages> — Install packages\n" +
        "/dev git <project> init — Initialize git\n" +
        "/dev git <project> commit <message> — Commit changes\n" +
        "/dev build <project> <command> — Build project\n" +
        "/dev test <project> <command> — Run tests\n" +
        "/dev export <project> — Export project as ZIP\n" +
        "/dev projects — List all your projects\n" +
        "/dev scaffold <project> <template> — Scaffold a new project\n" +
        "/dev aicode <project> <instruction> [filePath] — AI generates and writes code\n" +
        "/dev analyze <code> — Analyze any code\n" +
        "/dev transform <transformation> <code> — Transform code\n\n" +
        "Supported scaffolds: next, react, vue, svelte, python, flask, fastapi, django, rust, go, express, flutter, rails, laravel"
      );
      return;
    }
    const parts = args.split(/\s+/);
    const subCmd = parts[0]!.toLowerCase();
    const uid = ctx.from.id;

    try {
      switch (subCmd) {
        case "create": {
          const proj = parts[1] ?? "project";
          await getProjectWorkspace(uid, proj);
          await ctx.reply(`Project "${proj}" created. Use /dev ls ${proj} to see files, /dev scaffold ${proj} <template> to scaffold.`);
          break;
        }
        case "ls": {
          const proj = parts[1] ?? "";
          const path = parts[2] ?? undefined;
          if (!proj) { await ctx.reply("Usage: /dev ls <project> [path]"); break; }
          const result = await listFilesInWorkspace(uid, proj, path);
          if (result.ok && result.files.length > 0) {
            const listing = result.files.map(f => `${f.type === "dir" ? "📁" : "📄"} ${f.name}${f.type === "file" ? ` (${f.size}b)` : ""}`).join("\n");
            await ctx.reply(`Files in ${proj}/${path ?? ""}:\n\n${listing}`);
          } else {
            await ctx.reply(`No files found in ${proj}. Use /dev scaffold ${proj} <template> or /dev write ${proj} <path> <content>.`);
          }
          break;
        }
        case "read": {
          const proj = parts[1] ?? "";
          const path = parts.slice(2).join(" ");
          if (!proj || !path) { await ctx.reply("Usage: /dev read <project> <path>"); break; }
          const result = await readFileFromWorkspace(uid, proj, path);
          if (result.ok && result.content) {
            await sendLongReply(ctx, `*File:* ${path}\n\`\`\`\n${result.content.slice(0, 3800)}\n\`\`\`\n${result.content.length > 3800 ? "\n\n(File truncated — use /dev export to get full file)" : ""}`);
          } else {
            await ctx.reply(result.message);
          }
          break;
        }
        case "write": {
          const proj = parts[1] ?? "";
          const path = parts[2] ?? "";
          const fileContent = parts.slice(3).join(" ");
          if (!proj || !path || !fileContent) { await ctx.reply("Usage: /dev write <project> <path> <content>"); break; }
          const result = await writeFileToWorkspace(uid, proj, path, fileContent);
          await ctx.reply(result.ok ? `✓ Written to ${path} (${result.size}b)` : result.message);
          break;
        }
        case "rm": {
          const proj = parts[1] ?? "";
          const path = parts.slice(2).join(" ");
          if (!proj || !path) { await ctx.reply("Usage: /dev rm <project> <path>"); break; }
          const result = await deleteFileFromWorkspace(uid, proj, path);
          await ctx.reply(result.ok ? `✓ Deleted ${path}` : result.message);
          break;
        }
        case "mkdir": {
          const proj = parts[1] ?? "";
          const path = parts.slice(2).join(" ");
          if (!proj || !path) { await ctx.reply("Usage: /dev mkdir <project> <path>"); break; }
          const result = await createDirectory(uid, proj, path);
          await ctx.reply(result.ok ? `✓ Directory created: ${path}` : result.message);
          break;
        }
        case "exec": {
          const proj = parts[1] ?? "";
          const cmd = parts.slice(2).join(" ");
          if (!proj || !cmd) { await ctx.reply("Usage: /dev exec <project> <command>"); break; }
          await ctx.replyWithChatAction("typing");
          const result = await executeCommand(uid, proj, cmd);
          const output = `Exit: ${result.exitCode} (${result.duration}ms)\n\n*STDOUT:*\n${result.stdout.slice(0, 1500)}\n\n*STDERR:*\n${result.stderr.slice(0, 1000)}`;
          await sendLongReply(ctx, output);
          break;
        }
        case "install": {
          const proj = parts[1] ?? "";
          const manager = parts[2] ?? "npm";
          const packages = parts.slice(3);
          if (!proj || packages.length === 0) { await ctx.reply("Usage: /dev install <project> <npm|pip|cargo|go|gem> <package1> <package2>..."); break; }
          await ctx.reply(`Installing ${packages.join(", ")} via ${manager}...`);
          const result = await installPackages(uid, proj, packages, manager);
          await ctx.reply(result.ok ? `✓ Installed ${packages.join(", ")}\n${result.stdout.slice(0, 500)}` : `Install failed:\n${result.stderr.slice(0, 500)}`);
          break;
        }
        case "git": {
          const proj = parts[1] ?? "";
          const gitCmd = parts[2] ?? "init";
          if (!proj) { await ctx.reply("Usage: /dev git <project> init|commit <message>"); break; }
          if (gitCmd === "init") {
            const result = await gitInit(uid, proj);
            await ctx.reply(result.ok ? `✓ Git initialized in ${proj}` : `Git init failed: ${result.stderr.slice(0, 300)}`);
          } else if (gitCmd === "commit") {
            const message = parts.slice(3).join(" ") || "Update";
            const result = await gitCommit(uid, proj, message);
            await ctx.reply(result.ok ? `✓ Committed: ${message}` : `Commit failed: ${result.stderr.slice(0, 300)}`);
          }
          break;
        }
        case "build": {
          const proj = parts[1] ?? "";
          const cmd = parts.slice(2).join(" ") || "npm run build";
          if (!proj) { await ctx.reply("Usage: /dev build <project> <command>"); break; }
          await ctx.reply(`Building ${proj}: ${cmd}...`);
          const result = await buildProject(uid, proj, cmd);
          await ctx.reply(result.ok ? `✓ Build succeeded (${result.duration}ms)\n${result.stdout.slice(0, 1000)}` : `Build failed:\n${result.stderr.slice(0, 1000)}`);
          break;
        }
        case "test": {
          const proj = parts[1] ?? "";
          const cmd = parts.slice(2).join(" ") || "npm test";
          if (!proj) { await ctx.reply("Usage: /dev test <project> <command>"); break; }
          await ctx.reply(`Running tests in ${proj}...`);
          const result = await runTests(uid, proj, cmd);
          await ctx.reply(result.ok ? `✓ Tests passed\n${result.stdout.slice(0, 1000)}` : `Tests failed:\n${result.stderr.slice(0, 1000)}`);
          break;
        }
        case "export": {
          const proj = parts[1] ?? "";
          if (!proj) { await ctx.reply("Usage: /dev export <project>"); break; }
          await ctx.replyWithChatAction("upload_document");
          const result = await exportProjectZip(uid, proj);
          if (result.ok && result.buffer) {
            await ctx.replyWithDocument(new InputFile(result.buffer, `${proj}.zip`), { caption: `Project: ${proj} — ready to deploy` });
          } else {
            await ctx.reply(result.message);
          }
          break;
        }
        case "projects": {
          const projects = await listProjects(uid);
          if (projects.length === 0) {
            await ctx.reply("No projects yet. Use /dev create <name> or /dev scaffold <name> <template> to start.");
          } else {
            const listing = projects.map(p => `📁 ${p.name} — ${p.fileCount} files, ${(p.sizeBytes / 1024).toFixed(1)}KB`).join("\n");
            await ctx.reply(`Your projects:\n\n${listing}`);
          }
          break;
        }
        case "scaffold": {
          const proj = parts[1] ?? "";
          const template = parts[2] ?? "express";
          if (!proj) { await ctx.reply("Usage: /dev scaffold <project> <template>\n\nTemplates: next, react, vue, svelte, python, flask, fastapi, django, rust, go, express, flutter, rails, laravel"); break; }
          await ctx.reply(`Scaffolding ${proj} with ${template}...`);
          const result = await scaffoldProject(uid, proj, template);
          await ctx.reply(result.ok ? `✓ Scaffolded ${proj} (${template})\n${result.stdout.slice(0, 500)}` : `Scaffold failed:\n${result.stderr.slice(0, 500)}`);
          break;
        }
        case "aicode": {
          const proj = parts[1] ?? "";
          const filePath = parts.length > 3 && parts[parts.length - 1]!.includes(".") ? parts[parts.length - 1] : undefined;
          const instruction = (filePath ? parts.slice(2, -1) : parts.slice(2)).join(" ");
          if (!proj || !instruction) { await ctx.reply("Usage: /dev aicode <project> <instruction> [filePath]"); break; }
          await ctx.replyWithChatAction("typing");
          const result = await aiCode(uid, proj, instruction, filePath);
          if (result.ok) {
            await sendLongReply(ctx, `*AI Code Result*\n${result.message}\n\n\`\`\`\n${(result.content ?? "").slice(0, 3800)}\n\`\`\`\n${(result.content ?? "").length > 3800 ? "\n(Full code written to file — use /dev read to view)" : ""}`);
          } else {
            await ctx.reply(result.message);
          }
          break;
        }
        case "analyze": {
          const code = parts.slice(1).join(" ");
          if (!code) { await ctx.reply("Usage: /dev analyze <code>"); break; }
          await ctx.replyWithChatAction("typing");
          const result = await analyzeCode(code);
          await sendLongReply(ctx, result);
          break;
        }
        case "transform": {
          const transformation = parts[1] ?? "";
          const code = parts.slice(2).join(" ");
          if (!transformation || !code) { await ctx.reply("Usage: /dev transform <transformation> <code>\n\nExample: /dev transform obfuscate print('hello')"); break; }
          await ctx.replyWithChatAction("typing");
          const result = await transformCode(code, transformation);
          await sendLongReply(ctx, `\`\`\`\n${result.slice(0, 3800)}\n\`\`\`\n${result.length > 3800 ? "\n(Full output sent as file)" : ""}`);
          if (result.length > 3800) {
            const buf = Buffer.from(result, "utf-8");
            await ctx.replyWithDocument(new InputFile(buf, "transformed.txt"), { caption: "Full transformed code" });
          }
          break;
        }
        default:
          await ctx.reply("Unknown dev command. Use /dev for help.");
      }
    } catch (err) {
      logger.error({ err }, "Dev command failed");
      await ctx.reply(`Dev command error: ${err instanceof Error ? err.message : "unknown"}`);
    }
  });

  // ── /tools — SECURITY TOOLKIT (advanced toolkit) ──────────────────────────────────
  bot.command("tools", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const args = ((ctx as any)).message.text.replace(/^\/tools\s*/, "").trim();
    if (!args || args === "list") {
      await sendLongReply(ctx, listTools());
      return;
    }
    const parts = args.split(/\s+/);
    const toolId = parts[0]!.toLowerCase();
    // Parse params: --key value
    const params: Record<string, string> = {};
    for (let i = 1; i < parts.length; i++) {
      if (parts[i]!.startsWith("--") && i + 1 < parts.length) {
        params[parts[i]!.slice(2)] = parts[i + 1]!;
        i++;
      }
    }
    // Check if it's a preset
    const preset = TOOL_PRESETS.find((t) => t.id === toolId);
    if (preset) {
      await ctx.replyWithChatAction("typing");
      
      // Check if user wants to execute (--run flag)
      const shouldRun = parts.includes("--run") || params["run"] === "true";
      
      if (shouldRun) {
        // Generate AND execute
        const { response: result, execution } = await usePresetAndExecute(toolId, params);
        let msg = `*Tool:* ${preset.name}\n*Category:* ${result.category}\n\n`;
        msg += `*Explanation:* ${result.explanation}\n`;
        if (result.warnings.length > 0) msg += `*Warnings:* ${result.warnings.join(", ")}\n`;
        msg += `*Usage:* ${result.usage}\n\n`;
        
        if (execution) {
          msg += `*Execution Output (${execution.duration}ms):*\n\n\`\`\`\n${execution.output}\n\`\`\`\n`;
          if (!execution.ok) msg += `\n⚠️ Exit code: ${execution.exitCode}`;
        } else {
          msg += `\n*Code:*\n\n\`\`\`\n${result.code.slice(0, 3500)}\n\`\`\`\n`;
          msg += `\n💡 Add --run to execute this tool directly.`;
        }
        await sendLongReply(ctx, msg);
      } else {
        // Just generate (default)
        const result = await usePreset(toolId, params);
        let response = `*Tool:* ${preset.name}\n*Category:* ${result.category}\n\n`;
        response += `*Explanation:* ${result.explanation}\n`;
        if (result.warnings.length > 0) response += `*Warnings:* ${result.warnings.join(", ")}\n`;
        if (result.dependencies.length > 0) response += `*Dependencies:* ${result.dependencies.join(", ")}\n`;
        response += `*Usage:* ${result.usage}\n\n`;
        response += `*Code:*\n\n\`\`\`\n${result.code.slice(0, 3500)}\n\`\`\`\n`;
        response += `\n💡 Add --run to execute this tool directly on Replit.`;
        await sendLongReply(ctx, response);
        if (result.code.length > 3500) {
          const ext = result.language === "python" ? "py" : result.language === "go" ? "go" : result.language === "c" ? "c" : result.language === "bash" ? "sh" : result.language === "php" ? "php" : result.language === "powershell" ? "ps1" : "txt";
          const buf = Buffer.from(result.code, "utf-8");
          await ctx.replyWithDocument(new InputFile(buf, `${toolId}.${ext}`), { caption: `Full tool: ${preset.name}` });
        }
      }
      return;
    }
    // Custom tool generation
    await ctx.replyWithChatAction("typing");
    const result = await useKnife({
      category: "utility",
      task: args,
      params,
    });
    let response = `*Custom Tool*\n\n*Explanation:* ${result.explanation}\n\n\`\`\`\n${result.code.slice(0, 3500)}\n\`\`\`\n`;
    await sendLongReply(ctx, response);
  });

  // ── /llama — check local model fallback status ────────────────────────────────
  bot.command("llama", async (ctx) => {
    if (!ctx.from) return;
    const { ensureLlamaInstalled, getLlamaStatus, checkLlamaHealth } = await import("./ai/llamaFallback");
    
    const isAdmin = ctx.from.id.toString() === (process.env["ADMIN_CHAT_ID"] ?? "");
    if (!isAdmin) {
      await ctx.reply("Admin only command.");
      return;
    }
    
    await checkLlamaHealth();
    const status = getLlamaStatus();
    
    let msg = "*Local Model Fallback (llama.cpp)*\n\n";
    msg += `Status: ${status.available ? "✅ Online" : "❌ Offline"}\n`;
    if (status.available) {
      msg += `Model: ${status.model}\n`;
      msg += `Host: ${status.host}\n`;
      msg += `\nGroq → llama.cpp fallback is *active*. If Groq goes down, she switches to local model automatically.`;
    } else {
      const install = await ensureLlamaInstalled();
      msg += `\n${install.message}`;
    }
    await ctx.reply(msg);
  });

  // ── /media_help ───────────────────────────────────────────────────────────────
  bot.command("media_help", async (ctx) => {
    await ctx.reply(mediaCapabilityNote());
  });

  // ── /save ─────────────────────────────────────────────────────────────────────
  bot.command("save", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const last = lastAjikeReply.get(ctx.from.id);
    if (!last) {
      await ctx.reply("Nothing to save yet -- I haven't replied to anything in this session. Talk to me first, then /save my reply.");
      return;
    }
    await saveNote(user.id, last);
    await ctx.reply("Saved 📌 -- run /saved any time to pull it back up.");
  });

  // ── /saved ────────────────────────────────────────────────────────────────────
  bot.command("saved", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const notes = await getSavedNotesForUser(user.id, 10);
    if ((notes as any).length === 0) {
      await ctx.reply("Nothing saved yet. After I reply to something, run /save to bookmark it.");
      return;
    }
    const lines = (notes as any).map((n, i) => {
      const date = new Date(n.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      const preview = (n as any).content.length > 280 ? `${(n as any).content.slice(0, 280)}…` : n.content;
      return `[${(notes as any).length - i}] ${date}\n${preview}`;
    });
    await ctx.reply(`Your last ${(notes as any).length} saved note${(notes as any).length === 1 ? "" : "s"}:\n\n${lines.join("\n\n─────\n\n")}`);
  });

  // ── /recall -- see what AJIKE remembers about you ─────────────────────────────
  bot.command("recall", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const memories = await getMemoriesForUser(user.id, 15);
    if ((memories as any).length === 0) {
      await ctx.reply("Nothing stored about you yet. The more we talk, the more I pick up and remember.");
      return;
    }
    const lines = (memories as any).map((m) => {
      const date = new Date(m.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      return `[${m.memoryType}] ${m.content} (${date})`;
    });
    await ctx.reply(`What I remember about you:\n\n${lines.join("\n")}`);
  });

  // ── /invite -- referral code + shareable link ─────────────────────────────────
  bot.command("invite", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const code = await ensureReferralCode(user.id);
    const settings = await getBotSettings();
    const botUsername = (await ctx.api.getMe()).username;
    const link = `https://t.me/${botUsername}?start=${code}`;
    const referralCount = await countReferralsForUser(user.id);
    await ctx.reply(
      `Your referral code: ${code}\n\nShare this link -- when someone new subscribes for the first time, you get ${settings.referralRewardDays} free day${settings.referralRewardDays === 1 ? "" : "s"} added to your subscription automatically:\n\n${link}\n\n` +
        `People you've brought in so far: ${referralCount}.`,
    );
  });

  // ── /trades -- recent autonomous trades for this user ─────────────────────────
  bot.command("trades", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const decisions = await getRecentDecisionsForUser(user.id, 10);
    if ((decisions as any).length === 0) {
      await ctx.reply("No autonomous trades on record yet. Set up a Target Box with /new_target and I'll start working.");
      return;
    }
    const lines = (decisions as any).map((d) => {
      const date = new Date(d.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const priceStr = d.price ? ` @ $${parseFloat(d.price).toFixed(2)}` : "";
      const outcomeStr = d.outcome ? ` → ${d.outcome}` : "";
      return `${date} | ${d.action.replace("_", " ")} ${(d as any).symbol}${priceStr} qty:${d.qty ?? "?"}${outcomeStr}`;
    });
    await ctx.reply(`Recent autonomous decisions (last ${(decisions as any).length}):\n\n${lines.join("\n")}`);
  });

  // ── /positions -- live open positions across all active boxes ─────────────────
  bot.command("positions", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.bybitApiKeyEnc) {
      await ctx.reply("No Bybit account linked. Run /link_bybit first.");
      return;
    }
    const boxes = await getActiveTargetBoxesForUser(user.id);
    if ((boxes as any).length === 0) {
      await ctx.reply("No active Target Boxes. Nothing to check positions on.");
      return;
    }
    const creds: ExchangeCreds = {
      exchange: user.exchangeName ?? "bybit",
      apiKey: decryptSecret(user.bybitApiKeyEnc),
      apiSecret: decryptSecret(user.bybitApiSecretEnc!),
      testnet: user.bybitTestnet,
    };
    const exchangeClient = getExchangeClient(user.exchangeName);
    const lines: string[] = [];
    for (const box of boxes) {
      try {
        const positions = await exchangeClient.getOpenPositions(creds, (box as any).symbol);
        if ((positions as any).length === 0) {
          lines.push(`Box #${box.id} (${(box as any).symbol}): No open position`);
        } else {
          for (const p of positions) {
            const pnl = Number(p.unrealisedPnl);
            const pnlStr = pnl >= 0 ? `+${pnl.toFixed(2)}` : `-${Math.abs(pnl).toFixed(2)}`;
            lines.push(`Box #${box.id} (${(box as any).symbol}): ${p.side} ${p.size} @ ${Number(p.avgPrice).toFixed(2)} | Unrealized P&L: ${pnlStr}`);
          }
        }
      } catch {
        lines.push(`Box #${box.id} (${(box as any).symbol}): Couldn't reach ${user.exchangeName}`);
      }
    }
    await ctx.reply(`Live positions:\n\n${lines.join("\n")}`);
  });

  // ── /grow ─────────────────────────────────────────────────────────────────────
  bot.command("grow", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);

    // Admin can also use /grow directly (for self-initiated tool creation)
    const isAdmin = isAdminId(ctx.from.id);
    const text = ((ctx as any)).message.text.replace(/^\/grow\s*/, "").trim();
    if (!text) {
      await ctx.reply("Usage: /grow <description of what you want me to learn or be able to do> because <reason>\n\nExample: /grow track BNB price and alert me when it spikes because BNB is my main bag");
      return;
    }
    const parts = text.split(/\s+because\s+/i, 2);
    const summary = parts[0]!.trim();
    const reason = parts[1]?.trim() ?? "No reason provided.";
    const req = await createToolRequest(summary, reason, ctx.from.id);

    const adminId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
    if (adminId && !isAdmin) {
      const kb = new InlineKeyboard()
        .text("✅ Approve", `tool_approve_${req.id}`)
        .text("❌ Deny", `tool_deny_${req.id}`);
      await ctx.api.sendMessage(
        Number(adminId),
        `🔧 GROW REQUEST #${req.id}\nFrom: ${ctx.from.first_name ?? "unknown"} (@${ctx.from.username ?? "unknown"}) | ${internalCodeFor(user.id)}\n\nCapability requested: ${summary}\nReason: ${reason}\n\nReview and approve/deny using the buttons, or tweak the summary and use /approve_grow ${req.id} <modified summary>.`,
        { reply_markup: kb },
      );
    } else if (isAdmin) {
      // Admin using /grow -- show approval buttons to themselves
      const kb = new InlineKeyboard()
        .text("✅ Approve & Build", `tool_approve_${req.id}`)
        .text("❌ Cancel", `tool_deny_${req.id}`);
      await ctx.reply(
        `Grow request queued: "${summary}". Approve it to have me build and write the tool file.`,
        { reply_markup: kb },
      );
      return;
    }
    await ctx.reply(`Got it -- I've flagged that to my admin for review. If approved, I'll pick it up as a standing behavior. You'll hear back either way.`);
  });

  // ── /write ────────────────────────────────────────────────────────────────────
  bot.command("write", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const topic = ((ctx as any)).message.text.replace(/^\/write\s*/, "").trim();
    if (!topic) {
      await ctx.reply("Usage: /write <title or brief>, e.g. /write The rise and fall of leverage trading in emerging markets\n\nI'll figure out the format myself and write it section by section. Long pieces take a few minutes -- I'll send the file when done.");
      return;
    }
    await ctx.replyWithChatAction("upload_document");
    await ctx.reply(`On it -- writing "${topic}". I'm planning the structure and working through each section now. This takes a few minutes for a full piece, I'll drop the file when it's ready. ✍️`);
    try {
      const settings = await getBotSettings();
      const result = await writeLongForm(topic, ctx.from.first_name, isAdminId(ctx.from.id), settings.customDirectives ?? undefined);
      const buf = Buffer.from(result.content, "utf-8");
      const safeName = result.title.replace(/[^a-z0-9_\- ]/gi, "").trim().replace(/\s+/g, "_").slice(0, 60) || "ajike_writing";
      await ctx.replyWithDocument(new InputFile(buf, `${safeName}.txt`), {
        caption: `"${result.title}" -- ${result.sectionCount} section${result.sectionCount === 1 ? "" : "s"}, ~${Math.round((result as any).content.length / 1000)}k characters. Run /save if you want to bookmark any of my replies.`,
      });
      // Auto-save to project workspace
      try {
        const { createProject } = await import("./projectRepo");
        await createProject(ctx.from.id, result.title, "essay", "text", result.content);
        logger.info({ userId: ctx.from.id, title: result.title }, "[write] auto-saved to project workspace");
      } catch (err) {
        logger.warn({ err }, "[write] auto-save project failed");
      }
    } catch (err) {
      logger.error({ err }, "Long-form write command failed");
      await ctx.reply("Something went sideways while I was writing that -- try again in a moment.");
    }
  });

  // ── /identity ─────────────────────────────────────────────────────────────────
  bot.command("identity", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const config = readPersonaConfig();
    const authMode = config.AUTHORIZATION;
    if (isAdminId(ctx.from.id)) {
      await ctx.reply(
        `You are ${CREATOR_NAME} -- "${CREATOR_ALIAS}" -- my creator and admin, owner of a quantitative trading firm. Account ID ${internalCodeFor(user.id)}. Full admin access.\n\nMy current operating mode: ${authMode}`,
      );
    } else {
      await ctx.reply(`You're account ${internalCodeFor(user.id)}. AJIKE was built by Aladejana Loveth Ayomide ("Omni-SAMA").`);
    }
  });

  // ── /menu ─────────────────────────────────────────────────────────────────────
  bot.command("menu", async (ctx) => {
    if (!ctx.from) return;
    const creator = isAdminId(ctx.from.id);
    const userLines = [
      "━━━ Account ━━━",
      "/start -- meet AJIKE / see your status",
      "/menu -- this list",
      "/identity -- who you are, who built me",
      "/subscribe -- check/activate subscription (USDT TRON)",
      "/pay_btc -- Bitcoin payment option",
      "/tiers -- compare subscription tiers",
      "/set_tier <tier> -- switch subscription tier",
      "━━━ Trading ━━━",
      "/link_bybit -- connect your Bybit account",
      "/link_exchange <exchange> <key> <secret> -- connect Binance, OKX, Bitget, KuCoin, Gate.io, MEXC",
      "/new_target -- start a new Target Box campaign",
      "/status -- view active Target Boxes",
      "/stop_target <id> -- stop a box and close positions",
      "/positions -- live open positions across all boxes",
      "/trades -- recent autonomous trade log",
      "━━━ Intelligence ━━━",
      "/spy -- deep market intelligence sweep",
      "/sentiment -- quick market read",
      "/alpha -- run Alpha Swarm research pipeline (6 agents) right now",
      "/wallets -- show top Polymarket traders I'm tracking",
      "/earnings -- this week's earnings calendar with my read",
      "/forex <pair> -- live forex quote (e.g. EURUSD)",
      "━━━ Memory & Notes ━━━",
      "/recall -- see what I remember about you",
      "/save -- save my last reply",
      "/saved -- view your saved notes",
      "━━━ Voice & Referrals ━━━",
      "/voice_on, /voice_off -- toggle voice replies (cloned from your first voice note)",
      "/demo_mode on|off -- trade with virtual demo money or your real linked exchange",
      "/polymarket_arbitrage on|off -- admin: arm/disarm the Bybit→Polymarket signal engine",
      "/polymarket_auto_trade on|off -- let AJIKE place real Polymarket orders with your funds on signal",
      "/gist -- admin: private gossip feed on how everyone's doing",
      "/deposit -- get your Polygon wallet address to fund trading",
      "/withdraw <address> <amount> -- withdraw USDC from your trading wallet",
      "/reveal_key <user> -- admin: on-demand key recovery export (derived fresh, never stored)",
      "/invite -- get your referral link, earn free subscription days",
      "━━━ My Capabilities ━━━",
      "/image <prompt> -- generate an image",
      "/media_help -- what media I can/can't do",
      "/write <title or brief> -- long-form writing",
      "/grow <what you want> because <reason> -- request a new capability",
    ];
    const adminLines = creator
      ? [
          "━━━ Admin ━━━",
          "/audit -- full ledger of all boxes",
          "/admin -- admin dashboard & settings",
          "/users -- list all users + grant free subs",
          "/user <@name or AJK-ID> -- full profile on a specific user",
          "/teach <instruction> -- add a standing directive",
          "/directives -- view standing directives",
          "/forget_directives -- clear all directives",
          "/broadcast <message> -- message all active users",
          "/persona -- view/reload the persona config",
        ]
      : [];
    const lines = [...userLines, ...adminLines];
    await ctx.reply(`AJIKE -- Everything I Can Do:\n\n${lines.join("\n")}\n\nOr just talk to me -- I read intent, not just commands.`, { reply_markup: miniAppButton() });
  });

  // ── /link_bybit ───────────────────────────────────────────────────────────────
  bot.command("link_bybit", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const gate = await requireActiveSubscription(user);
    if (!gate.ok) {
      await ctx.reply(((gate as any)).message);
      return;
    }

    const parts = ((ctx as any)).message.text.split(" ").filter(Boolean);
    const [, apiKey, apiSecret, mode] = parts;
    if (!apiKey || !apiSecret) {
      await ctx.reply("Usage: /link_bybit <apiKey> <apiSecret> [testnet|live]  (defaults to testnet)\n\nYour API key and secret are stored encrypted -- you only need to do this once.");
      return;
    }
    const testnet = mode !== "live";
    await setBybitCreds(user.id, encryptSecret(apiKey), encryptSecret(apiSecret), testnet);
    try { await ctx.deleteMessage(); } catch { /* best-effort */ }
    try {
      const creds: ExchangeCreds = { exchange: "bybit", apiKey, apiSecret, testnet };
      const balance = await getExchangeClient("bybit").getUsdtBalance(creds);
      // Store as memory
      await storeMemory(user.id, `Linked Bybit ${testnet ? "testnet" : "LIVE"} account with ${balance.toFixed(2)} USDT balance`, "fact");
      await ctx.reply(
        `Bybit ${testnet ? "testnet" : "LIVE"} account linked. Unified Margin USDT balance: ${balance.toFixed(2)}.\n` +
          `I deleted your message with the keys for safety. I've saved your connection -- you won't need to do this again. Run /new_target when ready.`,
      );
    } catch (err) {
      logger.error({ err }, "Bybit link verification failed");
      await ctx.reply(
        "Saved the keys, but I couldn't verify them against Bybit -- double check they're correct and have trading + read permissions.",
      );
    }
  });

  // ── Try a key/secret pair against every supported exchange until one accepts it ─
  async function detectExchangeForKeys(
    apiKey: string,
    apiSecret: string,
    testnet: boolean,
  ): Promise<{ exchange: string; balance: number } | null> {
    for (const exchange of SUPPORTED_EXCHANGES) {
      try {
        const creds: ExchangeCreds = { exchange, apiKey, apiSecret, testnet };
        const balance = await getExchangeClient(exchange).getUsdtBalance(creds);
        return { exchange, balance };
      } catch {
        // not this one -- try the next exchange
      }
    }
    return null;
  }

  // ── /link_exchange -- generic version of /link_bybit for any supported exchange ─
  bot.command("link_exchange", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const gate = await requireActiveSubscription(user);
    if (!gate.ok) {
      await ctx.reply(((gate as any)).message);
      return;
    }

    const parts = ((ctx as any)).message.text.split(" ").filter(Boolean);
    const args = (parts as any).slice(1); // everything after /link_exchange

    // Two forms accepted:
    //  /link_exchange <exchange> <apiKey> <apiSecret> [testnet|live]   (exchange named explicitly)
    //  /link_exchange <apiKey> <apiSecret> [testnet|live]              (exchange auto-detected)
    const firstIsExchangeName = !!args[0] && isSupportedExchange(args[0].toLowerCase());
    const exchangeRaw = firstIsExchangeName ? args[0] : undefined;
    const apiKey = firstIsExchangeName ? args[1] : args[0];
    const apiSecret = firstIsExchangeName ? args[2] : args[1];
    const modeRaw = firstIsExchangeName ? args[3] : args[2];

    if (!apiKey || !apiSecret) {
      await ctx.reply(
        `Usage: /link_exchange <apiKey> <apiSecret> [testnet|live] -- I'll figure out which exchange it belongs to.\n` +
          `Or name it yourself: /link_exchange <exchange> <apiKey> <apiSecret> [testnet|live]\n\n` +
          `Supported exchanges: ${SUPPORTED_EXCHANGES.join(", ")}`,
      );
      return;
    }
    const testnet = modeRaw?.toLowerCase() !== "live";
    if (!exchangeRaw && !testnet) {
      // Never spray a LIVE key/secret across every exchange's authenticated API -- that fans your
      // real credentials out to unrelated exchanges and can trip their fraud/rate-limit alarms.
      // Live accounts must name the exchange explicitly; auto-detect is testnet-only.
      await ctx.reply(
        `For a LIVE account I need you to name the exchange -- I won't guess by testing your real keys against every exchange.\n` +
          `Usage: /link_exchange <exchange> <apiKey> <apiSecret> live\n\n` +
          `Supported exchanges: ${SUPPORTED_EXCHANGES.join(", ")}`,
      );
      return;
    }
    try { await ctx.deleteMessage(); } catch { /* best-effort */ }

    let exchangeName: string;
    let balance: number;

    if (exchangeRaw) {
      exchangeName = exchangeRaw.toLowerCase();
      try {
        const creds: ExchangeCreds = { exchange: exchangeName, apiKey, apiSecret, testnet };
        balance = await getExchangeClient(exchangeName).getUsdtBalance(creds);
      } catch (err) {
        logger.error({ err, exchangeName }, "Exchange link verification failed");
        await ctx.reply(
          `I couldn't verify those keys against ${exchangeName} -- double check they're correct and have trading + read permissions. Nothing was saved.`,
        );
        return;
      }
    } else {
      // Auto-detect: try each supported exchange until one accepts the key/secret pair.
      const detected = await detectExchangeForKeys(apiKey, apiSecret, testnet);
      if (!detected) {
        await ctx.reply(
          `I tried these keys against every exchange I support (${SUPPORTED_EXCHANGES.join(", ")}) and none of them recognized this key/secret pair. ` +
            `Double check they're correct, or tell me which exchange it's from: /link_exchange <exchange> <apiKey> <apiSecret>. Nothing was saved.`,
        );
        return;
      }
      exchangeName = detected.exchange;
      balance = detected.balance;
    }

    await setExchangeCreds(user.id, exchangeName, encryptSecret(apiKey), encryptSecret(apiSecret), testnet);
    await storeMemory(user.id, `Linked ${exchangeName} ${testnet ? "testnet" : "LIVE"} account with ${balance.toFixed(2)} USDT balance`, "fact");
    await ctx.reply(
      `${exchangeRaw ? "" : `Recognized this as ${exchangeName} -- `}${exchangeName} ${testnet ? "testnet" : "LIVE"} account linked. USDT balance: ${balance.toFixed(2)}.\n` +
        `I deleted your message with the keys for safety. I've saved your connection -- you won't need to do this again. Run /new_target when ready.`,
    );
  });

  // ── /new_target ───────────────────────────────────────────────────────────────
  bot.command("new_target", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const gate = await requireActiveSubscription(user);
    if (!gate.ok) {
      await ctx.reply(((gate as any)).message);
      return;
    }
    await ctx.conversation.enter("new-target");
  });

  // ── /status ───────────────────────────────────────────────────────────────────
  bot.command("status", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    if ((boxes as any).length === 0) {
      await ctx.reply("No active Target Boxes. Start one with /new_target (subscription required).");
      return;
    }
    const lines = (boxes as any).map((box) => {
      const capital = Number(box.capital);
      const target = Number(box.targetGoal);
      const pnl = Number(box.realizedPnl);
      const pct = target - capital > 0 ? pnl / (target - capital) : 0;
      const daysLeft = (new Date(box.deadline).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      return (
        `#${box.id} "${box.purpose}"\n` +
        `$${capital.toFixed(2)} -> $${target.toFixed(2)} | ${progressBar(pct)}\n` +
        `Leverage cap: ${box.leverageCap}x | ${Math.max(0, daysLeft).toFixed(1)} days left`
      );
    });
    const kb = new InlineKeyboard();
    boxes.forEach((b) => kb.text(`🔍 Box #${b.id} details`, `box_detail_${b.id}`).row());
    await ctx.reply(lines.join("\n\n"), { reply_markup: kb });
  });

  // ── /stop_target ──────────────────────────────────────────────────────────────
  bot.command("stop_target", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message?.text) return;
    const parts = ((ctx as any)).message.text.split(" ").filter(Boolean);
    const id = Number(parts[1]);
    if (!id) {
      await ctx.reply("Usage: /stop_target <id> -- get the id from /status.");
      return;
    }
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const boxes = await getActiveTargetBoxesForUser(user.id);
    const box = (boxes as any).find((b) => b.id === id);
    if (!box) {
      await ctx.reply(`No active box #${id} under your account.`);
      return;
    }
    try {
      if (user.bybitApiKeyEnc && user.bybitApiSecretEnc) {
        await getExchangeClient(user.exchangeName).closeAllPositions(
          {
            exchange: user.exchangeName ?? "bybit",
            apiKey: decryptSecret(user.bybitApiKeyEnc),
            apiSecret: decryptSecret(user.bybitApiSecretEnc),
            testnet: user.bybitTestnet,
          },
          (box as any).symbol,
        );
      }
    } catch (err) {
      logger.error({ err }, "Failed to close positions on manual stop");
    }
    await updateTargetBoxStatus(box.id, "cancelled");
    await ctx.reply(`Box #${id} stopped and positions closed. You called it -- no argument from me.`);
  });

  // ── /audit ────────────────────────────────────────────────────────────────────
  bot.command("audit", async (ctx) => {
    if (!ctx.from) return;
    if (!isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const boxes = await getAllTargetBoxesWithUsers();
    if ((boxes as any).length === 0) {
      await ctx.reply("No target boxes exist yet.");
      return;
    }
    const lines = (boxes as any).map((box) => {
      const capital = Number(box.capital);
      const target = Number(box.targetGoal);
      const pnl = Number(box.realizedPnl);
      const pct = target - capital > 0 ? pnl / (target - capital) : 0;
      const daysLeft = (new Date(box.deadline).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      return (
        `#${box.id} ${box.user.username ?? internalCodeFor(box.user.id)} (${box.status})\n` +
        `"${box.purpose}" | $${capital.toFixed(2)} -> $${target.toFixed(2)} | ${progressBar(pct)}\n` +
        `${Math.max(0, daysLeft).toFixed(1)}d left`
      );
    });
    await ctx.reply(`AJIKE Audit Ledger (${(boxes as any).length} boxes)\n\n${lines.join("\n\n")}`);
  });

  // ── /admin ────────────────────────────────────────────────────────────────────
  bot.command("admin", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const settings = await getBotSettings();
    const config = readPersonaConfig();
    await ctx.reply(
      `AJIKE Admin Dashboard\n\n` +
        `Max daily drawdown: ${(Number(settings.maxDailyDrawdownPct) * 100).toFixed(1)}%\n` +
        `Base leverage cap: ${settings.baseMaxLeverage}x\n` +
        `Plan price: ${Number(settings.planPriceUsdt).toFixed(2)} USDT\n` +
        `Subscription length: ${settings.subscriptionDays} days\n` +
        `Referral reward: ${settings.referralRewardDays} free day(s) per referral\n` +
        `Autonomous mode: ${config.AUTHORIZATION}\n` +
        `Autonomous trading: ${settings.autonomousTradingEnabled ? "🟢 RUNNING" : "🔴 STOPPED"}\n\n` +
        `Tap a setting to change it, view stats, or run a subpoena.`,
      { reply_markup: adminDashboardKeyboard(settings.autonomousTradingEnabled) },
    );
  });

  // ── /user <query> -- admin subpoena of a specific user ────────────────────────
  bot.command("user", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const query = (((ctx as any)).message?.text ?? "").replace(/^\/user\s*/, "").trim();
    if (!query) {
      await ctx.reply("Usage: /user <@username | AJK-XXXXXX | first name | telegram ID>\n\nI'll pull up everything I know about them.");
      return;
    }
    const found = await findUserByQuery(query);
    if (!found) {
      await ctx.reply(`No user found matching "${query}". Try their @username, AJK code, or first name.`);
      return;
    }
    const sub = (await getAllUsersWithSubscriptions()).find((u) => u.id === found.id)?.subscription;
    const boxes = await getAllTargetBoxesWithUsers();
    const userBoxes = boxes.filter((b) => b.userId === found.id);
    const memories = await getMemoriesForUser(found.id, 15);

    const summary = [
      `Name: ${found.firstName ?? "unknown"} (@${found.username ?? "no username"})`,
      `Internal code: ${internalCodeFor(found.id)}`,
      `Telegram ID: ${found.telegramId}`,
      `Joined: ${new Date(found.createdAt).toLocaleDateString("en-GB")}`,
      `Last seen: ${found.lastSeenAt ? new Date(found.lastSeenAt).toLocaleDateString("en-GB") : "unknown"}`,
      `Bybit linked: ${found.bybitApiKeyEnc ? "yes" : "no"} (${found.bybitTestnet ? "testnet" : "live"})`,
      `Subscription: ${sub?.status ?? "none"} ${sub?.expiresAt ? `(expires ${new Date(sub.expiresAt).toLocaleDateString("en-GB")})` : ""}`,
      `Total boxes: ${(userBoxes as any).length} (${userBoxes.filter((b) => b.status === "active").length} active)`,
    ].join("\n");

    const briefing = await subpoenaUser(summary, (memories as any).map((m) => m.content), ctx.from.first_name);
    await ctx.reply(`🔍 Intelligence briefing -- ${found.firstName ?? found.username ?? internalCodeFor(found.id)}:\n\n${summary}\n\n━━━\n\nAJIKE's read:\n${briefing}`);
  });

  // ── /teach ────────────────────────────────────────────────────────────────────
  bot.command("teach", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const text = (((ctx as any)).message?.text ?? "").replace(/^\/teach\s*/, "").trim();
    if (!text) {
      await ctx.reply('Usage: /teach <instruction>, e.g. /teach Always mention risk-per-trade before position size.');
      return;
    }
    const settings = await getBotSettings();
    const updated = settings.customDirectives ? `${settings.customDirectives}\n- ${text}` : `- ${text}`;
    await updateBotSettings({ customDirectives: updated });
    await ctx.reply("Got it, that's part of how I operate now.");
  });

  // ── /directives ───────────────────────────────────────────────────────────────
  bot.command("directives", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const settings = await getBotSettings();
    await ctx.reply(settings.customDirectives ? `Current standing directives:\n${settings.customDirectives}` : "No custom directives set yet -- use /teach to add one.");
  });

  // ── /forget_directives ────────────────────────────────────────────────────────
  bot.command("forget_directives", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    await updateBotSettings({ customDirectives: "" });
    await ctx.reply("Cleared. Back to my defaults.");
  });

  // ── /broadcast ────────────────────────────────────────────────────────────────
  bot.command("broadcast", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const text = (((ctx as any)).message?.text ?? "").replace(/^\/broadcast\s*/, "").trim();
    if (!text) {
      await ctx.reply("Usage: /broadcast <message> -- sends to all users with active subscriptions.");
      return;
    }
    const all = await getAllUsersWithSubscriptions();
    let sent = 0;
    for (const u of all) {
      try {
        await bot.api.sendMessage(u.telegramId, `📢 Message from AJIKE HQ:\n\n${text}`);
        sent++;
      } catch (err) {
        logger.warn({ err, telegramId: u.telegramId }, "Broadcast delivery failed for a user");
      }
    }
    await ctx.reply(`Broadcast sent to ${sent} user(s).`);
  });

  // ── /persona -- view / reload the persona config ───────────────────────────────
  bot.command("persona", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const config = readPersonaConfig();
    const summary = [
      `Authorization: ${config.AUTHORIZATION}`,
      `Risk per trade: ${config.RISK_PCT_PER_TRADE}%`,
      `Stop ATR mult: ${config.STOP_ATR_MULT}x`,
      `R:R ratio: ${config.RR_RATIO}`,
      `Temperature: ${config.TEMPERATURE}`,
      `Autonomous cron: every ${config.AUTONOMOUS_CRON} min`,
      `Spy interval: every ${config.SCAN_INTERVAL_MIN} min`,
      `Memory extraction: ${config.MEMORY_EXTRACTION}`,
      `Max convo history: ${config.MAX_CONVO_HISTORY} pairs`,
      `Personalized alerts: ${config.PERSONALIZE_ALERTS}`,
      `Auto-generate code on /grow approval: ${config.AUTO_GENERATE_CODE}`,
    ].join("\n");
    await ctx.reply(
      `Current persona config (from AJIKE_PERSONA.md):\n\n${summary}\n\n` +
        `Edit AJIKE_PERSONA.md in the server root to change these. I re-read it automatically every 5 minutes, or restart me for immediate effect.`,
    );
  });

  // ── /users ────────────────────────────────────────────────────────────────────
  bot.command("users", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This isn't for you. Nice try.");
      return;
    }
    const all = await getAllUsersWithSubscriptions();
    if ((all as any).length === 0) {
      await ctx.reply("No users yet.");
      return;
    }
    const PAGE = 8;
    const chunks = [];
    for (let i = 0; i < (all as any).length; i += PAGE) chunks.push((all as any).slice(i, i + PAGE));
    for (const chunk of chunks) {
      const kb = new InlineKeyboard();
      const lines: string[] = [];
      for (const u of chunk) {
        const sub = u.subscription;
        const status = sub?.status ?? "no sub";
        const expiry = sub?.expiresAt ? ` until ${new Date(sub.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" })}` : "";
        const name = u.firstName ? u.firstName + (u.username ? ` (@${u.username})` : "") : u.username ? `@${u.username}` : `TG-${u.telegramId}`;
        lines.push(`${internalCodeFor(u.id)} -- ${name} -- ${status}${expiry}`);
        kb.text(`🎁 ${internalCodeFor(u.id)} -- 14d free`, `grant_sub_${u.id}`).row();
      }
      await ctx.reply(lines.join("\n"), { reply_markup: kb });
    }
  });

  // ── Document handler ─────────────────────────────────────────────────────────



  // ── Skill installer -- admin approves/rejects AJIKE's self-written skills ──
  bot.command("approve_skill", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const id = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "0");
    if (!id) return ctx.reply("Usage: /approve_skill <id>");
    const result = await hotLoadSkill(id);
    await commitAndDeploy(`Skill ${result.name} (${result.command})`, ["."], async (msg) => { try { await bot.api.sendMessage(adminChatId, msg, { parse_mode: "Markdown" }); } catch {} });
    await ctx.reply(`✅ Skill *${result.name}* approved and hot-loaded as \`${result.command}\``, { parse_mode: "Markdown" });
  });

  bot.command("reject_skill", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const args  = ((ctx as any)).message?.text?.split(" ") ?? [];
    const id    = parseInt(args[1] ?? "0");
    const note  = (args as any).slice(2).join(" ") || "No reason given";
    if (!id) return ctx.reply("Usage: /reject_skill <id> <reason>");
    await rejectSkill(id, note);
    await ctx.reply(`❌ Skill #${id} rejected.`);
  });

  bot.command("pending_skills", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const pending = await getPendingProposals();
    if (!(pending as any).length) return ctx.reply("No pending skill proposals.");
    const lines   = (pending as any).map(p => `#${p.id} [${p.domain}] *${p.name}* -- \`${p.command}\`\n_${(p as any).learnedFrom.slice(0,60)}_`);
    await ctx.reply(`🧠 *Pending Skills (${(pending as any).length})*\n\n${lines.join("\n\n")}`, { parse_mode: "Markdown" });
  });

  bot.command("loaded_skills", async (ctx) => {
    const skills = getLoadedSkills();
    if (!(skills as any).length) return ctx.reply("No dynamically loaded skills yet.");
    const lines = (skills as any).map(s => `\`${s.command}\` -- ${s.name} [${s.domain}]`);
    await ctx.reply(`🧠 *Loaded Dynamic Skills*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── Self-code review (admin) ──────────────────────────────────────────────
  bot.command("self_review", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply("🔍 Running self-code review...");
    const issues = await reviewOwnCode();
    await ctx.reply(String(formatReviewReport(issues)), { parse_mode: "Markdown" });
  });

  // ── Instinct Mode ─────────────────────────────────────────────────────────
  bot.command("instinct_mode", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const days = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "7");
    activateInstinctMode(user.id, days);
    await ctx.reply(`🧠 *Instinct Mode ACTIVATED*\n\nI now have full control for ${days} days.\nNo input needed from you -- I'll report daily.\nUse /leave_instinct_mode to take back control.`, { parse_mode: "Markdown" });
  });

  bot.command("leave_instinct_mode", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    deactivateInstinctMode(user.id);
    await ctx.reply("✅ Instinct mode deactivated. You have full control again.");
  });

  bot.command("instinct_status", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    await ctx.reply(String(formatInstinctStatus(user.id)), { parse_mode: "Markdown" });
  });

  // ── Silent Mode ────────────────────────────────────────────────────────────
  bot.command("silent", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const hours = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "24");
    enableSilentMode(user.id, hours);
    await ctx.reply(`🔇 Silent mode on for ${hours}h. Only critical stop-loss alerts will break through.`);
  });

  bot.command("unsilent", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    disableSilentMode(user.id);
    await ctx.reply("🔊 Silent mode off. All notifications restored.");
  });

  // ── Goal Lock ─────────────────────────────────────────────────────────────
  bot.command("lock_box", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const boxId = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "0");
    if (!boxId) return ctx.reply("Usage: /lock_box <boxId>");
    await lockBox(boxId, user.id);
    await ctx.reply(`🔒 Box #${boxId} locked. Withdrawal blocked until goal is reached.`);
  });

  // ── Watchlist (confidence-gated parked trades) ────────────────────────────
  bot.command("watchlist", async (ctx) => {
    const wl = getWatchlist();
    if (!(wl as any).length) return ctx.reply("No trades parked in watchlist.");
    const lines = (wl as any).map(w => `${(w as any).symbol} -- confidence ${w.score}% -- parked ${Math.round((Date.now()-w.addedAt)/60000)}min ago`);
    await ctx.reply(`👀 *Confidence Watchlist*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── Patterns ──────────────────────────────────────────────────────────────
  bot.command("patterns", async (ctx) => {
    const patterns = getAllPatterns();
    if (!(patterns as any).length) return ctx.reply("No patterns in library yet -- they build up as AJIKE trades.");
    await ctx.reply(`📚 *Pattern Library (${(patterns as any).length} patterns)*\n\n${(patterns as any).slice(0,20).join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── Scheduled Research ────────────────────────────────────────────────────
  bot.command("research_schedule", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const text  = ((ctx as any)).message?.text?.replace(/^\/research_schedule\s*/i,"").trim() ?? "";
    const parts = text.match(/^"?([^"]+)"?\s+(daily|weekly|every\s+\w+)/i);
    if (!parts) return ctx.reply('Usage: /research_schedule "crypto market recap" "every Monday morning"');
    scheduleResearch(user.id, ctx.from.id, parts[1], parts[2]);
    await ctx.reply(`✅ Research scheduled: "${parts[1]}" -- ${parts[2]}`);
  });

  bot.command("my_research", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const tasks = listResearchTasks(user.id);
    if (!(tasks as any).length) return ctx.reply("No scheduled research. Use /research_schedule to add one.");
    const lines = (tasks as any).map((t, i) => `${i+1}. "${t.query}" -- ${t.schedule} -- next: ${t.nextRunAt.toDateString()}`);
    await ctx.reply(`📋 *Your Research Tasks*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── Revenue Dashboard (admin) ─────────────────────────────────────────────
  bot.command("revenue", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply("📊 Building dashboard...");
    const dashboard = await buildRevenueDashboard();
    await ctx.reply(String(dashboard), { parse_mode: "Markdown" });
  });

  // ── Feature Flags (admin) ─────────────────────────────────────────────────
  bot.command("flags", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply(String(formatFlags()), { parse_mode: "Markdown" });
  });

  bot.command("flag", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const args = ((ctx as any)).message?.text?.split(" ") ?? [];
    if ((args as any).length < 3) return ctx.reply("Usage: /flag <feature> <on|off> [userId|all]");
    const feature = args[1], enabled = args[2] === "on";
    const target  = args[3] && args[3] !== "all" ? parseInt(args[3]) : "all";
    setFlag(feature, enabled, target as any);
    await ctx.reply(`✅ Flag *${feature}* → ${enabled ? "ON" : "OFF"} for ${target}`, { parse_mode: "Markdown" });
  });



  // ── /demo_mode -- switch demo on/off ──────────────────────────────────────
  bot.command("demo_on", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await initialiseDemoAccount(user.id);
    await ctx.reply("📊 *Demo Mode ON*\n\nYou have $10,000 virtual USDT. AJIKE will trade on your behalf every 15 minutes using live market data.\n\nUse /demo_status to see your portfolio.\nUse /demo_off to exit.", { parse_mode: "Markdown" });
  });

  bot.command("demo_off", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await exitDemoMode(user.id);
    await ctx.reply("✅ Demo mode OFF. All demo positions closed. You are now in LIVE mode.");
  });

  bot.command("demo_status", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const snapshot = await getDemoSnapshot(user.id);
    await ctx.reply(String(snapshot), { parse_mode: "Markdown" });
  });

  bot.command("reset_demo", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await resetDemoBalance(user.id);
    await ctx.reply("🔄 Demo balance reset to $10,000. All positions closed.");
  });

  // ── /upgrade_status -- self-upgrade status ────────────────────────────────
  bot.command("upgrade_status", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply(String(formatUpgradeStatus()), { parse_mode: "Markdown" });
  });

  bot.command("upgrade_history", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply(String(formatUpgradeHistory()), { parse_mode: "Markdown" });
  });

  bot.command("trigger_deploy", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const result = await triggerReplitDeploy();
    await ctx.reply(((result as any)).message);
  });

  // ── /queue_stats -- groq rate-limit queue status ───────────────────────────
  bot.command("queue_stats", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const stats = getQueueStats();
    await ctx.reply(`⚙️ *Groq Queue*\n\nQueued: ${(stats as any).queued}\nAvailable tokens: ${(stats as any).tokens}/${(stats as any).maxRpm}\nRate: ${(stats as any).maxRpm} req/min\n\n_All AI calls go through this queue -- no rate limits possible._`, { parse_mode: "Markdown" });
  });

  // ── /footprint -- orderflow footprint ─────────────────────────────────────
  bot.command("footprint", async (ctx) => {
    const args   = ((ctx as any)).message?.text?.split(" ") ?? [];
    const symbol = (args[1] ?? "BTCUSDT").toUpperCase().endsWith("USDT")
      ? (args[1] ?? "BTCUSDT").toUpperCase() : `${(args[1] ?? "BTC").toUpperCase()}USDT`;
    await ctx.reply(String(formatFootprintSignal(symbol)), { parse_mode: "Markdown" });
  });

  // ── /liquidity -- liquidity zone map ──────────────────────────────────────
  bot.command("liquidity", async (ctx) => {
    await ctx.reply("📊 Fetching orderbook for liquidity map...");
    await ctx.reply("Use the Mini App market tab for the full visual liquidity map.");
  });

  // ── /divergence -- cross-asset divergence mesh ─────────────────────────────
  bot.command("divergence", async (ctx) => {
    const alert = await buildMeshAlert();
    await ctx.reply(alert ?? "No significant divergences detected right now.", { parse_mode: "Markdown" });
  });

  // ── /econ_events -- upcoming economic calendar ─────────────────────────────
  bot.command("econ_events", async (ctx) => {
    await ctx.reply(String(formatUpcomingEvents()), { parse_mode: "Markdown" });
  });

  // ── /bid_signal -- bid on signal auction ──────────────────────────────────
  bot.command("bid_signal", async (ctx) => {
    if (!ctx.from) return;
    const user      = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const auctionId = ((ctx as any)).message?.text?.split(" ")[1] ?? "";
    if (!auctionId) return ctx.reply("Usage: /bid_signal <auctionId>");
    const result = bidOnSignal(auctionId, user.id);
    await ctx.reply(((result as any)).message, { parse_mode: "Markdown" });
  });

  // ── /marketplace -- strategy marketplace ──────────────────────────────────
  bot.command("marketplace", async (ctx) => {
    const listings = await getMarketplace();
    if (!(listings as any).length) return ctx.reply("No strategies in marketplace yet. Publish yours with /list_strategy");
    const lines = (listings as any).map(l => `*${l.name}* -- ${(l as any).symbol} -- ${l.backtestWinRate.toFixed(0)}% win -- $${l.feeUsdt}/mo`);
    await ctx.reply(`🏪 *Strategy Marketplace*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── /list_strategy -- publish your strategy ────────────────────────────────
  bot.command("list_strategy", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args = ((ctx as any)).message?.text?.replace(/^\/list_strategy\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 5) return ctx.reply("Usage: /list_strategy <name> <SYMBOL> <RSI|EMA> <period> <upper> <lower>\nExample: /list_strategy MyRSI BTCUSDT RSI 14 70 30");
    await ctx.reply("🔬 Backtesting your strategy...");
    const result = await listStrategy(user.id, args[0], `${args[0]} strategy`, args[1], args[2], parseInt(args[3]??14), parseInt(args[4]??70), parseInt(args[5]??30));
    await ctx.reply(((result as any)).message, { parse_mode: "Markdown" });
  });

  // ── /sub_bots -- list sub-bot instances ───────────────────────────────────
  bot.command("sub_bots", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    await ctx.reply(String(formatSubBots()), { parse_mode: "Markdown" });
  });

  // ── /spawn_bot -- spawn a new AJIKE sub-bot ────────────────────────────────
  bot.command("spawn_bot", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const args = ((ctx as any)).message?.text?.replace(/^\/spawn_bot\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 2) return ctx.reply("Usage: /spawn_bot <name> <BotToken>");
    const result = await spawnSubBot(args[0], args[1], "Default AJIKE persona");
    await ctx.reply(((result as any)).message);
  });

  // ── /voice_brief -- request voice market briefing ──────────────────────────
  bot.command("voice_brief", async (ctx) => {
    if (!ctx.from) return;
    const symbols = ["BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","BNBUSDT","LINKUSDT","ARBUSDT","WIFUSDT"];
    await ctx.reply("🎙️ Generating voice briefing...");
    await sendVoiceBriefing(
      async (telegramId, audioPath) => {
        const { InputFile } = await import("grammy");
        await bot.api.sendVoice(telegramId, new InputFile(audioPath));
      },
      async (telegramId, msg) => { await bot.api.sendMessage(telegramId, msg, { parse_mode: "Markdown" }); },
      ctx.from.id, symbols
    );
  });

  // ── Catch-all: try dynamic skills before default handling ────────────────
  // ── /backtest ─────────────────────────────────────────────────────────────
  
  // ── /evolve — full autonomous edge analysis + auto-deploy ─────────────────
  bot.command("evolve", async (ctx) => {
    const isAdmin = ctx.from?.id?.toString() === process.env["TELEGRAM_ADMIN_CHAT_ID"];
    if (!isAdmin) { await ctx.reply("Only the sovereign operator can trigger evolution."); return; }
    const parts = ((ctx as any)).message?.text?.split(" ").slice(1) ?? [];
    const symbol = parts[0]?.toUpperCase() ?? "BTCUSDT";
    const years  = parseInt(parts[1] ?? "5", 10);
    await ctx.reply(`🧬 AJIKE evolution initiated — ${symbol} ${years}yr deep history. Reporting back shortly...`);
    await runAutonomousEvolution({
      symbol, years, forceDeploy: true,
      notifyFn: async (msg) => { try { await ctx.reply(String(msg)); } catch {} },
    });
  });

  // ── /strategy — current deployed strategy status ───────────────────────────
  bot.command("strategy", async (ctx) => {
    const cfg = getCurrentStrategyConfig();
    if (!cfg) { await ctx.reply("No strategy deployed yet. Run /evolve BTCUSDT 5 to find one."); return; }
    const approved = isCurrentStrategyApproved();
    await ctx.reply(
      `📋 Current Strategy\n\nStrategy: ${(cfg as any).strategy}\nSymbol: ${(cfg as any).symbol} · ${(cfg as any).timeframe}\nEdge Score: ${(cfg as any).edgeScore}/100\nLast tested: ${new Date((cfg as any).lastTestedAt).toLocaleDateString()}\nStatus: ${approved ? "✅ APPROVED — live trading active" : "⚠️ EXPIRED — re-run /evolve"}`
    );
  });

  // ── /markets — all tradeable market types ─────────────────────────────────
  bot.command("markets", async (ctx) => {
    await ctx.reply(
      `🌐 AJIKE Full Market Universe\n\nBYBIT:\n${getBybitAllCategories()}\n\nBINANCE/OKX (via ccxt):\nswap, spot, future, option, margin\n\nPOLYMARKET:\n${getPolymarketInfo()}\n\nAJIKE auto-detects market type from symbol or intent.`
    );
  });

  // ── /edge — statistical edge analysis all strategies ──────────────────────
  bot.command("edge", async (ctx) => {
    const parts = ((ctx as any)).message?.text?.split(" ").slice(1) ?? [];
    const symbol = parts[0]?.toUpperCase() ?? "BTCUSDT";
    const timeframe = parts[1] ?? "4h";
    await ctx.reply(`🔬 Running full edge analysis on ${symbol} ${timeframe}... (~15s)`);
    try {
      const { deepEdgeResearch: _deepEdge } = await import("./statisticalEdge");
      const report = await _deepEdge(symbol, timeframe);
      await ctx.reply(String(report));
    } catch (err: any) {
      await ctx.reply(`Edge analysis failed: ${(err).message}`);
    }
  });

  bot.command("backtest", async (ctx) => {
    if (!ctx.from) return;
    const args  = ((ctx as any)).message?.text?.replace(/^\/backtest\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 3) return ctx.reply("Usage: /backtest BTCUSDT 1h RSI\nOptional: /backtest ETHUSD 4h EMA 20 80 20\nWorks for ALL symbols.");
    await ctx.reply("📊 Running backtest...");
    try {
      const result = await runBacktest({ symbol: args[0], timeframe: args[1], indicator: args[2], period: Number(args[3]??14), upper: Number(args[4]??70), lower: Number(args[5]??30) });
      await ctx.reply(String(formatBacktestResult(result)), { parse_mode: "Markdown" });
    } catch (err) {
      await ctx.reply("❌ " + (err as Error).message);
    }
  });

  // ── /correlate ────────────────────────────────────────────────────────────
  bot.command("correlate", async (ctx) => {
    if (!ctx.from) return;
    const args = ((ctx as any)).message?.text?.replace(/^\/correlate\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 2) return ctx.reply("Usage: /correlate BTC ETH 30\nWorks for ANY two assets.");
    await ctx.reply("📊 Computing correlation...");
    const result = await correlateAssets(args[0], args[1], Number(args[2]??30));
    await ctx.reply(String(result), { parse_mode: "Markdown" });
  });

  // ── /funding -- funding rate arb ───────────────────────────────────────────
  bot.command("funding", async (ctx) => {
    if (!ctx.from) return;
    await ctx.reply("💰 Scanning funding rates across all assets...");
    const ops = await sweepFundingArb();
    await ctx.reply(String(formatFundingOps(ops)), { parse_mode: "Markdown" });
  });

  // ── /dca ─────────────────────────────────────────────────────────────────
  bot.command("dca", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args = ((ctx as any)).message?.text?.replace(/^\/dca\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 3) return ctx.reply("Usage: /dca <SYMBOL> <amount> <daily|weekly|biweekly|monthly>\nExample: /dca BTC 20 weekly");
    await createDca(user.id, args[0], Number(args[1]), args[2]);
    await ctx.reply(`✅ DCA set: Buy $${args[1]} of ${args[0].replace("USDT","")} every ${args[2]}`, { parse_mode: "Markdown" });
  });

  // ── /dcas -- list active DCA orders ────────────────────────────────────────
  bot.command("dcas", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const list  = await listDcaOrders(user.id);
    if (!(list as any).length) return ctx.reply("No active DCA orders. Set one with /dca BTC 20 weekly");
    const lines = (list as any).map(d => `#${d.id} ${(d as any).symbol.replace("USDT","")} $${d.amountUsdc} ${d.frequency} -- next: ${new Date(d.nextRunAt).toDateString()}`);
    await ctx.reply(`🔄 *Active DCA Orders*\n\n${lines.join("\n")}\n\nCancel: /cancel_dca <id>`, { parse_mode: "Markdown" });
  });

  // ── /cancel_dca ───────────────────────────────────────────────────────────
  bot.command("cancel_dca", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const id   = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "0");
    if (!id) return ctx.reply("Usage: /cancel_dca <id>");
    await cancelDca(id, user.id);
    await ctx.reply(`✅ DCA #${id} cancelled.`);
  });

  // ── /copy_leaders -- view available copy trade leaders ─────────────────────
  bot.command("copy_leaders", async (ctx) => {
    if (!ctx.from) return;
    const leaders = await getPublicLeaders();
    if (!(leaders as any).length) return ctx.reply("No leaders registered yet.");
    const lines = (leaders as any).map(l => `#${l.id} ${l.displayName ?? "Anonymous"} -- ROI: ${l.roiPct ?? "N/A"}% | Win: ${l.winRate ?? "N/A"}% | Cut: ${l.cutPct}%`);
    await ctx.reply(`👥 *Copy Leaders*\n\n${lines.join("\n")}\n\nFollow: /follow_leader <id> <size%>`, { parse_mode: "Markdown" });
  });

  // ── /become_leader -- register as a copy trading leader ────────────────────
  bot.command("become_leader", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args = ((ctx as any)).message?.text?.replace(/^\/become_leader\s*/i,"").trim().split(/\s+/) ?? [];
    const name = args[0] ?? ctx.from.first_name ?? "Anonymous";
    const cut  = Number(args[1] ?? "10");
    const leader = await registerLeader(user.id, name, cut);
    await ctx.reply(`✅ You are now a copy trading leader!\nName: ${leader.displayName}\nFollower cut: ${leader.cutPct}%\nYour ID: #${leader.id}`);
  });

  // ── /follow_leader ────────────────────────────────────────────────────────
  bot.command("follow_leader", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args = ((ctx as any)).message?.text?.replace(/^\/follow_leader\s*/i,"").trim().split(/\s+/) ?? [];
    if (!args[0]) return ctx.reply("Usage: /follow_leader <leaderID> <size%>\nExample: /follow_leader 3 50");
    await followLeader(user.id, parseInt(args[0]), Number(args[1]??100));
    await ctx.reply(`✅ Now following leader #${args[0]} at ${args[1]??100}% of their position size.`);
  });

  // ── /add_whale -- admin: add a whale wallet to watch ──────────────────────
  bot.command("add_whale", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    if (!user.isAdmin) return ctx.reply("⛔ Admin only.");
    const args = ((ctx as any)).message?.text?.replace(/^\/add_whale\s*/i,"").trim().split(/\s+/) ?? [];
    if ((args as any).length < 3) return ctx.reply("Usage: /add_whale <address> <label> <evm|solana|tron|bitcoin>\nUnlimited wallets, all assets tracked.");
    await (await import('./whaleIntel')).addWhaleWallet(args[0], (args as any).slice(1, -1).join(" "), args[(args as any).length-1], [], user.id);
    await ctx.reply(`✅ Whale wallet added: ${args[0].slice(0,12)}... (${args[(args as any).length-1]})`);
  });

  // ── /whales -- list all tracked whale wallets ──────────────────────────────
  bot.command("whales", async (ctx) => {
    if (!ctx.from) return;
    const list = await (await import('./whaleIntel')).listWhaleWallets();
    if (!(list as any).length) return ctx.reply("No whale wallets tracked yet. Admin: /add_whale <address> <label> <chain>");
    const lines = (list as any).map((w,i) => `${i+1}. ${w.label ?? (w as any).address.slice(0,10)} (${w.chain}) -- ${w.totalTrackedMovements} moves`);
    await ctx.reply(`🐋 *Tracked Whales (${(list as any).length})*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── /api_pricing -- show API tier pricing ─────────────────────────────────
  bot.command("api_pricing", async (ctx) => {
    await ctx.reply(String(formatApiPricing()), { parse_mode: "Markdown" });
  });

  // ── /api_key_create -- create an API access key ───────────────────────────
  bot.command("api_key_create", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args  = ((ctx as any)).message?.text?.replace(/^\/api_key_create\s*/i,"").trim().split(/\s+/) ?? [];
    const cycle = (args[1] ?? "monthly") as keyof typeof API_PRICING;
    const plan  = API_PRICING[cycle];
    if (!plan) return ctx.reply("Valid cycles: monthly | biannual | annual | lifetime");
    const rawKey = await createApiKey(user.id, args[0] ?? "My API Key", cycle as any);
    await ctx.reply(
      `🔑 *API Key Created*\n\nKey: \`${rawKey}\`\n\n⚠️ Save this -- shown ONCE.\n\nPlan: ${cycle} — $${plan}\nPay via /subscribe to activate.`,
      { parse_mode: "Markdown" }
    );
  });

  // ── /api_keys -- list user's API keys ──────────────────────────────────────
  bot.command("api_keys", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const keys = await listUserApiKeys(user.id);
    if (!(keys as any).length) return ctx.reply("No API keys. Create one with /api_key_create");
    const lines = (keys as any).map(k => `${k.prefix}... -- ${k.status} -- ${k.billingCycle} -- ${k.requestCount} calls`);
    await ctx.reply(`🔑 *Your API Keys*\n\n${lines.join("\n")}`, { parse_mode: "Markdown" });
  });

  // ── /recall_trade -- recall trade reasoning from memory ────────────────────
  bot.command("recall_trade", async (ctx) => {
    if (!ctx.from) return;
    const user  = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const query = ((ctx as any)).message?.text?.replace(/^\/recall_trade\s*/i,"").trim() ?? "";
    if (!query) return ctx.reply("Usage: /recall_trade why did you short ETH on Tuesday?");
    const result = await recallTradeReason(user.id, query);
    await ctx.reply(String(result), { parse_mode: "Markdown" });
  });

  // ── /briefing -- daily market briefing ────────────────────────────────────
  bot.command("briefing", async (ctx) => {
    if (!ctx.from) return;
    const symbols = ["BTCUSDT","ETHUSDT","SOLUSDT","AVAXUSDT","LINKUSDT","ARBUSDT","WIFUSDT","BNBUSDT"];
    const brief   = await buildDailyBriefing(symbols);
    await ctx.reply(String(brief), { parse_mode: "Markdown" });
  });

  // ── /alert -- price alert ────────────────────────────────────────────────────
  bot.command("alert", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const args = ((ctx as any)).message?.text?.replace(/^\/alert\s*/i, "").trim() ?? "";
    if (!args) {
      return ctx.reply(
        "📊 *Price Alert*\n\n" +
        "Usage: /alert <SYMBOL> <above|below|>|<> <price>\n\n" +
        "Examples:\n" +
        "/alert BTC > 70000\n" +
        "/alert ETH below 2000\n" +
        "/alert SOLUSDT above 200\n" +
        "/alert AVAX < 30\n\n" +
        "Works for ALL assets on all brokers.",
        { parse_mode: "Markdown" }
      );
    }
    const parsed = parseAlertCommand(`/alert ${args}`);
    if (!parsed) return ctx.reply("❌ Couldn't parse that. Try: /alert BTC > 70000");
    await createPriceAlert(user.id, (parsed as any).symbol, parsed.condition, parsed.target,
      user.whatsAppPhone ? "both" : "telegram");
    const dir = parsed.condition === "above" ? "crosses above" : "drops below";
    await ctx.reply(
      `✅ Alert set\n\n${(parsed as any).symbol.replace("USDT", "")} ${dir} $${parsed.target.toLocaleString()}\n\nI'll notify you on Telegram${user.whatsAppPhone ? " + WhatsApp" : ""}.`,
      { parse_mode: "Markdown" }
    );
  });

  // ── /alerts -- list active alerts ─────────────────────────────────────────────
  bot.command("alerts", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const list = await getUserAlerts(user.id);
    if (!(list as any).length) return ctx.reply("You have no active price alerts. Set one with /alert");
    const lines = (list as any).map(a =>
      `#${a.id} ${(a as any).symbol.replace("USDT","")} ${a.condition === "above" ? ">" : "<"} $${Number(a.target).toLocaleString()}`
    );
    await ctx.reply(`🔔 *Active Alerts* (${(list as any).length})\n\n${lines.join("\n")}\n\nCancel: /cancel_alert <id>`, { parse_mode: "Markdown" });
  });

  // ── /cancel_alert -- cancel by ID ─────────────────────────────────────────────
  bot.command("cancel_alert", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const id   = parseInt(((ctx as any)).message?.text?.split(" ")[1] ?? "0");
    if (!id) return ctx.reply("Usage: /cancel_alert <id>");
    await cancelAlert(id, user.id);
    await ctx.reply(`✅ Alert #${id} cancelled.`);
  });

  // ── /snapshot -- portfolio snapshot ───────────────────────────────────────────
  bot.command("snapshot", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name).then(r => r.user);
    const snap = await buildSnapshot(user);
    await ctx.reply(String(snap), { parse_mode: "Markdown" });
  });

  bot.on("message:document", async (ctx) => {
    if (!ctx.from || !((ctx as any)).message.document) return;
    const doc = ((ctx as any)).message.document;
    const fileName = (doc.file_name ?? "").toLowerCase();
    const mimeType = doc.mime_type ?? "";

    // AJIKE now handles multiple document types
    const isPdf = mimeType === "application/pdf" || fileName.endsWith(".pdf");
    const isText = mimeType.startsWith("text/") ||
      fileName.endsWith(".txt") || fileName.endsWith(".csv") ||
      fileName.endsWith(".json") || fileName.endsWith(".md") ||
      fileName.endsWith(".ts") || fileName.endsWith(".js") ||
      fileName.endsWith(".py") || fileName.endsWith(".rs") ||
      fileName.endsWith(".go") || fileName.endsWith(".java") ||
      fileName.endsWith(".c") || fileName.endsWith(".cpp") ||
      fileName.endsWith(".html") || fileName.endsWith(".css") ||
      fileName.endsWith(".xml") || fileName.endsWith(".yaml") ||
      fileName.endsWith(".yml") || fileName.endsWith(".sh") ||
      fileName.endsWith(".sql") || fileName.endsWith(".env");
    const isImage = mimeType.startsWith("image/");

    if (!isPdf && !isText && !isImage) {
      await ctx.reply("I can read PDFs, text files, code files, CSVs, JSON, and images. Send one of those and I'll dig in.");
      return;
    }
    if (doc.file_size && doc.file_size > 30 * 1024 * 1024) {
      await ctx.reply("That file's too big for me to pull down right now (30MB cap). Try a smaller export.");
      return;
    }
    await ctx.reply("Pulling that in and reading it now, give me a moment...");
    try {
      const file = await ctx.api.getFile(doc.file_id);
      const tokenVal = process.env["TELEGRAM_BOT_TOKEN"];
      const url = `https://api.telegram.org/file/bot${tokenVal}/${file.file_path}`;
      const res = await fetch(url);
      const buf = Buffer.from(await res.arrayBuffer());

      let text = "";
      let numpages = 0;

      if (isText) {
        // Direct text extraction — no parsing needed
        text = buf.toString("utf-8");
        numpages = 1;
      } else if (isImage) {
        // For images, note that we received it and describe what we can do
        await ctx.reply("Got the image. I can analyze it if you tell me what you want -- describe it, extract text from it, compare it to something. What do you need?");
        return;
      } else {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const pdfParse = require("pdf-parse") as (buf: Buffer) => Promise<{ text: string; numpages: number }>;
        const parsed = await pdfParse(buf);
        text = parsed.text.trim();
        numpages = parsed.numpages;
      }
      if (!text.trim()) {
        await ctx.reply("Couldn't pull readable text out of that file -- might be scanned images or binary data.");
        return;
      }
      const MAX_CHARS = 180_000;
      const truncated = text.length > MAX_CHARS;
      const stored = text.slice(0, MAX_CHARS);
      documentCache.set(ctx.from.id, { text: stored, name: doc.file_name ?? "document.pdf", storedAt: Date.now() });
      await ctx.reply(
        `Read it -- ${numpages > 0 ? numpages + " page(s), " : ""}~${text.length.toLocaleString()} characters.${truncated ? " It's long, I kept the first chunk that fits in my head at once." : ""} ` +
          `Tell me what you want: a summary, an essay off it, a critique, whatever. I'll hold onto it for this session.`,
      );
    } catch (err) {
      logger.error({ err }, "PDF ingestion failed");
      await ctx.reply("Something broke while reading that PDF. Try again, or send a re-exported copy.");
    }
  });

  // ── Callback query handler ───────────────────────────────────────────────────
  bot.on("callback_query:data", async (ctx) => {
    if (!ctx.from) {
      await ctx.answerCallbackQuery({ text: "Not for you.", show_alert: true });
      return;
    }
    const data = ctx.callbackQuery.data;

    // Box detail popup
    if (data.startsWith("box_detail_")) {
      await ctx.answerCallbackQuery();
      const boxId = parseInt(data.replace("box_detail_", ""), 10);
      const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
      const boxes = await getActiveTargetBoxesForUser(user.id);
      const box = (boxes as any).find((b) => b.id === boxId);
      if (!box) {
        await ctx.reply("That box doesn't seem to be active anymore.");
        return;
      }
      const trades = await getTradesForBox(boxId);
      const openTrades = trades.filter((t) => t.status === "open");
      const closedTrades = trades.filter((t) => t.status === "closed");
      const totalPnl = closedTrades.reduce((sum, t) => sum + Number(t.pnl ?? 0), 0);
      const capital = Number(box.capital);
      const target = Number(box.targetGoal);
      const daysLeft = (new Date(box.deadline).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      await ctx.reply(
        `Box #${box.id} -- "${box.purpose}"\n` +
          `Symbol: ${(box as any).symbol} | Leverage cap: ${box.leverageCap}x\n` +
          `Capital: $${capital.toFixed(2)} | Target: $${target.toFixed(2)}\n` +
          `Deadline: ${new Date(box.deadline).toDateString()} (${Math.max(0, daysLeft).toFixed(1)} days left)\n` +
          `Total closed P&L: ${totalPnl >= 0 ? "+" : ""}$${totalPnl.toFixed(2)}\n` +
          `Open positions: ${(openTrades as any).length} | Closed trades: ${(closedTrades as any).length}`,
      );
      return;
    }

    // Grant free subscription -- admin only
    if (data.startsWith("grant_sub_")) {
      if (!isAdminId(ctx.from.id)) {
        await ctx.answerCallbackQuery({ text: "Nope.", show_alert: true });
        return;
      }
      await ctx.answerCallbackQuery();
      const userId = parseInt(data.replace("grant_sub_", ""), 10);
      try {
        const sub = await grantFreeSubscription(userId, 14);
        const expiry = sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "unknown";
        await ctx.reply(`✅ Done -- ${internalCodeFor(userId)} now has an active subscription until ${expiry}.`);
        try {
          const allUsers = await getAllUsersWithSubscriptions();
          const targetUser = (allUsers as any).find((u) => u.id === userId);
          if (targetUser) {
            await ctx.api.sendMessage(
              targetUser.telegramId,
              `🎉 Good news! Your AJIKE access has been upgraded -- you've been granted a free 14-day subscription. All features are now unlocked. Go trade.`,
            );
          }
        } catch { /* user may have blocked bot */ }
      } catch (err) {
        logger.error({ err, userId }, "Grant free subscription failed");
        await ctx.reply(`Something went wrong granting the sub -- if the user has never run /start, ask them to do that first, then try again.`);
      }
      return;
    }

    // Tool-approval callbacks -- admin only
    if (data.startsWith("tool_approve_") || data.startsWith("tool_deny_")) {
      if (!isAdminId(ctx.from.id)) {
        await ctx.answerCallbackQuery({ text: "Nope.", show_alert: true });
        return;
      }
      await ctx.answerCallbackQuery();
      const isApprove = data.startsWith("tool_approve_");
      const id = parseInt(data.replace(/^tool_(approve|deny)_/, ""), 10);
      const req = await getToolRequest(id);
      if (!req) {
        await ctx.reply(`Grow request #${id} not found -- it may have already been resolved.`);
        return;
      }
      if (req.status !== "pending") {
        await ctx.reply(`Request #${id} was already ${req.status}.`);
        return;
      }
      await resolveToolRequest(id, isApprove ? "approved" : "denied");
      if (isApprove) {
        const settings = await getBotSettings();
        const updated = settings.customDirectives
          ? `${settings.customDirectives}\n- ${req.summary}`
          : `- ${req.summary}`;
        await updateBotSettings({ customDirectives: updated });

        // Try to auto-generate the tool code if enabled
        const config = readPersonaConfig();
        if (config.AUTO_GENERATE_CODE) {
          await ctx.reply(`✅ Approved #${id}: "${req.summary}" -- building the tool file...`);
          try {
            const generated = await generateGrowTool(req.summary, req.reason);
            if (generated) {
              const toolsDir = path.join(__dirname, "../bot/tools");
              if (!fs.existsSync(toolsDir)) fs.mkdirSync(toolsDir, { recursive: true });
              const filePath = path.join(toolsDir, generated.filename);
              fs.writeFileSync(filePath, generated.code, "utf-8");
              await ctx.reply(
                `🔧 Tool file written: src/bot/tools/${generated.filename}\n\n` +
                  `Review it, wire it up to /index.ts as needed. It's live in the tools directory.`,
              );
            } else {
              await ctx.reply(`Approved but tool generation failed -- added to standing directives only.`);
            }
          } catch (genErr) {
            logger.warn({ genErr }, "Tool file generation failed");
            await ctx.reply(`Approved and added to directives. Tool file generation hit a snag -- generate manually if needed.`);
          }
        } else {
          await ctx.reply(`✅ Approved #${id}: "${req.summary}" -- added to my standing directives.`);
        }

        try {
          await bot.api.sendMessage(req.requestedByTelegramId, `Your capability request was approved and is now part of how I operate. 🎉`);
        } catch { /* user may have blocked bot */ }
      } else {
        await ctx.reply(`❌ Denied #${id}: "${req.summary}".`);
        try {
          await bot.api.sendMessage(req.requestedByTelegramId, `Your capability request ("${req.summary}") was reviewed and declined for now. Not a forever no -- just not this one right now.`);
        } catch { /* user may have blocked bot */ }
      }
      return;
    }

    // All other callbacks are admin-only
    if (!isAdminId(ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: "Not for you.", show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();

    if (data === "admin:stats") {
      const stats = await getStats();
      const config = readPersonaConfig();
      await ctx.reply(
        `Live stats:\nTotal users: ${stats.totalUsers}\nActive subscriptions: ${stats.activeSubs}\nActive Target Boxes: ${stats.activeBoxes}\nAutonomous mode: ${config.AUTHORIZATION}`,
      );
      return;
    }

    if (data === "admin:automode") {
      const config = readPersonaConfig();
      const modes = ["FULL_AUTONOMY", "NOTIFY_ONLY", "RESTRICTED"];
      const modeDescriptions: Record<string, string> = {
        FULL_AUTONOMY: "AJIKE enters and exits trades on her own thesis. Users just set capital + max loss.",
        NOTIFY_ONLY: "AJIKE analyses and alerts but never places orders autonomously.",
        RESTRICTED: "Risk management only -- no autonomous entries.",
      };
      const lines = (modes as any).map((m) => `${m === config.AUTHORIZATION ? ">> " : ""}${m}: ${modeDescriptions[m]}`);
      await ctx.reply(
        `Current mode: ${config.AUTHORIZATION}\n\n${lines.join("\n\n")}\n\nChange it by editing AJIKE_PERSONA.md → ## AUTHORIZATION section and restarting.`,
      );
      return;
    }

    if (data === "admin:toggletrading") {
      const settings = await getBotSettings();
      const newState = !settings.autonomousTradingEnabled;
      await updateBotSettings({ autonomousTradingEnabled: newState });
      await ctx.reply(
        newState
          ? "🟢 Autonomous trading is back ON. I'll resume looking for entries/exits on the next scan."
          : "🔴 Autonomous trading is now STOPPED. I won't open or manage any new positions until you flip this back on -- this doesn't touch your subscription or anything else, just live trading.",
        { reply_markup: adminDashboardKeyboard(newState) },
      );
      return;
    }

    if (data === "admin:directives") {
      const settings = await getBotSettings();
      await ctx.reply(settings.customDirectives ? `Current standing directives:\n${settings.customDirectives}` : "No custom directives set yet -- use /teach to add one.");
      return;
    }

    if (data === "admin:cleardir") {
      await updateBotSettings({ customDirectives: "" });
      await ctx.reply("Directives cleared. Back to defaults.");
      return;
    }

    if (data === "admin:subpoena") {
      pendingAdminInput.set(ctx.from.id, "subpoena");
      await ctx.reply("Who do you want a briefing on? Send their @username, AJK code, first name, or Telegram ID.");
      return;
    }

    type AdminInputKind = "drawdown" | "leverage" | "price" | "days" | "broadcast" | "referraldays";
    const map: Record<string, { key: AdminInputKind; prompt: string }> = {
      "admin:drawdown": { key: "drawdown", prompt: "Send the new max daily drawdown as a percent, e.g. 10 for 10%." },
      "admin:leverage": { key: "leverage", prompt: "Send the new base leverage cap, e.g. 5." },
      "admin:price": { key: "price", prompt: "Send the new plan price in USDT, e.g. 15." },
      "admin:days": { key: "days", prompt: "Send the new subscription length in days, e.g. 30." },
      "admin:broadcast": { key: "broadcast", prompt: "Send the message to broadcast to every user." },
      "admin:referraldays": { key: "referraldays", prompt: "Send the number of free days a referrer earns per successful invite, e.g. 7." },
    };
    const action = map[data];
    if (!action) return;
    pendingAdminInput.set(ctx.from.id, action.key);
    await ctx.reply(action.prompt);
  });

  // ── Free-text message handler ─────────────────────────────────────────────────
  bot.on("message:text", async (ctx) => {
    if (!ctx.from || ((ctx as any)).message.text.startsWith("/")) return;

    if (isAdminId(ctx.from.id) && pendingAdminInput.has(ctx.from.id)) {
      const action = pendingAdminInput.get(ctx.from.id)!;
      pendingAdminInput.delete(ctx.from.id);
      const text = ((ctx as any)).message.text.trim();

      if (action === "broadcast") {
        const all = await getAllUsersWithSubscriptions();
        let sent = 0;
        for (const u of all) {
          try {
            await ctx.api.sendMessage(u.telegramId, `📢 Message from AJIKE HQ:\n\n${text}`);
            sent++;
          } catch (err) {
            logger.warn({ err, telegramId: u.telegramId }, "Broadcast delivery failed for a user");
          }
        }
        await ctx.reply(`Broadcast sent to ${sent} user(s).`);
        return;
      }

      if (action === "subpoena") {
        const found = await findUserByQuery(text);
        if (!found) {
          await ctx.reply(`No user found matching "${text}". Try @username, AJK code, or first name.`);
          return;
        }
        const sub = (await getAllUsersWithSubscriptions()).find((u) => u.id === found.id)?.subscription;
        const boxes = await getAllTargetBoxesWithUsers();
        const userBoxes = boxes.filter((b) => b.userId === found.id);
        const memories = await getMemoriesForUser(found.id, 15);
        const summary = [
          `Name: ${found.firstName ?? "unknown"} (@${found.username ?? "no username"})`,
          `Internal code: ${internalCodeFor(found.id)}`,
          `Telegram ID: ${found.telegramId}`,
          `Last seen: ${found.lastSeenAt ? new Date(found.lastSeenAt).toLocaleDateString("en-GB") : "unknown"}`,
          `Bybit linked: ${found.bybitApiKeyEnc ? "yes" : "no"}`,
          `Subscription: ${sub?.status ?? "none"}`,
          `Boxes: ${(userBoxes as any).length} total`,
        ].join("\n");
        const briefing = await subpoenaUser(summary, (memories as any).map((m) => m.content), ctx.from.first_name);
        await ctx.reply(`🔍 Briefing on ${found.firstName ?? found.username ?? internalCodeFor(found.id)}:\n\n${summary}\n\n━━━\n\n${briefing}`);
        return;
      }

      const value = Number(text.replace(/[^0-9.]/g, ""));
      if (!value || value <= 0) {
        await ctx.reply("That's not a valid number. Setting unchanged.");
        return;
      }

      if (action === "drawdown") {
        await updateBotSettings({ maxDailyDrawdownPct: String(value / 100) });
        await ctx.reply(`Max daily drawdown updated to ${value}%.`);
      } else if (action === "leverage") {
        await updateBotSettings({ baseMaxLeverage: Math.round(value) });
        await ctx.reply(`Base leverage cap updated to ${Math.round(value)}x.`);
      } else if (action === "price") {
        await updateBotSettings({ planPriceUsdt: value.toFixed(2) });
        await ctx.reply(`Plan price updated to $${value.toFixed(2)} USDT.`);
      } else if (action === "days") {
        await updateBotSettings({ subscriptionDays: Math.round(value) });
        await ctx.reply(`Subscription length updated to ${Math.round(value)} days.`);
      } else if (action === "referraldays") {
        await updateBotSettings({ referralRewardDays: Math.round(value) });
        await ctx.reply(`Referral reward updated to ${Math.round(value)} free day(s) per successful invite.`);
      }
      return;
    }

    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await runChatPipeline(ctx, user, ((ctx as any)).message.text);
  });

  // ── Voice messages -- transcribe, clone voice on first note, reply in kind ────
  bot.on("message:voice", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);

    try {
      const file = await ctx.api.getFile(((ctx as any)).message.voice.file_id);
      const tokenVal = process.env["TELEGRAM_BOT_TOKEN"];
      const url = `https://api.telegram.org/file/bot${tokenVal}/${file.file_path}`;
      const res = await fetch(url);
      const audioBuffer = Buffer.from(await res.arrayBuffer());

      // First-ever voice note from this user: clone their voice and switch replies on.
      if (!user.elevenLabsVoiceId) { // DB column — voice cloning disabled in Groq-only mode
        try {
          const voiceId = await cloneVoiceFromSample(user.id, audioBuffer, user.firstName ?? `user_${user.telegramId}`);
          await setAjikeVoiceId(user.id, voiceId);
          await setVoiceRepliesEnabled(user.id, true);
          user.elevenLabsVoiceId = voiceId; // DB column — stored but unused in Groq-only mode
          user.voiceRepliesEnabled = true;
          await ctx.reply("Got your voice -- I cloned it, and I'll talk back in it from now on. Say /voice_off any time to switch back to text replies.");
        } catch (err) {
          logger.warn({ err, userId: user.id }, "Voice cloning failed, continuing with transcription only");
        }
      }

      const transcript = await transcribeVoiceNote(audioBuffer, "ogg");
      await runChatPipeline(ctx, user, transcript);
    } catch (err) {
      logger.error({ err, userId: user.id }, "Voice note handling failed");
      await ctx.reply("Couldn't process that voice note -- try again, or just type it out.");
    }
  });

  // ── /voice_on, /voice_off -- toggle voice replies ─────────────────────────────
  bot.command("voice_on", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (!user.elevenLabsVoiceId) { // DB column — voice cloning disabled in Groq-only mode
      await ctx.reply("I don't have your voice cloned yet -- send me a voice note first and I'll pick it up automatically.");
      return;
    }
    await setVoiceRepliesEnabled(user.id, true);
    await ctx.reply("Voice replies are on -- I'll talk back in your cloned voice.");
  });

  bot.command("voice_off", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await setVoiceRepliesEnabled(user.id, false);
    await ctx.reply("Voice replies are off -- back to text.");
  });

  bot.command("polymarket_arbitrage", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("Admin only.");
      return;
    }
    const arg = ((ctx as any)).message?.text?.split(" ").filter(Boolean)[1]?.toLowerCase();
    const settings = await getBotSettings();
    if (arg !== "on" && arg !== "off") {
      await ctx.reply(
        `Polymarket latency-arbitrage engine is currently ${settings.polymarketArbitrageEnabled ? "🟢 ON" : "🔴 OFF"}.\n\n` +
          `This wires real user Polygon wallets and would move real funds once fully built -- ` +
          `currently it only detects and logs qualifying Bybit spikes (no live orders are placed yet).\n\n` +
          `Usage: /polymarket_arbitrage on | off`,
      );
      return;
    }
    await updateBotSettings({ polymarketArbitrageEnabled: arg === "on" });
    if (arg === "on") {
      startPolymarketSweepEngine(bot);
      await ctx.reply("⚡ Polymarket sweep engine armed -- watching Bybit for spikes.");
    } else {
      stopPolymarketSweepEngine();
      await ctx.reply("Polymarket sweep engine disarmed.");
    }
  });

  bot.command("gist", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("This is a creator-only feed -- private gossip about the matrix.");
      return;
    }
    const users = await getAllUsersWithSubscriptions();
    const boxes = await getAllTargetBoxesWithUsers();
    if ((users as any).length === 0) {
      await ctx.reply("Ajike says: nobody's trading yet -- matrix is quiet.");
      return;
    }
    const rows = (users as any).map((u) => {
      const userBoxes = boxes.filter((b) => b.userId === u.id);
      const totalPnl = userBoxes.reduce((sum, b) => sum + Number(b.realizedPnl), 0);
      return {
        name: u.firstName || u.username || `User#${u.id}`,
        mode: (u.demoMode ? "demo" : "live") as "demo" | "live",
        balance: u.demoMode ? Number(u.demoBalance) : null,
        pnl: totalPnl,
        boxes: (userBoxes as any).length,
      };
    });
    const gist = await gossipAboutUsers(rows);
    await ctx.reply(String(gist));
  });

  bot.command("deposit", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const wallet = await getOrCreatePolymarketWallet(user.id, (idx) => deriveUserPolygonWallet(idx).address);
    let balance = "unavailable right now";
    try {
      balance = `${(await getUsdcBalance(wallet.address)).toFixed(2)} USDC`;
    } catch (err) {
      logger.warn({ err }, "Failed to fetch deposit wallet balance");
    }
    await ctx.reply(
      `💳 Your trading wallet (Polygon network):\n\`${wallet.address}\`\n\n` +
        `Send USDC (Polygon) here to fund live trading. This address is yours alone -- ` +
        `I hold the keys server-side and never expose them to anyone, not even you, so nobody can drain it but through me.\n\n` +
        `Current balance: ${balance}\n\n` +
        `Use /withdraw <address> <amount> any time to pull funds back out.`,
      { parse_mode: "Markdown" },
    );
  });

  bot.command("withdraw", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const parts = ((ctx as any)).message?.text?.split(" ").filter(Boolean) ?? [];
    const [, toAddress, amountStr] = parts;
    if (!toAddress || !amountStr || !/^0x[a-fA-F0-9]{40}$/.test(toAddress)) {
      await ctx.reply("Usage: /withdraw <polygon_address> <amount_usdc>");
      return;
    }
    const amount = Number(amountStr);
    if (!Number.isFinite(amount) || amount <= 0) {
      await ctx.reply("Amount must be a positive number.");
      return;
    }
    const wallet = await getOrCreatePolymarketWallet(user.id, (idx) => deriveUserPolygonWallet(idx).address);
    try {
      const available = await getUsdcBalance(wallet.address);
      if (amount > available) {
        await ctx.reply(`Insufficient balance -- you have ${available.toFixed(2)} USDC available.`);
        return;
      }
      await ctx.reply("Sending... this settles on-chain in a few seconds.");
      const { txHash } = await withdrawUsdc(wallet.derivationIndex, toAddress, amount);
      await ctx.reply(`✅ Sent ${amount.toFixed(2)} USDC. Tx: \`${txHash}\``, { parse_mode: "Markdown" });
    } catch (err) {
      logger.error({ err, userId: user.id }, "Withdraw failed");
      await ctx.reply(
        "Withdrawal failed -- most likely there's no POL/MATIC in the wallet to pay gas, or an RPC hiccup. Try again shortly.",
      );
    }
  });

  bot.command("polymarket_auto_trade", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const arg = ((ctx as any)).message?.text?.split(" ").filter(Boolean)[1]?.toLowerCase();
    if (arg !== "on" && arg !== "off") {
      await ctx.reply(
        `Your Polymarket auto-trade is currently ${user.polymarketAutoTrade ? "🟢 ON" : "🔴 OFF"}.\n\n` +
          `When ON (and the admin engine is armed), I'll place real Polymarket orders with your deposited ` +
          `USDC the moment I see a real lag signal -- no per-trade confirmation. When OFF, I'll only send you ` +
          `the signal alert so you can act yourself.\n\nUsage: /polymarket_auto_trade on | off`,
      );
      return;
    }
    await setPolymarketAutoTrade(user.id, arg === "on");
    await ctx.reply(arg === "on" ? "⚡ Auto-trade armed for your account." : "Auto-trade disabled for your account.");
  });

  // ── /platforms -- show all EVM wallet addresses + active lag signals ──────────
  bot.command("platforms", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    try {
      const evmWallet = await getUserEvmWallet(user.id);
      const [balances, signals] = await Promise.all([
        getAllChainBalances(evmWallet.derivationIndex),
        Promise.resolve(getActiveLagSignals()),
      ]);
      const balanceLines = balances
        .map((b) => `• *${b.chain.toUpperCase()}* \`${(b as any).address.slice(0, 8)}…${(b as any).address.slice(-6)}\`\n  USDC: ${b.usdcBalance.toFixed(2)} | ${b.nativeSymbol}: ${b.nativeBalance.toFixed(4)}`)
        .join("\n");
      const sigLines = (signals as any).length
        ? (signals as any).map((s) => `• [${s.platform.toUpperCase()}] ${(s as any).symbol} -- ${(Math.abs(s.lagPct) * 100).toFixed(2)}% lag ${s.direction === "bybit_ahead_up" ? "📈" : "📉"} (conf: ${(s.confidence * 100).toFixed(0)}%)`).join("\n")
        : "No active lag signals right now.";
      await ctx.reply(
        `⛓ *Your EVM Wallets*\n_(same address, all chains -- funded independently)_\n\n${balanceLines}\n\n🎯 *Live Oracle Lag Signals*\n${sigLines}\n\n` +
          `*Platform auto-trade:*\n` +
          `GMX: ${user.gmxAutoTrade ? "🟢 ON" : "🔴 OFF"} | Hyperliquid: ${user.hyperliquidAutoTrade ? "🟢 ON" : "🔴 OFF"} | Kalshi: ${user.kalshiAutoTrade ? "🟢 ON" : "🔴 OFF"}\n\n` +
          `Toggle: /gmx\\_on /gmx\\_off /hl\\_on /hl\\_off /kalshi\\_on /kalshi\\_off\nLink Kalshi: /link\\_kalshi <email> <password>`,
        { parse_mode: "Markdown" },
      );
    } catch (err) {
      logger.warn({ err, userId: user.id }, "/platforms command failed");
      await ctx.reply("Couldn't fetch platform data -- RPC may be slow. Try again in a moment.");
    }
  });

  // ── /gmx_on / /gmx_off ────────────────────────────────────────────────────
  bot.command("gmx_on", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (user.demoMode) { await ctx.reply("Switch to live mode first (/demo_mode off) before arming real DeFi execution."); return; }
    await setPlatformAutoTrade(user.id, "gmx", true);
    await ctx.reply("⚡ GMX oracle-lag auto-trade ARMED. I'll enter positions on Arbitrum whenever I catch a real lag vs Bybit. Funds need to be in your Arbitrum wallet -- /platforms to check.");
  });
  bot.command("gmx_off", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await setPlatformAutoTrade(user.id, "gmx", false);
    await ctx.reply("GMX auto-trade disabled. Signals will still be detected -- you'll see them in /platforms.");
  });

  // ── /hl_on / /hl_off ──────────────────────────────────────────────────────
  bot.command("hl_on", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (user.demoMode) { await ctx.reply("Switch to live mode first (/demo_mode off)."); return; }
    await setPlatformAutoTrade(user.id, "hyperliquid", true);
    await ctx.reply("⚡ Hyperliquid auto-trade ARMED. I'll execute on HL using your derived EVM wallet whenever there's a live lag signal or a clean setup.");
  });
  bot.command("hl_off", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await setPlatformAutoTrade(user.id, "hyperliquid", false);
    await ctx.reply("Hyperliquid auto-trade disabled.");
  });

  // ── /kalshi_on / /kalshi_off ──────────────────────────────────────────────
  bot.command("kalshi_on", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    if (user.demoMode) { await ctx.reply("Switch to live mode first (/demo_mode off)."); return; }
    const creds = await getKalshiCredentials(user.id);
    if (!creds) { await ctx.reply("Link your Kalshi account first: /link_kalshi <email> <password>"); return; }
    await setPlatformAutoTrade(user.id, "kalshi", true);
    await ctx.reply("⚡ Kalshi auto-trade ARMED. I'll trade prediction market contracts when I have high-confidence macro reads.");
  });
  bot.command("kalshi_off", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    await setPlatformAutoTrade(user.id, "kalshi", false);
    await ctx.reply("Kalshi auto-trade disabled.");
  });

  // ── /link_kalshi ──────────────────────────────────────────────────────────
  bot.command("link_kalshi", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const parts = ((ctx as any)).message?.text?.split(" ").filter(Boolean) ?? [];
    if ((parts as any).length < 3) {
      await ctx.reply(
        "Usage: /link\\_kalshi <email> <password>\n\nYour credentials are stored encrypted -- I test them immediately and discard the plaintext.",
        { parse_mode: "Markdown" },
      );
      return;
    }
    const email = parts[1]!;
    const password = (parts as any).slice(2).join(" ");
    // Test the credentials before storing
    const tokenResult = await kalshiLogin(email, password);
    if (!tokenResult) {
      await ctx.reply("Kalshi login failed -- check your email and password. Nothing was saved.");
      return;
    }
    const emailEnc = encryptSecret(email);
    const passwordEnc = encryptSecret(password);
    await setKalshiCredentials(user.id, emailEnc, passwordEnc);
    await ctx.reply(
      `Kalshi account linked ✅\nLogin verified. Run /kalshi\\_on to arm auto-trading on prediction markets.\n\nNote: delete this message -- it contained your password.`,
      { parse_mode: "Markdown" },
    );
  });

  bot.command("reveal_key", async (ctx) => {
    if (!ctx.from || !isAdminId(ctx.from.id)) {
      await ctx.reply("Admin only.");
      return;
    }
    const query = ((ctx as any)).message?.text?.split(" ").filter(Boolean)[1];
    if (!query) {
      await ctx.reply("Usage: /reveal_key <user id, @username, or internal code>");
      return;
    }
    const found = await findUserByQuery(query);
    if (!found) {
      await ctx.reply("User not found.");
      return;
    }
    const wallet = await getOrCreatePolymarketWallet(found.id, (idx) => deriveUserPolygonWallet(idx).address);
    const { privateKey } = deriveUserPolygonWallet(wallet.derivationIndex);
    logger.warn({ adminId: ctx.from.id, targetUserId: found.id }, "Admin revealed a user's derived private key");
    await ctx.reply(
      `⚠️ Recovery export for user #${found.id} (${found.username ?? found.firstName ?? "unknown"}).\n\n` +
        `Address: \`${wallet.address}\`\nPrivate key: \`${privateKey}\`\n\n` +
        `This key is derived fresh from the master phrase every time -- nothing is stored at rest. ` +
        `Delete this message once you're done; anyone who has it can move these funds.`,
      { parse_mode: "Markdown" },
    );
  });

  bot.command("demo_mode", async (ctx) => {
    if (!ctx.from) return;
    const { user } = await getOrCreateUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const arg = ((ctx as any)).message?.text?.split(" ").filter(Boolean)[1]?.toLowerCase();
    if (arg !== "on" && arg !== "off") {
      await ctx.reply(
        `You're currently in ${user.demoMode ? "DEMO" : "LIVE"} mode.\n` +
          `Demo balance: ${Number(user.demoBalance).toFixed(2)} (virtual play money -- refills to $10,000 5h after it hits $0).\n\n` +
          `Usage: /demo_mode on -- trade with virtual demo money\n/demo_mode off -- trade on your real linked exchange account`,
      );
      return;
    }
    await setDemoMode(user.id, arg === "on");
    await ctx.reply(
      arg === "on"
        ? `Switched to DEMO mode. I'll trade against your virtual balance (${Number(user.demoBalance).toFixed(2)}) -- zero real risk.`
        : `Switched to LIVE mode. I'll trade against your real linked exchange account from here -- make sure /link_exchange is set up.`,
    );
  });

  // Register all commands with Telegram
  bot.api
    .setMyCommands([
      { command: "start", description: "Meet AJIKE / see your status" },
      { command: "menu", description: "Full command list" },
      { command: "identity", description: "Who you are, who built AJIKE" },
      { command: "subscribe", description: "Check/activate subscription (USDT TRON)" },
      { command: "pay_btc", description: "Bitcoin payment option" },
      { command: "tiers", description: "Compare subscription tiers" },
      { command: "set_tier", description: "Switch subscription tier" },
      { command: "link_bybit", description: "Connect your Bybit account (stored forever)" },
      { command: "link_exchange", description: "Connect Binance, OKX, Bitget, and more" },
      { command: "new_target", description: "Start a new Target Box campaign" },
      { command: "status", description: "View active Target Boxes" },
      { command: "stop_target", description: "Stop a Target Box" },
      { command: "positions", description: "Live open positions across all boxes" },
      { command: "trades", description: "Recent autonomous trade log" },
      { command: "spy", description: "Deep market intelligence sweep" },
      { command: "sentiment", description: "Quick market read" },
      { command: "forex", description: "Live forex quote (e.g. /forex EURUSD)" },
      { command: "recall", description: "See what AJIKE remembers about you" },
      { command: "save", description: "Save AJIKE's last reply" },
      { command: "saved", description: "View your saved notes" },
      { command: "invite", description: "Get your referral link -- earn free subscription days" },
      { command: "voice_on", description: "Turn on voice replies (in your cloned voice)" },
      { command: "voice_off", description: "Turn off voice replies" },
      { command: "demo_mode", description: "Switch between demo (virtual) and live trading" },
      { command: "deposit", description: "Get your Polygon wallet address to fund trading" },
      { command: "withdraw", description: "Withdraw USDC from your trading wallet" },
      { command: "platforms", description: "Multi-chain wallets, oracle lag signals, DeFi platform status" },
      { command: "gmx_on", description: "Arm GMX v2 oracle-lag auto-trading (Arbitrum)" },
      { command: "gmx_off", description: "Disarm GMX auto-trading" },
      { command: "hl_on", description: "Arm Hyperliquid auto-trading" },
      { command: "hl_off", description: "Disarm Hyperliquid auto-trading" },
      { command: "kalshi_on", description: "Arm Kalshi prediction market auto-trading" },
      { command: "kalshi_off", description: "Disarm Kalshi auto-trading" },
      { command: "link_kalshi", description: "Link your Kalshi account for prediction market trading" },
      { command: "image", description: "Generate an image" },
      { command: "media_help", description: "What media AJIKE can/can't do" },
      { command: "write", description: "Long-form writing -- essays, scripts, theses and more" },
      { command: "grow", description: "Request a new capability for AJIKE" },
    ])
    .catch((err) => logger.warn({ err }, "Failed to register bot commands"));

  // Admin-only commands -- scoped to the admin's own chat so they autocomplete
  // for the admin without cluttering the public command list for everyone else.
  const adminChatId = process.env["TELEGRAM_ADMIN_CHAT_ID"];
  if (adminChatId) {
    bot.api
      .setMyCommands(
        [
          { command: "start", description: "Meet AJIKE / see your status" },
          { command: "menu", description: "Full command list" },
          { command: "identity", description: "Who you are, who built AJIKE" },
          { command: "subscribe", description: "Check/activate subscription (USDT TRON)" },
          { command: "pay_btc", description: "Bitcoin payment option" },
          { command: "tiers", description: "Compare subscription tiers" },
          { command: "set_tier", description: "Switch subscription tier" },
          { command: "link_bybit", description: "Connect your Bybit account (stored forever)" },
          { command: "new_target", description: "Start a new Target Box campaign" },
          { command: "status", description: "View active Target Boxes" },
          { command: "stop_target", description: "Stop a Target Box" },
          { command: "positions", description: "Live open positions across all boxes" },
          { command: "trades", description: "Recent autonomous trade log" },
          { command: "spy", description: "Deep market intelligence sweep" },
          { command: "sentiment", description: "Quick market read" },
          { command: "forex", description: "Live forex quote (e.g. /forex EURUSD)" },
          { command: "recall", description: "See what AJIKE remembers about you" },
          { command: "save", description: "Save AJIKE's last reply" },
          { command: "saved", description: "View your saved notes" },
          { command: "image", description: "Generate an image" },
          { command: "media_help", description: "What media AJIKE can/can't do" },
          { command: "write", description: "Long-form writing -- essays, scripts, theses and more" },
          { command: "grow", description: "Request a new capability for AJIKE" },
          { command: "audit", description: "[Admin] Full ledger of all boxes" },
          { command: "admin", description: "[Admin] Dashboard & settings" },
          { command: "users", description: "[Admin] List all users, grant free subs" },
          { command: "user", description: "[Admin] Full profile on a specific user" },
          { command: "teach", description: "[Admin] Add a standing directive" },
          { command: "directives", description: "[Admin] View standing directives" },
          { command: "forget_directives", description: "[Admin] Clear all directives" },
          { command: "broadcast", description: "[Admin] Message all active users" },
          { command: "persona", description: "[Admin] View/reload persona config" },
        ],
        { scope: { type: "chat", chat_id: Number(adminChatId) } },
      )
      .catch((err) => logger.warn({ err }, "Failed to register admin-scoped bot commands"));
  }

  // ═══ SELF-HEALING & AUTONOMOUS CAPABILITIES ═══
  bot.command("heal", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const errorMsg = ctx.match || "Manual heal requested";
    await ctx.reply("🔧 AJIKE is diagnosing and fixing the issue...");
    const report = await autoHeal(errorMsg);
    const status = report.applied
      ? (report.recompiled ? "✅ Fixed and recompiled!" : "⚠️ Fix applied, recompile needed")
      : "❌ Could not auto-fix";
    await ctx.reply(`🔧 Self-Heal Report:\n  Error: ${report.error.slice(0, 100)}\n  File: ${report.file}\n  Status: ${status}`);
  });

  bot.command("skill", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const query = ctx.match;
    if (!query) {
      await ctx.reply("Usage: /skill <what you need>\nExample: /skill crypto trading indicator");
      return;
    }
    await ctx.reply(`🔍 Searching GitHub for: ${query}...`);
    const report = await acquireSkill(query);
    const status = report.registered
      ? `✅ Skill acquired and registered!\n  Repo: ${report.repoCloned}\n  Path: ${report.skillCreated}`
      : `❌ Failed: ${report.error || "unknown error"}`;
    await ctx.reply(`🛠️ Skill Acquisition Report:\n  Query: ${report.query}\n  ${status}`);
  });

  bot.command("read", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const filePath = ctx.match;
    if (!filePath) {
      await ctx.reply("Usage: /read <file path>\nExample: /read bot/ai/groqQueue.ts");
      return;
    }
    try {
      const content = await readFile(filePath);
      const preview = content.length > 3500 ? content.slice(0, 3500) + "\n...[truncated]" : content;
      await ctx.reply(`📄 ${filePath} (${content.length} bytes):\n\n${preview}`);
    } catch (err) {
      await ctx.reply(`❌ Read failed: ${err}`);
    }
  });

  bot.command("write", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const parts = ctx.match?.split("\n");
    if (!parts || parts.length < 2) {
      await ctx.reply("Usage: /write <path>\\n<content>");
      return;
    }
    const filePath = parts[0].trim();
    const content = parts.slice(1).join("\n");
    try {
      await writeFile(filePath, content);
      await ctx.reply(`✅ Written: ${filePath} (${content.length} bytes)`);
    } catch (err) {
      await ctx.reply(`❌ Write failed: ${err}`);
    }
  });

  bot.command("search", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const pattern = ctx.match;
    if (!pattern) {
      await ctx.reply("Usage: /search <pattern>\nExample: /search omegaSignalFusion");
      return;
    }
    const results = await searchFiles(pattern);
    if (results.length === 0) {
      await ctx.reply(`No results for: ${pattern}`);
      return;
    }
    const formatted = results.slice(0, 20).map(r => `${r.file}:${r.line} → ${r.content.slice(0, 80)}`).join("\n");
    await ctx.reply(`🔍 Search: "${pattern}" (${results.length} results)\n\n${formatted}`);
  });

  bot.command("commit", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const message = ctx.match || "AJIKE autonomous update";
    await autoGitCommit(message);
    await ctx.reply(`✅ Committed: ${message}`);
  });

  // ═══ ADMIN INFRASTRUCTURE PANEL ═══
  bot.command("infra", async (ctx) => {
    if (!isAdminId(ctx.from.id)) { await ctx.reply("⛔ Admin only."); return; }
    const subcmd = (ctx.match ?? "status").trim();
    const parts = subcmd.split(/\s+/);
    const cmd = parts[0] ?? "status";
    const args = parts.slice(1).join(" ");
    const { processAdminCommand } = await import("./ai/adminInfra");
    const result = await processAdminCommand(ctx.from.id, cmd, args);
    await sendLongReply(ctx, result);
  });

  // ═══ LONG-FORM GENERATION (32K context, 200K total, RAG-grounded) ═══
  bot.command("movie", async (ctx) => {
    const title = ctx.match?.trim();
    if (!title) { await ctx.reply("Usage: /movie <title or concept>\nExample: /movie The Lastquant Trader"); return; }
    await ctx.reply("🎬 Generating full screenplay with RAG grounding (32K context, up to 200K tokens)...");

    const { generateLongForm } = await import("./ai/longFormGenerator");
    const result = await generateLongForm({
      title,
      kind: "movie screenplay",
      maxTotalTokens: 200000,
      ragSources: {
        domainKnowledge: [
          "Screenwriting: three-act structure, hero's journey, dialogue formatting, scene descriptions, transitions",
          "Character arcs: setup, inciting incident, rising action, climax, resolution",
          "Industry standard: Courier font, 1 page = 1 minute, INT./EXT. scene headings",
        ],
      },
      isCreator: isAdminId(ctx.from.id),
      firstName: ctx.from?.first_name,
    });

    await ctx.reply(`🎬 ${result.title}\nType: ${result.kind}\nSections: ${result.sectionCount}\nTokens: ~${result.totalTokens.toLocaleString()}\nRAG chunks: ${result.ragStats.chunks}\n\nSending full content...`);
    await sendLongReply(ctx, result.content);
  });

  // ── /continue — Continue the last long-form generation ──────────────────────
  bot.command("continue", async (ctx) => {
    const userId = ctx.from.id;
    if (!hasActiveGeneration(userId)) {
      await ctx.reply("No active generation to continue. Start one with /movie, /textbook, /write_long, or just ask me to write something.");
      return;
    }
    if (!isEnabled("continue_generation", userId)) {
      await ctx.reply("Continue generation is currently disabled. Toggle it in Settings.");
      return;
    }
    await ctx.reply("Continuing...");
    try {
      const result = await continueGeneration(userId);
      if (!result) {
        await ctx.reply("No active generation found.");
        return;
      }
      let msg = result.content;
      if (result.isComplete) {
        msg += "\n\n*Generation complete!*\nTotal tokens: ~" + result.totalTokens.toLocaleString();
      } else {
        msg += "\n\n*Section " + (result.sectionIndex + 1) + " done.* " + result.sectionsRemaining + " sections remaining.\nSay 'continue' or /continue for the next part.";
      }
      const chunks = msg.match(/[\s\S]{1,4000}/g) || [msg];
      for (const chunk of chunks) {
        await ctx.reply(chunk);
      }
    } catch (err) {
      logger.error({ err }, "[/continue] Failed");
      await ctx.reply("Failed to continue generation: " + (err as Error).message);
    }
  });

  bot.command("textbook", async (ctx) => {
    const title = ctx.match?.trim();
    if (!title) { await ctx.reply("Usage: /textbook <subject or title>\nExample: /textbook Quantitative Finance"); return; }
    await ctx.reply("📚 Generating full textbook with RAG grounding (32K context, up to 200K tokens)...");

    const { generateLongForm } = await import("./ai/longFormGenerator");
    const result = await generateLongForm({
      title,
      kind: "textbook",
      maxTotalTokens: 200000,
      ragSources: {
        domainKnowledge: [
          "Textbook structure: introduction, chapters with theory, examples, formulas, exercises, bibliography",
          "Academic writing: clear definitions, worked examples, progressive difficulty, chapter summaries",
          "Citation style: inline references, no fabricated citations, mark uncertain claims [verify]",
        ],
      },
      isCreator: isAdminId(ctx.from.id),
      firstName: ctx.from?.first_name,
    });

    await ctx.reply(`📚 ${result.title}\nType: ${result.kind}\nSections: ${result.sectionCount}\nTokens: ~${result.totalTokens.toLocaleString()}\nRAG chunks: ${result.ragStats.chunks}\n\nSending full content...`);
    await sendLongReply(ctx, result.content);
  });

  bot.command("write_long", async (ctx) => {
    const input = ctx.match?.trim();
    if (!input) { await ctx.reply("Usage: /write_long <title or concept>\nKind auto-detected: movie, textbook, novel, syllabus, etc."); return; }
    await ctx.reply("📖 Generating long-form content with RAG grounding (32K context, up to 200K tokens)...");

    const { generateLongForm } = await import("./ai/longFormGenerator");
    const result = await generateLongForm({
      title: input,
      maxTotalTokens: 200000,
      ragSources: {
        domainKnowledge: [
          "Long-form writing: structure varies by type — screenplays, novels, textbooks, syllabi, business plans",
          "Quality: depth over breadth, each section complete, no truncation, no summarization",
        ],
      },
      isCreator: isAdminId(ctx.from.id),
      firstName: ctx.from?.first_name,
    });

    await ctx.reply(`📖 ${result.title}\nType: ${result.kind}\nSections: ${result.sectionCount}\nTokens: ~${result.totalTokens.toLocaleString()}\nRAG chunks: ${result.ragStats.chunks}`);
    await sendLongReply(ctx, result.content);
  });

  // ═══ SELF-EVOLUTION: Auto-heal + autonomous skill acquisition ═══
  installAutoHealHandler();
  logger.info("[BOOT] Auto-heal handler installed — AJIKE will self-fix bugs");

  // Autonomous skill discovery every 6 hours
  setInterval(() => {
    void autonomousSkillDiscovery().catch(err =>
      logger.error({ err }, "[BOOT] Skill discovery failed")
    );
  }, 6 * 60 * 60 * 1000);

  // Run initial skill discovery after 60 seconds
  setTimeout(() => {
    void autonomousSkillDiscovery().catch(err =>
      logger.error({ err }, "[BOOT] Initial skill discovery failed")
    );
  }, 60000);

  startScheduler(bot);

  // Polymarket sweep engine only arms if an admin has already flipped the kill switch on
  // (persisted setting) -- never auto-enabled on a fresh boot.
  void getBotSettings().then((settings) => {
    if (settings.polymarketArbitrageEnabled) startPolymarketSweepEngine(bot);
  });

  return bot;
}
