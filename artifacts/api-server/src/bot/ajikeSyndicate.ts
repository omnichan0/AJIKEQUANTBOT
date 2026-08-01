/**
 * F066 — AJIKE Social Syndicate
 * Opt-in group where top 10 users' strategies are shared anonymously.
 * Members see signals from the best traders + vote on them.
 */
import { db }          from "@workspace/db";
import { tradesTable } from "@workspace/db";
import { gte }     from "drizzle-orm";


interface SyndicateSignal { fromRank: number; symbol: string; side: "Buy"|"Sell"; entry: number; confidence: number; votes: number; postedAt: Date; }
const syndicateSignals: SyndicateSignal[] = [];

export async function getSyndicateMembers(): Promise<{ rank: number; userId: number }[]> {
  const monthAgo = new Date(Date.now() - 30*86400000);
  const trades = await db.select({ userId: (tradesTable as any).userId, pnl: tradesTable.pnl }).from(tradesTable).where(gte(tradesTable.createdAt, monthAgo));
  const grouped: Record<number, number> = {};
  for (const t of trades) { if (t.userId) grouped[t.userId] = (grouped[t.userId] ?? 0) + Number(t.pnl ?? 0); }
  return Object.entries(grouped).sort((a,b) => Number(b[1]) - Number(a[1])).slice(0,10).map(([id], i) => ({ rank: i+1, userId: Number(id) }));
}

export function publishSyndicateSignal(rank: number, symbol: string, side: "Buy"|"Sell", entry: number, confidence: number): void {
  syndicateSignals.unshift({ fromRank: rank, symbol, side, entry, confidence, votes: 0, postedAt: new Date() });
  if (syndicateSignals.length > 50) syndicateSignals.splice(50);
}

export function voteSyndicateSignal(index: number): void {
  if (syndicateSignals[index]) syndicateSignals[index].votes++;
}

export function formatSyndicateSignal(s: SyndicateSignal): string {
  return `🏛️ *Syndicate Signal — Rank #${s.fromRank} Trader*\n\n${s.side === "Buy" ? "🟢" : "🔴"} ${s.symbol.replace("USDT","")} ${s.side}\nEntry: $${s.entry.toLocaleString()}\nConfidence: ${s.confidence}%\n👍 ${s.votes} votes\n\n_Vote: /syndicate_vote to boost this signal_`;
}

export function getLatestSyndicateSignals(n=5): SyndicateSignal[] { return syndicateSignals.slice(0,n); }
