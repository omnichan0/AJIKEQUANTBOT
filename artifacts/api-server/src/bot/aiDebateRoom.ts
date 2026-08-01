/**
 * Feature 40 — AI Debate Room (Bull vs Bear vs Neutral)
 * Three AJIKE personas debate any trade idea simultaneously.
 * All three run in parallel via groqQueue (different prompts).
 * User reads the debate and decides.
 * Works for ANY asset, ANY market condition.
 */
import { groqChat } from "./groqQueue";


interface DebatePosition { persona: "BULL" | "BEAR" | "NEUTRAL"; argument: string; score: number; }
interface DebateResult { topic: string; positions: DebatePosition[]; verdict: string; }

export async function runDebate(topic: string, symbol: string): Promise<DebateResult> {
  const context = `Asset: ${symbol.replace("USDT","")} — Topic: ${topic}`;

  // All 3 run in parallel
  const [bull, bear, neutral] = await Promise.all([
    groqChat([
      { role: "system", content: "You are AJIKE-BULL. You are aggressively bullish. Make the strongest possible bullish case. 3 specific arguments. Be direct, cite specific catalysts." },
      { role: "user",   content: context }
    ], { maxTokens: 1000, priority: 1 }),

    groqChat([
      { role: "system", content: "You are AJIKE-BEAR. You are aggressively bearish. Make the strongest possible bearish case. 3 specific arguments. Be direct, cite specific risks." },
      { role: "user",   content: context }
    ], { maxTokens: 1000, priority: 1 }),

    groqChat([
      { role: "system", content: "You are AJIKE-NEUTRAL. You weigh both sides objectively. Identify the most decisive factor. One clear recommendation based purely on data." },
      { role: "user",   content: context }
    ], { maxTokens: 800, priority: 1 }),
  ]);

  const verdict = await groqChat([
    { role: "system", content: "You are AJIKE moderating a trading debate. Give a final one-sentence verdict." },
    { role: "user",   content: `Bull said: ${bull}\nBear said: ${bear}\nNeutral said: ${neutral.slice(0,150)}\n\nVerdict?` }
  ], { maxTokens: 80, priority: 2 });

  return {
    topic, positions: [
      { persona: "BULL",    argument: bull,    score: 0 },
      { persona: "BEAR",    argument: bear,    score: 0 },
      { persona: "NEUTRAL", argument: neutral, score: 0 },
    ], verdict,
  };
}

export function formatDebate(d: DebateResult): string {
  return (
    `⚔️ *Debate: ${d.topic}*\n\n` +
    `🟢 *BULL:*\n${d.positions[0].argument}\n\n` +
    `🔴 *BEAR:*\n${d.positions[1].argument}\n\n` +
    `⚪ *NEUTRAL:*\n${d.positions[2].argument}\n\n` +
    `🏆 *Verdict:* ${d.verdict}`
  );
}
