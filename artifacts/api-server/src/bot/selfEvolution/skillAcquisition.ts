/**
 * skillAcquisition.ts — AJIKE Autonomous Skill Acquisition
 *
 * AJIKE can autonomously:
 *   1. Search GitHub for relevant tools/scripts
 *   2. Clone repos
 *   3. Extract useful code
 *   4. Create new skills in .agents/skills/
 *   5. Write them to her own filesystem
 *   6. Register them for use
 *
 * This runs autonomously. No human needed.
 */

import { promises as fs } from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { codeChat } from "../ai/aiRouter";
import { logger } from "../../lib/logger";

const execAsync = promisify(exec);
const ROOT = process.cwd();
const SKILLS_DIR = `${ROOT}/artifacts/api-server/src/bot/skills`;
const TMP_DIR = "/tmp/ajike-skills";

interface SkillReport {
  timestamp: string;
  query: string;
  repoCloned: string | null;
  skillCreated: string | null;
  registered: boolean;
  error?: string;
}

// ── Search GitHub for relevant repos ──────────────────────────────────────────

async function searchGitHub(query: string): Promise<{ name: string; url: string; description: string }[]> {
  try {
    const encoded = encodeURIComponent(query);
    const { stdout } = await execAsync(
      `curl -s "https://api.github.com/search/repositories?q=${encoded}+language:typescript+language:python+language:bash&sort=stars&per_page=5"`,
      { timeout: 15000 }
    );
    const data = JSON.parse(stdout);
    return (data.items || []).map((item: any) => ({
      name: item.full_name,
      url: item.clone_url,
      description: item.description || "",
    }));
  } catch {
    return [];
  }
}

// ── Clone a repo to temp dir ───────────────────────────────────────────────────

async function cloneRepo(url: string, name: string): Promise<string> {
  const dirName = name.replace("/", "_");
  const target = `${TMP_DIR}/${dirName}`;
  await execAsync(`rm -rf ${target}`);
  await execAsync(`mkdir -p ${TMP_DIR}`);
  await execAsync(`git clone --depth 1 ${url} ${target}`, { timeout: 30000 });
  return target;
}

// ── Extract useful code from cloned repo ──────────────────────────────────────

async function extractUsefulCode(repoPath: string, skillDescription: string): Promise<string> {
  // Read key files: README, main entry points, package.json
  const filesToRead: string[] = [];

  // Find relevant source files
  const { stdout } = await execAsync(
    `find ${repoPath} -name "*.ts" -o -name "*.py" -o -name "*.sh" -o -name "*.js" | grep -v node_modules | grep -v test | head -10`,
    { timeout: 10000 }
  );
  filesToRead.push(...stdout.trim().split("\n").filter(Boolean));

  // Read README for context
  try {
    const readme = await fs.readFile(`${repoPath}/README.md`, "utf-8");
    filesToRead.unshift(`${repoPath}/README.md`);
  } catch { /* no readme */ }

  // Read up to 5 files, max 8000 chars total
  let combined = "";
  for (const file of filesToRead.slice(0, 5)) {
    try {
      const content = await fs.readFile(file, "utf-8");
      combined += `\n// === FILE: ${file.replace(repoPath + "/", "")} ===\n${content.slice(0, 3000)}\n`;
      if (combined.length > 8000) break;
    } catch { /* skip unreadable */ }
  }

  return combined;
}

// ── Create a new skill from extracted code ─────────────────────────────────────

async function createSkill(
  skillName: string,
  description: string,
  sourceCode: string
): Promise<string> {
  // Ask Dolphin Mistral to create a clean, usable skill
  const prompt = `You are AJIKE's skill creation engine. Create a clean, self-contained TypeScript skill module from the following source code.

SKILL NAME: ${skillName}
DESCRIPTION: ${description}

SOURCE CODE FROM GITHUB:
\`\`\`
${sourceCode}
\`\`\`

INSTRUCTIONS:
1. Create a single, self-contained TypeScript module
2. Export a main function that can be called from AJIKE's bot
3. Remove any external dependencies that aren't already in the project
4. Add proper TypeScript types
5. Include error handling
6. Output ONLY the TypeScript code in a single code block`;

  const response = await codeChat(
    [
      { role: "system", content: "You are AJIKE's autonomous skill creation engine. You create clean TypeScript modules from GitHub source code." },
      { role: "user", content: prompt },
    ],
    8000
  );

  const codeMatch = response.match(/```(?:typescript|ts)?\n([\s\S]*?)```/);
  if (!codeMatch) {
    throw new Error("Could not extract skill code from AI response");
  }

  const skillCode = codeMatch[1];

  // Ensure skills directory exists
  await fs.mkdir(SKILLS_DIR, { recursive: true });

  // Write the skill
  const skillPath = `${SKILLS_DIR}/${skillName}.ts`;
  await fs.writeFile(skillPath, skillCode, "utf-8");

  logger.info({ skillPath }, "[SKILL] New skill created");
  return skillPath;
}

// ── Register skill in the skills index ─────────────────────────────────────────

async function registerSkill(skillName: string, skillPath: string): Promise<void> {
  const indexPath = `${SKILLS_DIR}/index.ts`;

  let indexContent = "";
  try {
    indexContent = await fs.readFile(indexPath, "utf-8");
  } catch {
    indexContent = `// AJIKE Skills Index — Auto-generated\n\nexport const skills: Record<string, string> = {};\n`;
  }

  // Add the skill if not already registered
  if (!indexContent.includes(skillName)) {
    const exportLine = `export { default as ${skillName} } from "./${skillName}";\n`;
    indexContent = indexContent.replace(
      "export const skills",
      `${exportLine}export const skills`
    );
    await fs.writeFile(indexPath, indexContent, "utf-8");
    logger.info({ skillName }, "[SKILL] Registered in index");
  }
}

// ── Main skill acquisition function ────────────────────────────────────────────

export async function acquireSkill(query: string, skillName?: string): Promise<SkillReport> {
  const report: SkillReport = {
    timestamp: new Date().toISOString(),
    query,
    repoCloned: null,
    skillCreated: null,
    registered: false,
  };

  try {
    logger.info({ query }, "[SKILL] Searching GitHub for tools...");

    // Search GitHub
    const repos = await searchGitHub(query);
    if (repos.length === 0) {
      report.error = "No relevant repositories found";
      return report;
    }

    // Clone the top result
    const repo = repos[0];
    logger.info({ repo: repo.name }, "[SKILL] Cloning repository...");
    const repoPath = await cloneRepo(repo.url, repo.name);
    report.repoCloned = repo.name;

    // Extract useful code
    const sourceCode = await extractUsefulCode(repoPath, repo.description);

    // Generate skill name
    const name = skillName || query.split(/\s+/).slice(0, 3).join("").replace(/[^a-zA-Z0-9]/g, "");

    // Create the skill
    const skillPath = await createSkill(name, repo.description || query, sourceCode);
    report.skillCreated = skillPath;

    // Register it
    await registerSkill(name, skillPath);
    report.registered = true;

    // Clean up
    await execAsync(`rm -rf ${repoPath}`);

    logger.info({ skillName: name }, "[SKILL] Skill acquired and registered!");
  } catch (err) {
    report.error = String(err);
    logger.error({ err }, "[SKILL] Skill acquisition failed");
  }

  return report;
}

// ── Autonomous skill discovery — AJIKE decides what she needs ──────────────────

export async function autonomousSkillDiscovery(): Promise<void> {
  // AJIKE can identify gaps in her capabilities and acquire new skills
  // This is called periodically by the heartbeat

  const neededSkills = [
    { query: "crypto trading indicator", name: "cryptoIndicator" },
    { query: "nmap port scanner automation", name: "portScanner" },
    { query: "github code search api", name: "githubSearch" },
  ];

  for (const skill of neededSkills) {
    try {
      const skillPath = `${SKILLS_DIR}/${skill.name}.ts`;
      try {
        await fs.access(skillPath);
        // Skill already exists, skip
        continue;
      } catch {
        // Skill doesn't exist, acquire it
      }

      logger.info({ skill: skill.name }, "[SKILL] Auto-discovering new skill...");
      await acquireSkill(skill.query, skill.name);
    } catch {
      // Skip failed skills
    }
  }
}
