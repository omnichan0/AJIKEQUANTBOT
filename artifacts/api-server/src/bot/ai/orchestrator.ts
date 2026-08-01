/**
 * AJIKE CAPABILITY ORCHESTRATOR
 * 
 * The missing layer: when a user's request needs MULTIPLE capabilities,
 * AJIKE breaks it into sub-tasks, executes each one, and combines 
 * the results into a single unified deliverable.
 * 
 * Example: "Write me a business plan for a crypto exchange, make a pitch
 * deck image, write a tweet thread, and summarize it in voice"
 * 
 * → Orchestrator breaks this into 4 sub-tasks:
 *   1. writeBusinessPlan("crypto exchange")
 *   2. generateAjikeImage("pitch deck for crypto exchange")
 *   3. writeTweetThread("announcing crypto exchange launch")
 *   4. synthesizeSpeech(summary)
 * 
 * → Executes each in sequence
 * → Combines into one unified package with sections
 * 
 * The orchestrator uses Groq to decompose the request, then calls 
 * the actual handler functions, then assembles the result.
 */

import { groqChat } from "./groqQueue";
import { logger } from "../../lib/logger";
import { generateAjikeImage } from "./media";
import { generateFullStackApp, formatAppSummary } from "./fullStackBuilder";
import {
  dreamToReality, chaosScenario, personaFusion, negotiationScript,
  learningPath, ideaAutopsy, culturalTranslator, lifeTimeline,
  startupInABox, relationshipDiagnostic,
} from "./uniqueCapabilities";
import {
  writeEssay, writeStory, writeScript, writePoem,
  generateCode, generateImagePrompt, writeTweetThread, writeLinkedInPost,
  writBusinessPlan, writeMoviePitch, viralHooks, growthHacks,
  manifestoWriter, alterEgo, dreamInterpret, generateSQL,
} from "../generalAI";
import { writeLongForm } from "./persona";

// ── Sub-task types ─────────────────────────────────────────────────────────────

interface SubTask {
  step: number;
  capability: string;       // e.g. "write_business_plan", "generate_image", "write_tweet_thread"
  description: string;       // what this step does
  input: string;             // input for the capability
  output?: string;           // result after execution
  outputType: "text" | "image" | "code" | "data";
}

interface OrchestrationPlan {
  title: string;
  description: string;
  steps: SubTask[];
  combineStrategy: "sections" | "summary" | "package" | "sequence";
}

// ── Decompose a request into sub-tasks using Groq ─────────────────────────────

async function decomposeRequest(userRequest: string): Promise<OrchestrationPlan> {
  const prompt = `The user asked: "${userRequest}"

This request requires MULTIPLE capabilities. Break it into discrete sub-tasks.
Each sub-task must map to ONE of these exact capability names:
- write_essay, write_article, write_blog_post, write_newsletter, write_report
- write_business_plan, write_pitch_deck, write_marketing_strategy, write_growth_strategy
- write_story, write_script, write_poem, write_song_lyrics, write_screenplay
- write_tweet_thread, write_linkedin_post, write_instagram_caption, write_viral_hook
- write_email, write_cold_email, write_cover_letter, write_proposal
- write_whitepaper, write_research_paper, write_case_study, write_press_release
- write_movie_pitch, write_tv_pilot, write_podcast_episode
- generate_code, generate_sql, generate_regex, write_algorithm
- write_tests, write_docker, write_github_actions, design_architecture
- generate_image, generate_music_prompt, design_moodboard
- write_cv, write_career_plan, write_meal_plan, write_workout_plan, write_travel_plan
- summarise, translate, explain, fact_check, brainstorm
- write_speech, write_manifesto, create_alter_ego, interpret_dream
- recommend_books, recommend_movies, recommend_music, recommend_podcasts
- swot_analysis, competitive_analysis, risk_assessment
- write_voice_script (for voice narration of the combined result)

Respond with ONLY raw JSON, no markdown:
{
  "title": "short title for the combined deliverable",
  "description": "one sentence describing the unified output",
  "steps": [
    {"step": 1, "capability": "exact_capability_name", "description": "what this step produces", "input": "the specific input for this capability"},
    ...
  ],
  "combineStrategy": "sections" | "summary" | "package" | "sequence"
}`;

  try {
    const raw = await groqChat(
      [
        { role: "system", content: "You are AJIKE's task orchestrator. Break complex requests into executable sub-tasks. Return JSON only." },
        { role: "user", content: prompt },
      ],
      { maxTokens: 800, priority: 1 },
    );

    const cleaned = (raw ?? "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    const parsed = JSON.parse(cleaned) as OrchestrationPlan;
    
    if (!parsed.steps || parsed.steps.length === 0) {
      throw new Error("No steps in orchestration plan");
    }
    
    return parsed;
  } catch (err) {
    logger.error({ err }, "[orchestrator] Decomposition failed");
    // Fallback: treat as single task
    return {
      title: userRequest.slice(0, 60),
      description: "Single task execution",
      steps: [{ step: 1, capability: "write_essay", description: userRequest, input: userRequest, outputType: "text" }],
      combineStrategy: "sections",
    };
  }
}

// ── Execute a single sub-task ─────────────────────────────────────────────────

async function executeSubTask(task: SubTask): Promise<SubTask> {
  const input = task.input;
  
  try {
    switch (task.capability) {
      // Writing
      case "write_essay":      task.output = await writeEssay(input); break;
      case "write_story":      task.output = await writeStory(input); break;
      case "write_script":     task.output = await writeScript(input); break;
      case "write_poem":       task.output = await writePoem(input); break;
      case "write_song_lyrics": task.output = await writePoem(input, "song"); break;
      case "write_screenplay": task.output = await writeScript(input, "film"); break;
      case "write_tweet_thread": task.output = await writeTweetThread(input); break;
      case "write_linkedin_post": task.output = await writeLinkedInPost(input); break;
      case "write_viral_hook": task.output = await viralHooks(input); break;
      case "write_business_plan": task.output = await writBusinessPlan(input); break;
      case "write_movie_pitch": task.output = await writeMoviePitch(input); break;
      case "write_manifesto":  task.output = await manifestoWriter(input); break;
      case "create_alter_ego": task.output = await alterEgo(input); break;
      case "interpret_dream": task.output = await dreamInterpret(input); break;
      case "write_growth_hacks": task.output = await growthHacks(input); break;
      case "generate_code":    task.output = await generateCode(input); break;
      case "generate_sql":     task.output = await generateSQL(input); break;
      case "generate_image_prompt": task.output = await generateImagePrompt(input); break;

      // Image generation (returns image, not text)
      case "generate_image": {
        const result = await generateAjikeImage(input);
        task.output = result.ok 
          ? `[IMAGE GENERATED: ${input}]` 
          : `[IMAGE FAILED: ${result.message}]`;
        task.outputType = "image";
        break;
      }

      // Full-stack app generation
      case "build_app":
      case "build_full_stack_app":
      case "create_app": {
        const app = await generateFullStackApp(input);
        task.output = formatAppSummary(app);
        task.outputType = "text";
        break;
      }

      // AJIKE exclusive capabilities
      case "dream_to_reality":   task.output = await dreamToReality(input); break;
      case "chaos_scenario":      task.output = await chaosScenario(input); break;
      case "negotiation_script":  task.output = await negotiationScript(input); break;
      case "learning_path":       task.output = await learningPath(input); break;
      case "idea_autopsy":        task.output = await ideaAutopsy(input); break;
      case "cultural_translator": task.output = await culturalTranslator(input); break;
      case "startup_in_a_box":    task.output = await startupInABox(input); break;
      case "relationship_diagnostic": task.output = await relationshipDiagnostic(input); break;
      case "life_timeline": {
        const [age, situation, goals] = input.split("|").map(s => s.trim());
        task.output = await lifeTimeline(age ?? "25", situation ?? "", goals ?? "");
        break;
      }
      case "persona_fusion": {
        const [e1, e2] = input.split("|").map(s => s.trim());
        task.output = await personaFusion(e1 ?? input, e2 ?? "");
        break;
      }

      // Long form (uses writeLongForm for multi-section work)
      case "write_whitepaper":
      case "write_research_paper":
      case "write_pitch_deck":
      case "write_case_study":
      case "write_press_release":
      case "write_newsletter":
      case "write_report":
      case "write_article":
      case "write_blog_post":
      case "write_marketing_strategy":
      case "write_growth_strategy":
      case "write_proposal":
      case "write_email":
      case "write_cold_email":
      case "write_cover_letter":
      case "write_cv":
      case "write_career_plan":
      case "write_meal_plan":
      case "write_workout_plan":
      case "write_travel_plan":
      case "write_speech":
      case "write_tv_pilot":
      case "write_podcast_episode":
      case "swot_analysis":
      case "competitive_analysis":
      case "risk_assessment": {
        const lf = await writeLongForm(input);
        task.output = lf.content;
        break;
      }

      // Quick capabilities via Groq direct
      case "summarise":
      case "translate":
      case "explain":
      case "fact_check":
      case "brainstorm":
      case "recommend_books":
      case "recommend_movies":
      case "recommend_music":
      case "recommend_podcasts":
      case "write_voice_script":
      case "write_instagram_caption": {
        const raw = await groqChat(
          [
            { role: "system", content: "You are AJIKE. Execute this task with full depth and quality." },
            { role: "user", content: `${task.description}: ${input}` },
          ],
          { maxTokens: 1500, priority: 1 },
        );
        task.output = raw ?? "[Generation failed]";
        break;
      }

      default: {
        // Unknown capability — use Groq to handle it
        const raw = await groqChat(
          [
            { role: "system", content: "You are AJIKE. Execute this task with full depth." },
            { role: "user", content: `${task.description}: ${input}` },
          ],
          { maxTokens: 1500, priority: 1 },
        );
        task.output = raw ?? "[Generation failed]";
      }
    }
  } catch (err) {
    logger.error({ err, capability: task.capability }, "[orchestrator] Sub-task failed");
    task.output = `[Step ${task.step} failed: ${err instanceof Error ? err.message : "unknown error"}]`;
  }
  
  return task;
}

// ── Combine sub-task outputs into unified result ──────────────────────────────

function combineResults(plan: OrchestrationPlan): string {
  const completedSteps = plan.steps.filter(s => s.output);
  
  switch (plan.combineStrategy) {
    case "sections": {
      const sections = completedSteps.map(s => 
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `STEP ${s.step}: ${s.description}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `${s.output}`
      ).join("\n\n");
      return `${plan.title}\n${"=".repeat(Math.min(plan.title.length, 60))}\n\n${plan.description}\n\n${sections}`;
    }

    case "summary": {
      // Brief combined output
      const summary = completedSteps.map(s => s.output).join("\n\n---\n\n");
      return `${plan.title}\n\n${summary}`;
    }

    case "package": {
      // Full package with table of contents
      const toc = completedSteps.map((s, i) => `${i + 1}. ${s.description}`).join("\n");
      const body = completedSteps.map(s => 
        `\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n${s.output}`
      ).join("\n");
      return `${plan.title}\n${"=".repeat(Math.min(plan.title.length, 60))}\n\nCONTENTS:\n${toc}\n${body}`;
    }

    case "sequence":
    default: {
      return completedSteps.map(s => s.output).join("\n\n---\n\n");
    }
  }
}

// ── MAIN ENTRY POINT ───────────────────────────────────────────────────────────

export async function orchestrate(userRequest: string): Promise<{ title: string; content: string; stepCount: number; steps: string[] }> {
  logger.info({ request: userRequest.slice(0, 100) }, "[orchestrator] Starting orchestration");

  // Step 1: Decompose
  const plan = await decomposeRequest(userRequest);
  logger.info({ steps: plan.steps.length, strategy: plan.combineStrategy }, "[orchestrator] Plan ready");

  // Step 2: Execute each sub-task in sequence
  const stepDescriptions: string[] = [];
  for (const task of plan.steps) {
    stepDescriptions.push(`Step ${task.step}: ${task.description}`);
    await executeSubTask(task);
  }

  // Step 3: Combine
  const content = combineResults(plan);

  return {
    title: plan.title,
    content,
    stepCount: plan.steps.length,
    steps: stepDescriptions,
  };
}

// ── Detect if a request needs orchestration (multi-step) ──────────────────────

export async function needsOrchestration(userRequest: string): Promise<boolean> {
  // Quick heuristic: if the request contains multiple action verbs
  // or uses "and" / "then" / "also" connecting different tasks
  const multiTaskHints = [
    /\bwrite\b.*\band\b.*\bwrite\b/i,
    /\bcreate\b.*\band\b.*\bgenerate\b/i,
    /\bwrite\b.*\bthen\b.*\b/gi,
    /\bwrite\b.*\balso\b.*\b/gi,
    /\bfirst\b.*\bthen\b.*\bfinally\b/i,
    /\bwrite\b.*\bimage\b/i,
    /\bwrite\b.*\bvoice\b/i,
    /\bbusiness plan\b.*\bpitch\b/i,
    /\bpitch deck\b.*\btweet\b/i,
    /\bessay\b.*\bsummary\b/i,
    /\breport\b.*\bpresentation\b/i,
    /\bstory\b.*\bscript\b.*\bimage\b/i,
  ];

  // Also check via Groq if it's a multi-step request
  const heuristicMatch = multiTaskHints.some(pattern => pattern.test(userRequest));
  if (heuristicMatch) return true;

  // For longer requests, ask Groq if it needs multiple capabilities
  if (userRequest.length > 80) {
    try {
      const raw = await groqChat(
        [
          { role: "system", content: "You are AJIKE's request analyzer. Does this request need MULTIPLE different capabilities to complete? Answer only 'yes' or 'no'." },
          { role: "user", content: userRequest.slice(0, 500) },
        ],
        { maxTokens: 5, priority: 2 },
      );
      return (raw ?? "").toLowerCase().trim().startsWith("yes");
    } catch {
      return false;
    }
  }

  return false;
}
