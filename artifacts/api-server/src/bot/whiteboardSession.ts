/**
 * Feature N30 — Trading Whiteboard (Collaborative Strategy Session)
 * User and AJIKE co-design a trading strategy in real-time conversation.
 * AJIKE suggests, user refines, AJIKE backtests instantly.
 * Session saved as a named strategy the user can activate.
 */
import { groqChat }    from "./groqQueue";
import { runBacktest } from "./backtester";


interface WhiteboardSession {
  userId: number; sessionId: string;
  messages: Array<{ role: "ajike" | "user"; text: string; ts: number }>;
  currentParams: Record<string, any>;
  lastBacktest: any; isActive: boolean;
}

const sessions = new Map<string, WhiteboardSession>();

export function startWhiteboardSession(userId: number): WhiteboardSession {
  const sessionId = `wb_${userId}_${Date.now()}`;
  const session: WhiteboardSession = {
    userId, sessionId, messages: [], currentParams: {}, lastBacktest: null, isActive: true,
  };
  sessions.set(sessionId, session);
  return session;
}

export function getActiveSession(userId: number): WhiteboardSession | null {
  return [...sessions.values()].find(s => s.userId === userId && s.isActive) ?? null;
}

export async function continueWhiteboardSession(userId: number, userInput: string): Promise<string> {
  const session = getActiveSession(userId);
  if (!session) return "No active whiteboard session. Use /whiteboard to start one.";

  session.messages.push({ role: "user", text: userInput, ts: Date.now() });

  const history = session.messages.slice(-8).map(m => ({ role: m.role === "ajike" ? "assistant" : "user" as any, content: m.text }));

  const response = await groqChat([
    { role: "system", content:
        "You are AJIKE in whiteboard mode — co-designing a trading strategy with a user. " +
        "Ask one focused question at a time to refine the strategy. " +
        "When you have enough info (symbol, indicator, entry/exit conditions), say 'READY TO BACKTEST' and extract params as JSON." },
    ...history,
  ], { maxTokens: 400, priority: 1 });

  session.messages.push({ role: "ajike", text: response, ts: Date.now() });

  // Check if ready to backtest
  if (response.includes("READY TO BACKTEST")) {
    const match = response.match(/\{[\s\S]*?\}/);
    if (match) {
      try {
        const params = JSON.parse(match[0]);
        session.currentParams = params;
        const btResult = await runBacktest(params).catch(() => null);
        if (btResult) {
          session.lastBacktest = btResult;
          return response + `\n\n📊 *Quick Backtest:*\nWin rate: ${btResult.winRate.toFixed(1)}% · Sharpe: ${btResult.sharpeRatio.toFixed(2)} · Trades: ${btResult.totalTrades}\n\nHappy with this? Reply /save_strategy <name> to save it.`;
        }
      } catch {}
    }
  }
  return response;
}

export function endWhiteboardSession(userId: number): void {
  const session = getActiveSession(userId);
  if (session) session.isActive = false;
}
