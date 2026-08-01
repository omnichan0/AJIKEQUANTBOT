/**
 * F068 — Live Strategy Tournaments
 * Weekly competition with virtual $10K demo. Winner gets 1 month free.
 * Tracks all participants in real-time leaderboard.
 */


interface Tournament { id: string; name: string; startDate: Date; endDate: Date; startBalance: number; participants: Map<number, { balance: number; trades: number; rank: number }>; prize: string; }

const tournaments = new Map<string, Tournament>();

export function createTournament(name: string, durationDays: number, prize = "1 month free"): Tournament {
  const t: Tournament = { id: `tourney_${Date.now()}`, name, startDate: new Date(), endDate: new Date(Date.now() + durationDays * 86400000), startBalance: 10000, participants: new Map(), prize };
  tournaments.set(t.id, t);
  return t;
}

export function joinTournament(tournamentId: string, userId: number): boolean {
  const t = tournaments.get(tournamentId);
  if (!t || Date.now() > t.endDate.getTime()) return false;
  t.participants.set(userId, { balance: t.startBalance, trades: 0, rank: 0 });
  return true;
}

export function updateTournamentBalance(tournamentId: string, userId: number, newBalance: number): void {
  const t = tournaments.get(tournamentId);
  const p = t?.participants.get(userId);
  if (p) { p.balance = newBalance; p.trades++; }
  // Recalculate ranks
  if (t) {
    const sorted = [...t.participants.entries()].sort((a, b) => b[1].balance - a[1].balance);
    sorted.forEach(([uid], i) => { const pp = t.participants.get(uid); if (pp) pp.rank = i + 1; });
  }
}

export function formatTournamentLeaderboard(tournamentId: string): string {
  const t = tournaments.get(tournamentId);
  if (!t) return "Tournament not found.";
  const sorted = [...t.participants.entries()].sort((a,b) => b[1].balance - a[1].balance).slice(0, 10);
  const lines = sorted.map(([uid, p]) => `#${p.rank} Trader ${String(uid).slice(-4)}: $${p.balance.toFixed(0)} (${p.trades} trades)`);
  const daysLeft = Math.max(0, (t.endDate.getTime() - Date.now()) / 86400000);
  return `🏆 *${t.name}*\nEnds in ${daysLeft.toFixed(1)} days · Prize: ${t.prize}\n\n${lines.join("\n")}`;
}
