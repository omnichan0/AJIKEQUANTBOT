/**
 * Feature 25 — Usage-Based API Billing
 * Pay-per-call at $0.001/request instead of fixed monthly.
 * Wallet auto-tops up when balance drops below $5.
 */


import { logger }      from "../lib/logger";

const PRICE_PER_CALL  = 0.001; // USD
const LOW_BALANCE_THRESHOLD = 5.00;
const balances = new Map<number, number>(); // keyId → balance in USDT

export function getBalance(keyId: number): number {
  return balances.get(keyId) ?? 0;
}

export function topUp(keyId: number, amountUsdt: number) {
  balances.set(keyId, (balances.get(keyId) ?? 0) + amountUsdt);
  logger.info({ keyId, amountUsdt }, "[usageBilling] Topped up");
}

export function deductCall(keyId: number): { ok: boolean; remaining: number } {
  const bal = balances.get(keyId) ?? 0;
  if (bal < PRICE_PER_CALL) return { ok: false, remaining: bal };
  const newBal = bal - PRICE_PER_CALL;
  balances.set(keyId, newBal);
  return { ok: true, remaining: newBal };
}

export function needsTopUp(keyId: number): boolean {
  return (balances.get(keyId) ?? 0) < LOW_BALANCE_THRESHOLD;
}

export function getUsageReport(keyId: number, requestCount: number): string {
  const balance = getBalance(keyId);
  const spent   = requestCount * PRICE_PER_CALL;
  return (
    `💳 *API Usage Report*\n\n` +
    `Total calls: ${requestCount}\n` +
    `Total spent: $${spent.toFixed(4)}\n` +
    `Balance: $${balance.toFixed(4)}\n` +
    `Rate: $0.001 per call\n\n` +
    `${needsTopUp(keyId) ? "⚠️ Low balance — top up to continue." : "✅ Balance healthy."}`
  );
}
