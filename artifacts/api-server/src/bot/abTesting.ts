/**
 * Feature 6 — A/B Testing Engine
 * Runs two versions of any prompt or strategy in parallel.
 * Tracks which version produces better outcomes (wins, user satisfaction).
 * After 48h promotes the winner permanently.
 */


import { logger } from "../lib/logger";

export interface Variant { id: "A" | "B"; config: Record<string, any>; wins: number; trials: number; }

const activeTests = new Map<string, { A: Variant; B: Variant; startedAt: number; name: string }>();

export function startAbTest(testName: string, configA: Record<string, any>, configB: Record<string, any>) {
  activeTests.set(testName, {
    name: testName,
    A: { id: "A", config: configA, wins: 0, trials: 0 },
    B: { id: "B", config: configB, wins: 0, trials: 0 },
    startedAt: Date.now(),
  });
  logger.info({ testName }, "[abTesting] Test started");
}

export function getVariant(testName: string, userId: number): Variant | null {
  const test = activeTests.get(testName);
  if (!test) return null;
  return userId % 2 === 0 ? test.A : test.B;
}

export function recordOutcome(testName: string, variantId: "A" | "B", won: boolean) {
  const test = activeTests.get(testName);
  if (!test) return;
  test[variantId].trials++;
  if (won) test[variantId].wins++;
}

export function getWinner(testName: string): Variant | null {
  const test = activeTests.get(testName);
  if (!test) return null;
  const age = Date.now() - test.startedAt;
  if (age < 48 * 3_600_000) return null; // not ready yet
  const rateA = test.A.wins / (test.A.trials || 1);
  const rateB = test.B.wins / (test.B.trials || 1);
  return rateA >= rateB ? test.A : test.B;
}

export function getActiveTests() {
  return [...activeTests.entries()].map(([name, t]) => ({
    name, A: `${t.A.wins}/${t.A.trials}`, B: `${t.B.wins}/${t.B.trials}`,
    ageHours: ((Date.now() - t.startedAt) / 3_600_000).toFixed(1),
    winner: getWinner(name)?.id ?? "TBD",
  }));
}
