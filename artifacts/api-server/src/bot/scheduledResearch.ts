/**
 * Feature 27 — Scheduled Research Tasks
 * Users schedule repeating research tasks in plain language.
 * AJIKE runs them at the set time and delivers results.
 * /research_schedule "every Monday morning, crypto market recap"
 */



import { invokeWithFallback } from "./ai/persona";
import { SystemMessage, HumanMessage } from "./ai/persona";
import { logger }       from "../lib/logger";

interface ResearchTask {
  userId: number; telegramId: number;
  query: string; schedule: string;  // "every Monday morning" etc
  nextRunAt: Date;
}

const researchQueue: ResearchTask[] = [];

export function scheduleResearch(userId: number, telegramId: number, query: string, schedule: string) {
  const now = new Date();
  let next  = new Date(now.getTime() + 86_400_000); // default: tomorrow
  if (schedule.includes("monday"))   { next.setDate(now.getDate() + ((1+7-now.getDay())%7||7)); next.setHours(8,0,0,0); }
  else if (schedule.includes("daily"))  { next.setDate(now.getDate()+1); next.setHours(7,0,0,0); }
  else if (schedule.includes("weekly")) { next.setDate(now.getDate()+7); next.setHours(8,0,0,0); }

  researchQueue.push({ userId, telegramId, query, schedule, nextRunAt: next });
  logger.info({ userId, query, schedule }, "[scheduledResearch] Task scheduled");
}

export function listResearchTasks(userId: number): ResearchTask[] {
  return researchQueue.filter(t => t.userId === userId);
}

export async function runDueResearch(
  notifyUser: (telegramId: number, msg: string) => Promise<void>
): Promise<void> {
  const now = new Date();
  for (const task of researchQueue) {
    if (task.nextRunAt > now) continue;
    try {
      const result = await invokeWithFallback([
        new SystemMessage("You are AJIKE, conducting thorough research and delivering a clear, structured briefing."),
        new HumanMessage(`Research task: ${task.query}\n\nDeliver a comprehensive but concise briefing. Use bullet points. Include relevant data, trends, and actionable insights.`),
      ], { model: "llama-3.3-70b-versatile", maxTokens: 800 });

      await notifyUser(task.telegramId, `📋 *Scheduled Research*\n_${task.query}_\n\n${result}`);

      // Reschedule
      const reschedule = new Date(task.nextRunAt);
      if (task.schedule.includes("daily"))        reschedule.setDate(reschedule.getDate()+1);
      else if (task.schedule.includes("monday"))  reschedule.setDate(reschedule.getDate()+7);
      else if (task.schedule.includes("weekly"))  reschedule.setDate(reschedule.getDate()+7);
      task.nextRunAt = reschedule;
    } catch (err) { logger.warn({ err }, "[scheduledResearch] Task failed"); }
  }
}
