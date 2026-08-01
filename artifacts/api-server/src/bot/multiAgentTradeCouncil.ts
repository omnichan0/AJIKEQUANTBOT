/**
 * F105 — Multi-Agent Trade Council
 * 5 AI personas vote on every signal: Momentum, Value, Contrarian, Macro, Quant.
 * Signal only fires if 3/5 agree.
 */
import { groqChat } from "./groqQueue";
const PERSONAS = [
  { name: "Momentum", style: "momentum trader who loves breakouts and trend-following" },
  { name: "Value",     style: "fundamental value investor who focuses on undervaluation" },
  { name: "Contrarian", style: "contrarian who fades consensus and loves mean reversion" },
  { name: "Macro",    style: "macro trader who focuses on central banks, correlations, and flows" },
  { name: "Quant",    style: "quantitative researcher who trusts only backtested statistical signals" },
];
export async function runTradeCouncil(symbol: string, signal: string): Promise<{ votes: Record<string, "yes"|"no">; approved: boolean; rationale: string }> {
  const voteResults = await Promise.all(
    PERSONAS.map(p => groqChat([
      { role: "system", content: `You are a ${p.style}. Vote YES or NO on this trade signal. Return JSON: { vote: "yes", reason: "..." }` },
      { role: "user", content: `Signal: ${signal} on ${symbol}` }
    ], { maxTokens: 80, priority: 1 }).then(raw => {
      const m = raw.match(/\{[\s\S]*?\}/);
      try { return { name: p.name, ...(m ? JSON.parse(m[0]) : { vote: "no", reason: "Insufficient data" }) }; }
      catch { return { name: p.name, vote: "no", reason: "Parse error" }; }
    }))
  );
  const votes: Record<string, "yes"|"no"> = {};
  for (const v of voteResults) votes[v.name] = v.vote;
  const yesCount = Object.values(votes).filter(v => v === "yes").length;
  const approved = yesCount >= 3;
  const rationale = voteResults.map(v => `${v.name}: ${v.vote?.toUpperCase()} — ${v.reason?.slice(0,50)}`).join("\n");
  return { votes, approved, rationale };
}
export function formatCouncilVote(symbol: string, result: Awaited<ReturnType<typeof runTradeCouncil>>): string {
  const yea = Object.values(result.votes).filter(v=>v==="yes").length;
  return `🏛️ *Trade Council: ${symbol.replace("USDT","")}*\n\n${result.approved ? "✅ APPROVED ("+yea+"/5)" : "❌ REJECTED ("+yea+"/5)"}\n\n${result.rationale}`;
}
