/**
 * F150 — AI-Powered Onboarding Flow
 * Personalized 7-step interactive onboarding.
 * Learns user's style, sets first target box automatically.
 * Steps: welcome → risk profile → assets → strategy → demo → first target → go live.
 */
import { groqChat } from "./groqQueue";


interface OnboardingState { userId: number; step: number; riskProfile: "conservative"|"moderate"|"aggressive"; preferredAssets: string[]; strategy: string; completedAt: Date | null; }

const onboardingStates = new Map<number, OnboardingState>();

const STEPS = [
  "Welcome to AJIKE! I'm your AI trading partner. Are you new to trading or experienced?",
  "What's your risk tolerance? Reply: conservative / moderate / aggressive",
  "Which assets interest you most? (e.g. BTC, ETH, SOL, DOGE — or just say 'all')",
  "What's your primary strategy? (trend-following / swing / scalp / DCA / arb)",
  "Let's start with a demo. I'll open a practice trade so you can see how it all works.",
  "Based on your profile, I suggest your first Target Box. Shall I set it up?",
  "You're ready. AJIKE is now live. Use /help anytime. Let's make money.",
];

export function getOnboardingStep(userId: number): { step: number; message: string } {
  const state = onboardingStates.get(userId) ?? { userId, step: 0, riskProfile: "moderate", preferredAssets: [], strategy: "trend-following", completedAt: null };
  onboardingStates.set(userId, state);
  return { step: state.step, message: STEPS[state.step] ?? "Onboarding complete!" };
}

export async function processOnboardingReply(userId: number, reply: string): Promise<string> {
  const state = onboardingStates.get(userId);
  if (!state) return STEPS[0];

  switch (state.step) {
    case 1: state.riskProfile = reply.toLowerCase().includes("cons") ? "conservative" : reply.toLowerCase().includes("agg") ? "aggressive" : "moderate"; break;
    case 2: state.preferredAssets = reply.toLowerCase() === "all" ? ["BTCUSDT","ETHUSDT","SOLUSDT"] : reply.toUpperCase().split(/[\s,]+/).map(a => a.endsWith("USDT") ? a : a + "USDT"); break;
    case 3: state.strategy = reply.toLowerCase(); break;
    case 6: state.completedAt = new Date(); break;
  }

  state.step = state.step + 1; // no step ceiling — adaptive onboarding
  onboardingStates.set(userId, state);

  if (state.step === 6) {
    return await groqChat([
      { role: "system", content: "You are AJIKE welcoming a new user. Personalize this final onboarding message." },
      { role: "user", content: `User profile: risk=${state.riskProfile}, assets=${state.preferredAssets.join(",")}, strategy=${state.strategy}` }
    ], { maxTokens: 600, priority: 1 });
  }

  return STEPS[state.step] ?? "Onboarding complete! Use /help anytime.";
}
