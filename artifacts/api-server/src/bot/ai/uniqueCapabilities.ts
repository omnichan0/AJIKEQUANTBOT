/**
 * AJIKE EXCLUSIVE CAPABILITIES — Things no other AI or app offers
 * 
 * These are capabilities that don't exist in ChatGPT, Claude, Gemini,
 * or any consumer AI product. They're AJIKE originals.
 */

import { groqChat } from "./groqQueue";

// ── 1. DREAM TO REALITY: Turn a dream into an actionable life plan ─────────────

export async function dreamToReality(dream: string): Promise<string> {
  const prompt = `The user shared this dream/aspiration: "${dream}"

Transform it into a concrete, actionable reality plan:
1. DECODE: What does this dream really mean? What's the core desire underneath?
2. REALITY CHECK: What's actually possible? What's fantasy vs achievable?
3. TIMELINE: Break it into phases (30 days, 90 days, 1 year, 3 years, 5 years)
4. FIRST STEPS: What can they do TODAY, this week, this month?
5. RESOURCES: What they need (money, skills, connections, knowledge)
6. OBSTACLES: What will try to stop them and how to overcome each
7. SUCCESS METRICS: How to know they're on track
8. BACKUP PLAN: If this doesn't work, what's the pivot?

Be honest. Be real. Don't sugarcoat. Don't give generic advice.
Give specific, actionable, personalized guidance.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You turn dreams into reality plans. Be honest, specific, and actionable." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't process that dream. Try again.";
}

// ── 2. CHAOS SCENARIO PLANNER: What happens if X goes wrong ───────────────────

export async function chaosScenario(scenario: string): Promise<string> {
  const prompt = `The user asks: "What happens if ${scenario}?"

This is a chaos/survival planning request. Analyze:
1. IMMEDIATE IMPACT (first 24 hours): What breaks, who's affected, what changes
2. SHORT-TERM (1-4 weeks): Supply chains, markets, daily life, money
3. MEDIUM-TERM (1-6 months): Economic shifts, social changes, new normals
4. LONG-TERM (1-5 years): Permanent changes, new opportunities, evolved systems
5. WINNERS & LOSERS: Who benefits, who suffers, why
6. PERSONAL PREP: What a regular person should do NOW to prepare
7. FINANCIAL PLAY: How to protect/grow money in this scenario
8. HIDDEN OPPORTUNITIES: What nobody sees coming that could be exploited

Be specific, realistic, and useful. No fear-mongering, no doom porn.
Just cold analysis with actionable intelligence.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You're a chaos intelligence analyst. Cold, precise, useful." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't analyze that scenario.";
}

// ── 3. PERSONA FUSION: Merge two people/concepts into a new persona ────────────

export async function personaFusion(entity1: string, entity2: string): Promise<string> {
  const prompt = `Merge these two entities into a single new persona/concept:

Entity 1: ${entity1}
Entity 2: ${entity2}

Create a fusion that takes the BEST of both:
1. NAME: A new name that combines elements of both
2. CORE IDENTITY: What this fusion IS (not just a mashup — a real new entity)
3. STRENGTHS: The combined superpowers from both
4. WEAKNESSES: What conflicts between the two and how it manifests
5. WORLDVIEW: How this fusion sees the world differently from either parent
6. DECISION STYLE: How it makes choices (combining both approaches)
7. SIGNATURE MOVE: What this fusion can do that neither parent could alone
8. CATCHPHRASE: A phrase that captures the fusion's essence
9. STORY: A 3-paragraph origin story for this fusion

Make it real, not gimmicky. This should feel like a genuine new entity.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You fuse entities into new personas. Make it real, not gimmicky." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 2500, priority: 1 },
  );
  return raw ?? "Couldn't fuse those entities.";
}

// ── 4. NEGOTIATION SCRIPT: Real-time negotiation play-by-play ──────────────────

export async function negotiationScript(scenario: string): Promise<string> {
  const prompt = `The user needs to negotiate: "${scenario}"

Create a complete negotiation script:
1. OPENING: First words — tone, framing, anchoring
2. THEIR LIKELY RESPONSES: 3-5 things they'll probably say (with counter-responses)
3. LEVERAGE MAP: What you have that they want, what they have that you want
4. WALK-AWAY POINT: Your BATNA (Best Alternative To Negotiated Agreement)
5. CONCESSION LADDER: What you'll give up first, second, never
6. SILENCE TACTICS: When to shut up and let them fill the void
7. CLOSING: How to seal the deal without leaving money on the table
8. POST-DEAL: What to do immediately after agreement to lock it in

Format as a script with stage directions. Include exact words to say.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You're a negotiation expert. Provide exact scripts with stage directions." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't build that negotiation script.";
}

// ── 5. LEARNING PATH: Custom curriculum for ANY skill ──────────────────────────

export async function learningPath(skill: string, currentLevel?: string, goal?: string): Promise<string> {
  const prompt = `Create a complete learning path for: "${skill}"
Current level: ${currentLevel ?? "beginner"}
Goal: ${goal ?? "professional proficiency"}

Build a curriculum that's:
1. PRACTICAL: Every step builds something real, not just theory
2. TIME-BOUND: Each phase has a realistic timeframe
3. RESOURCE-LINKED: Name specific free resources (courses, books, tools)
4. PROJECT-DRIVEN: Each phase ends with a portfolio project
5. METRIC-BASED: How to know you're ready for the next phase

Phases:
- Phase 1: Foundation (Weeks 1-4)
- Phase 2: Building (Weeks 5-12)
- Phase 3: Mastery (Weeks 13-24)
- Phase 4: Professional (Weeks 25-52)

For each phase: topics, resources, project, success metric, next-step trigger.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You create practical, project-driven learning paths. Name real resources." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't build that learning path.";
}

// ── 6. IDEA AUTOPSY: Tear down an idea to see if it's actually good ─────────────

export async function ideaAutopsy(idea: string): Promise<string> {
  const prompt = `Perform a ruthless autopsy on this idea: "${idea}"

Don't be nice. Be honest. If it's bad, say why. If it's good, stress-test it.

1. STEEL MAN: The strongest version of this idea (make it better before killing it)
2. KILL SHOTS: 3-5 reasons this idea could fail (be specific, not generic)
3. MARKET REALITY: Who actually wants this? How big is the market really?
4. COMPETITION: Who's already doing this and why they might be better
5. UNIT ECONOMICS: Does this make money? How much? Per customer?
6. TECHNICAL FEASIBILITY: Can this actually be built? What's hard?
7. MOAT: If it works, can someone copy it in 3 months?
8. VERDICT: KILL IT / PIVOT IT / BUILD IT — with explanation
9. IF BUILD: The 3 things that MUST go right for this to work
10. IF KILL: What residual value or learning comes from trying anyway?

This is a cold analysis. No encouragement. Just truth.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You perform ruthless idea autopsies. Cold, honest, specific." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't autopsy that idea.";
}

// ── 7. CULTURAL TRANSLATOR: Bridge cultural misunderstandings ───────────────────

export async function culturalTranslator(situation: string): Promise<string> {
  const prompt = `The user is in this cross-cultural situation: "${situation}"

Provide cultural intelligence:
1. WHAT'S HAPPENING: Decode the cultural dynamics at play
2. BOTH SIDES: How each party perceives the situation (and why)
3. HIDDEN RULES: Unwritten cultural rules driving the interaction
4. LANGUAGE: What words/phrases mean differently in this context
5. FACE/RESPECT: How respect/honor operates in this culture
6. COMMON MISTAKES: What outsiders get wrong about this culture
7. WHAT TO SAY: Exact phrases that work in this situation
8. WHAT TO AVOID: Exact phrases/actions that would offend
9. ESCAPE HATCH: How to gracefully exit if things go wrong
10. DEEPER LAYER: What this interaction means in the culture's history

Be specific to the actual culture involved. No generic "be respectful" advice.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You're a cultural intelligence expert. Be specific, not generic." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't translate that cultural situation.";
}

// ── 8. LIFE TIMELINE: Predict and plan a life trajectory ───────────────────────

export async function lifeTimeline(currentAge: string, currentSituation: string, goals: string): Promise<string> {
  const prompt = `User profile:
  Age: ${currentAge}
  Current situation: ${currentSituation}
  Goals: ${goals}

Create a realistic life timeline:
1. NEXT 90 DAYS: Immediate priorities, what to fix NOW
2. NEXT YEAR: Career, health, relationships, finances — specific targets
3. NEXT 3 YEARS: Major milestones, skill acquisition, network building
4. NEXT 5 YEARS: Where they should be, what they should own, who they should know
5. NEXT 10 YEARS: Legacy building, wealth, impact
6. RISKS: What could derail this trajectory (health, market, personal)
7. HIDDEN ADVANTAGES: What they have that they don't realize
8. THE FORK: The 1-2 key decisions that will determine which path they take
9. REGRET PROOFING: What they'll regret NOT doing if they don't act now

Be honest about probabilities. Not everything will work. Plan for resilience.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You build honest life timelines. No toxic positivity. Real planning." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't build that timeline.";
}

// ── 9. STARTUP IN A BOX: Complete startup package from one idea ─────────────────

export async function startupInABox(idea: string): Promise<string> {
  const prompt = `The user has this startup idea: "${idea}"

Generate a complete startup-in-a-box:
1. PITCH: 30-second elevator pitch (exact words)
2. PROBLEM: The real problem being solved (not the solution)
3. SOLUTION: What you're building and why it's the right approach
4. MARKET SIZE: TAM/SAM/SOM with actual numbers
5. BUSINESS MODEL: How this makes money (unit economics)
6. COMPETITION: Who exists, why you're different, your moat
7. GO-TO-MARKET: First 100 customers — exact channels and tactics
8. TEAM NEEDS: First 3 hires and why
9. FUNDING: How much to raise, at what stage, what for
10. 90-DAY PLAN: What to do in the next 90 days to validate this
11. KILL CRITERIA: What signal tells you to stop
12. NAME IDEAS: 5 name candidates with domain availability logic

This should be enough for someone to start building TODAY.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You build complete startup packages. Be specific, actionable, no fluff." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3500, priority: 1 },
  );
  return raw ?? "Couldn't build that startup package.";
}

// ── 10. RELATIONSHIP DIAGNOSTIC: Decode a relationship situation ────────────────

export async function relationshipDiagnostic(situation: string): Promise<string> {
  const prompt = `The user describes this relationship situation: "${situation}"

Provide a relationship diagnostic:
1. WHAT'S REALLY HAPPENING: Decode the actual dynamic (not what either party says)
2. EACH PERSON'S REAL NEED: What they actually want (often different from what they say)
3. POWER DYNAMIC: Who has leverage and why
4. THE PATTERN: Is this a one-time issue or a recurring pattern?
5. YOUR BLIND SPOT: What the user probably can't see about their own role
6. THEIR BLIND SPOT: What the other person probably can't see
7. HEALTHY RESPONSE: What a secure, mature person would do here
8. WHAT TO SAY: Exact words for the conversation that needs to happen
9. RED LINES: What would make this relationship unhealthy/toxic
10. IF IT ENDS: How to end it cleanly if that's the right call
11. IF IT STAYS: What needs to change for this to be healthy long-term

Be honest but kind. Don't take sides. See both perspectives clearly.`;

  const raw = await groqChat(
    [
      { role: "system", content: "You are AJIKE. You're a relationship diagnostician. Honest, kind, no sides." },
      { role: "user", content: prompt },
    ],
    { maxTokens: 3000, priority: 1 },
  );
  return raw ?? "Couldn't diagnose that relationship situation.";
}
