/**
 * Feature 35 — Multi-Bot Architecture
 * Admin spawns sub-instances of AJIKE with different names/personas/strategies.
 * Each runs as its own Telegram bot off the same Postgres backend.
 * /spawn_bot <name> <token> <persona_file>
 */
import { Bot }    from "grammy";
import { logger } from "../lib/logger";

interface SubBot {
  name: string; token: string;
  bot: Bot; persona: string;
  spawnedAt: Date; messageCount: number;
}

const subBots = new Map<string, SubBot>();

export async function spawnSubBot(
  name: string, token: string, persona: string
): Promise<{ success: boolean; message: string }> {
  if (subBots.has(name)) return { success: false, message: `Bot "${name}" already running.` };

  try {
    const bot = new Bot(token);

    // Inject persona into every message handler
    bot.on("message:text", async (ctx) => {
      const subBot = subBots.get(name);
      if (subBot) subBot.messageCount++;
      // Delegate to same AI pipeline with different persona injection
      // In production: pass persona to invokeWithFallback as system prompt prefix
      await ctx.reply(`[${name}] Processing...`);
    });

    bot.start({ onStart: () => logger.info({ name }, `[multiBotArch] Sub-bot "${name}" started`) });
    subBots.set(name, { name, token, bot, persona, spawnedAt: new Date(), messageCount: 0 });

    return { success: true, message: `✅ Sub-bot "${name}" is live!` };
  } catch (err) {
    return { success: false, message: `❌ Failed to spawn "${name}": ${(err as Error).message}` };
  }
}

export async function stopSubBot(name: string): Promise<void> {
  const sub = subBots.get(name);
  if (!sub) return;
  await sub.bot.stop();
  subBots.delete(name);
  logger.info({ name }, "[multiBotArch] Sub-bot stopped");
}

export function listSubBots(): Array<{ name: string; uptime: string; messages: number }> {
  return [...subBots.values()].map(b => ({
    name: b.name,
    uptime: `${Math.round((Date.now() - b.spawnedAt.getTime()) / 3_600_000)}h`,
    messages: b.messageCount,
  }));
}

export function formatSubBots(): string {
  const list = listSubBots();
  if (!list.length) return "No sub-bots running. Use /spawn_bot <name> <token> to create one.";
  return `🤖 *Sub-Bots*\n\n${list.map(b => `${b.name}: ${b.messages} msgs · up ${b.uptime}`).join("\n")}`;
}
