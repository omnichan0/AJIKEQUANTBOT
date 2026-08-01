/**
 * messageCompat.ts — AJIKE native message type definitions (no LangChain)
 * AJIKE's native message type definitions (no external frameworks).
 */
export class HumanMessage {
  content: string;
  constructor(content: string) { this.content = content; }
}
export class SystemMessage {
  content: string;
  constructor(content: string) { this.content = content; }
}
export class AIMessage {
  content: string;
  constructor(content: string) { this.content = content; }
}
