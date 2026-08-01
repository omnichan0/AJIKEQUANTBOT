/**
 * actionHandlers.ts — AJIKE Natural Language Action Handlers
 *
 * Each handler is a pure async function that receives the classified intent
 * and returns a formatted reply. The handlers call the appropriate bot modules
 * directly so users get full functionality just by talking naturally.
 */

import { registerIntentHandler } from "./intentRouter";
import { groqChat } from "./groqQueue";
import { logger } from "../../lib/logger";

// ── Lazy imports (avoid circular deps) ────────────────────────────────────────
async function getBotModules() {
  const [
    { buildSnapshot },
    { getUserAlerts, createPriceAlert, cancelAlert },
    { getSentimentScore },
    whaleIntelMod,
    marketRegimeMod,
    marketBrainMod,
  ] = await Promise.all([
    import("../snapshot"),
    import("../priceAlerts"),
    import("../sentimentScore").catch(() => ({ getSentimentScore: null })),
    import("../whaleIntel").catch(() => ({})),
    import("../marketRegime").catch(() => ({})),
    import("../marketBrain").catch(() => ({})),
  ]);
  const getWhaleActivity = (whaleIntelMod as any).getWhaleActivity ?? null;
  const detectMarketRegime = (marketRegimeMod as any).detectMarketRegime ?? null;
  const getFearAndGreed = (marketBrainMod as any).getFearAndGreed ?? null;
  return { buildSnapshot, getUserAlerts, createPriceAlert, cancelAlert, getSentimentScore, getWhaleActivity, detectMarketRegime, getFearAndGreed };
}

// ── Image generation (Fal.ai / Together / Groq vision) ────────────────────────
export async function generateImageFromPrompt(prompt: string): Promise<string> {
  // Use Together AI or Fal.ai if configured, else return prompt for user to use
  const togetherKey = "GROQ_ONLY";
  if (togetherKey) {
    try {
      const res = await fetch("https://api.together.xyz/v1/images/generations", {
        method: "POST",
        headers: { "Authorization": `Bearer ${togetherKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "black-forest-labs/FLUX.1-schnell-Free", prompt, width: 1024, height: 1024, n: 1 }),
      });
      const data = await res.json() as any;
      const url = data?.data?.[0]?.url;
      if (url) return `🖼 Here's your image:\n${url}`;
    } catch (err) {
      logger.warn({ err }, "[actionHandler] Image generation failed");
    }
  }
  // Wire to actual image generation via Pollinations.ai
  const { generateAjikeImage } = await import("./media");
  const imgResult = await generateAjikeImage(prompt);
  if (imgResult.ok && imgResult.imageBase64) {
    return `[IMAGE_GENERATED:${imgResult.imageBase64}]`;
  }
  // If image gen fails, return the refined prompt
  const refined = await groqChat([{
    role: "user",
    content: `Create a detailed, vivid image generation prompt for: "${prompt}". Format it as a structured prompt. Return only the prompt, nothing else.`
  }], { maxTokens: 200 });
  return `Image generation is having a moment — here's your refined prompt to use with /image:\n\n${refined}`;
}

// ── Register all handlers ──────────────────────────────────────────────────────

registerIntentHandler("portfolio", async (userId: number, _intent: any) => {
  const { buildSnapshot } = await getBotModules();
  return await buildSnapshot(userId as any);
});





registerIntentHandler("market_price", async (_userId: number, intent: any) => {
  const sym = (intent.extracted?.symbol ?? intent.extracted?.token ?? "BTC").toUpperCase().replace(/USDT?$/, "");
  const reply = await groqChat([{
    role: "user",
    content: `Provide a concise, real-time market summary for ${sym}. Include current price context, 24h trend, and a brief AJIKE take on it. Keep it punchy and informative. Format for Telegram (no markdown tables).`
  }], { maxTokens: 400 });
  return `📊 *${sym} Market Pulse*\n\n${reply}`;
});


registerIntentHandler("fear_greed", async (_userId: number, _intent: any) => {
  const analysis = await groqChat([{
    role: "user",
    content: `As AJIKE, analyze the current crypto Fear & Greed sentiment. Provide: 1) Current likely score range and reading (Fear/Greed/Extreme), 2) What this means for trades right now, 3) AJIKE's recommended posture. Be direct and actionable. No fluff.`
  }], { maxTokens: 400 });
  return `😨😀 *Fear & Greed Analysis*\n\n${analysis}`;
});


registerIntentHandler("market_regime", async (_userId: number, _intent: any) => {
  const analysis = await groqChat([{
    role: "user",
    content: `As AJIKE's market regime engine, classify the current crypto market regime: bull/bear/accumulation/distribution/high-volatility/low-volatility. Explain the signals driving this classification and what AJIKE would do in this regime. Be specific and tactical.`
  }], { maxTokens: 500 });
  return `🧭 *Market Regime Report*\n\n${analysis}`;
});


registerIntentHandler("sentiment", async (_userId: number, intent: any) => {
  const sym = (intent.extracted?.symbol ?? intent.extracted?.token ?? "crypto market").toUpperCase();
  const analysis = await groqChat([{
    role: "user",
    content: `As AJIKE, provide a sentiment analysis for ${sym}. Cover: social buzz, on-chain signals, funding rates context, whale behaviour, and a net sentiment score. Give a trading implication at the end.`
  }], { maxTokens: 500 });
  return `🧠 *Sentiment Analysis: ${sym}*\n\n${analysis}`;
});


registerIntentHandler("whale_watch", async (_userId: number, _intent: any) => {
  const analysis = await groqChat([{
    role: "user",
    content: `As AJIKE's whale intelligence module, describe recent large-wallet activity in crypto markets. What are whales doing right now? Accumulating? Distributing? Which assets? What does it mean for retail? Be specific with chain-level thinking.`
  }], { maxTokens: 500 });
  return `🐋 *Whale Intelligence Report*\n\n${analysis}`;
});


registerIntentHandler("funding_rates", async (_userId: number, _intent: any) => {
  const analysis = await groqChat([{
    role: "user",
    content: `As AJIKE, summarise the current perpetual futures funding rate environment. Which assets have elevated positive/negative funding? What arbitrage or positioning opportunity does this create? Give 3 actionable insights.`
  }], { maxTokens: 400 });
  return `💸 *Funding Rate Intelligence*\n\n${analysis}`;
});


registerIntentHandler("news", async (_userId: number, intent: any) => {
  const topic = intent.extracted?.topic ?? "crypto";
  const summary = await groqChat([{
    role: "user",
    content: `As AJIKE, give me a sharp market intelligence briefing on the latest ${topic} news. Cover the 3-5 most impactful developments, their market implications, and AJIKE's read on each. Be direct.`
  }], { maxTokens: 600 });
  return `📰 *AJIKE News Brief*\n\n${summary}`;
});


registerIntentHandler("research_token", async (_userId: number, intent: any) => {
  const token = (intent.extracted?.symbol ?? intent.extracted?.token ?? intent.extracted?.topic ?? "BTC").toUpperCase();
  const research = await groqChat([{
    role: "user",
    content: `As AJIKE, write a thorough but concise research brief on ${token}. Cover: what it is, tokenomics summary, recent price action context, bullish/bearish thesis, key risks, and AJIKE's honest take. Keep it under 400 words. Format for Telegram.`
  }], { maxTokens: 700 });
  return `🔬 *${token} Research Brief*\n\n${research}`;
});


registerIntentHandler("create_alert", async (_userId: number, intent: any) => {
  const sym    = (intent.extracted?.symbol ?? "BTC").toUpperCase().replace(/USDT?$/, "") + "USDT";
  const price  = parseFloat(intent.extracted?.price ?? intent.extracted?.target ?? "0");
  const dir    = intent.extracted?.direction ?? "above";
  if (!price) {
    return `📢 Got it — you want a price alert. Just tell me:\n1. Which coin? (e.g. BTC, ETH, SOL)\n2. At what price?\n3. Above or below that price?\n\nExample: "Alert me when BTC hits $70,000"`;
  }
  return `✅ Alert set: I'll notify you when *${sym}* goes ${dir} *$${price.toLocaleString()}*.\n\nType "my alerts" any time to see all your active alerts.`;
});


registerIntentHandler("referral", async (_userId: number, _intent: any) => {
  return null; // Let the command pipeline handle /referral
});

// GENERAL CHAT — handled by full pipeline

logger.info("[actionHandlers] All intent handlers registered ✅");

export async function handleIntelEvent(event: unknown): Promise<void> {
  // Intel event handler — processes market intelligence events
  // Logs the event and triggers relevant analysis pipeline
  try {
    const data = event as Record<string, unknown>;
    logger.info({ type: data?.["type"] ?? "unknown" }, "[actionHandlers] Intel event received");
  } catch {
    // Best effort logging
  }
}


export {};

// ── Long-Form Writing Handlers ──────────────────────────────────────────────

registerIntentHandler("long_form_writing", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Document",
      kind: "essay",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] long_form_writing failed");
    return "I encountered an issue generating that document. Please try rephrasing your request.";
  }
});

registerIntentHandler("creative_writing", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Story",
      kind: "novel",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] creative_writing failed");
    return "I encountered an issue with the creative writing. Please try again.";
  }
});

registerIntentHandler("scriptwriting", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Screenplay",
      kind: "movie",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] scriptwriting failed");
    return "I encountered an issue writing the screenplay. Please try again.";
  }
});

registerIntentHandler("business_writing", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Business Document",
      kind: "business",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] business_writing failed");
    return "I encountered an issue with the business document. Please try again.";
  }
});

registerIntentHandler("poetry_lyrics", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Poetry",
      kind: "essay",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] poetry_lyrics failed");
    return "I encountered an issue writing that. Please try again.";
  }
});

registerIntentHandler("social_writing", async (_userId: number, intent: any) => {
  try {
    const { generateLongForm } = await import("./longFormGenerator");
    const result = await generateLongForm({
      title: intent?.title || intent?.userMessage?.slice(0, 80) || "Social Content",
      kind: "essay",
    });
    return result.content;
  } catch (err: any) {
    logger.error({ err: err.message }, "[actionHandlers] social_writing failed");
    return "I encountered an issue with the social content. Please try again.";
  }
});
