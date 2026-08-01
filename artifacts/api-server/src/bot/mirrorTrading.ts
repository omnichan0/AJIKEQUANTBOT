/**
 * Feature N13 — Mirror Trading
 * Links any two user accounts. Every trade user A makes,
 * user B mirrors it proportionally. Operator+ feature.
 * B can set max size cap, allowed symbols, and max drawdown before mirror stops.
 */



import { logger }      from "../lib/logger";

interface MirrorLink {
  leaderId: number; followerId: number;
  sizePct: number;   // % of leader's trade size to copy (1-100)
  allowedSymbols: string[] | "all";
  maxDrawdownPct: number;
  currentDrawdown: number;
  isActive: boolean;
  createdAt: Date;
}

const mirrorLinks: MirrorLink[] = [];

export function createMirrorLink(
  leaderId: number, followerId: number, sizePct: number,
  allowedSymbols: string[] | "all" = "all", maxDrawdown = 15
): MirrorLink {
  const existing = mirrorLinks.find(l => l.leaderId === leaderId && l.followerId === followerId);
  if (existing) { existing.isActive = true; return existing; }
  const link: MirrorLink = { leaderId, followerId, sizePct, allowedSymbols, maxDrawdownPct: maxDrawdown, currentDrawdown: 0, isActive: true, createdAt: new Date() };
  mirrorLinks.push(link);
  logger.info({ leaderId, followerId, sizePct }, "[mirrorTrading] Link created");
  return link;
}

export function breakMirrorLink(leaderId: number, followerId: number): void {
  const link = mirrorLinks.find(l => l.leaderId === leaderId && l.followerId === followerId);
  if (link) link.isActive = false;
}

export interface MirrorSignal {
  followerId: number; symbol: string; side: "Buy" | "Sell";
  sizeUsdt: number; reason: string;
}

export function getMirrorSignals(
  leaderId: number, symbol: string, side: "Buy" | "Sell", leaderSizeUsdt: number, reason: string
): MirrorSignal[] {
  return mirrorLinks
    .filter(l => l.leaderId === leaderId && l.isActive)
    .filter(l => l.allowedSymbols === "all" || l.allowedSymbols.includes(symbol))
    .filter(l => l.currentDrawdown < l.maxDrawdownPct)
    .map(l => ({
      followerId: l.followerId,
      symbol, side,
      sizeUsdt: leaderSizeUsdt * (l.sizePct / 100),
      reason: `[MIRROR of ${leaderId}] ${reason}`,
    }));
}

export function recordMirrorPnl(leaderId: number, followerId: number, pnlPct: number): void {
  const link = mirrorLinks.find(l => l.leaderId === leaderId && l.followerId === followerId);
  if (!link) return;
  if (pnlPct < 0) link.currentDrawdown += Math.abs(pnlPct);
  else link.currentDrawdown = Math.max(0, link.currentDrawdown - pnlPct);
  if (link.currentDrawdown >= link.maxDrawdownPct) {
    link.isActive = false;
    logger.warn({ leaderId, followerId, drawdown: link.currentDrawdown }, "[mirrorTrading] Auto-stopped: max drawdown hit");
  }
}

export function getMirrorFollowers(userId: number): MirrorLink[] {
  return mirrorLinks.filter(l => l.leaderId === userId && l.isActive);
}

export function formatMirrorStatus(userId: number): string {
  const following = mirrorLinks.filter(l => l.followerId === userId && l.isActive);
  const leading   = getMirrorFollowers(userId);
  if (!following.length && !leading.length) return "No mirror trading links active.";
  const lines = [
    ...following.map(l => `Copying: User #${l.leaderId} at ${l.sizePct}% size`),
    ...leading.map(l => `Being copied by: User #${l.followerId} at ${l.sizePct}% size`),
  ];
  return `🔁 *Mirror Trading*\n\n${lines.join("\n")}`;
}
