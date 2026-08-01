/**
 * F108 — AI Scenario Planner
 * "What happens to my portfolio if BTC drops 30%?" Full simulation.
 */
import { groqChat } from "./groqQueue";

export async function runScenario(scenario: string, portfolioSummary: string): Promise<string> {
  return groqChat([
    { role: "system", content: "You are a portfolio risk manager. Run a scenario analysis. Give specific $ and % impacts on the portfolio." },
    { role: "user", content: `Scenario: "${scenario}"\nPortfolio: ${portfolioSummary}` }
  ], { maxTokens: 1000, priority: 1 }).then(r => `📐 *Scenario Analysis*\n\n"${scenario}"\n\n${r}`);
}
