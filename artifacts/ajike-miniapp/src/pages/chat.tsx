import { useState, useRef, useEffect, useCallback } from "react";
import { Layout } from "@/components/layout";
import { Send, Loader2, Bot, User as UserIcon, Brain, Zap, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useGetMiniAppProfile } from "@workspace/api-client-react";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  ts: number;
  streaming?: boolean;
}

function getInitData() {
  return window.Telegram?.WebApp?.initData ?? "";
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    headers: { "x-telegram-init-data": getInitData() },
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function WelcomeMessage({ firstName }: { firstName?: string | null }) {
  return firstName
    ? `${firstName}. I've been watching the market while you were gone. What's on your mind?`
    : "I've been watching the market. What do you need?";
}

export default function Chat() {
  const { data: profile } = useGetMiniAppProfile();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Load persistent chat history from DB on mount
  useEffect(() => {
    void (async () => {
      try {
        const data = await apiGet<{ messages: Message[]; hasMore: boolean }>(
          "/miniapp/chat/history?limit=50"
        );
        if (data.messages && data.messages.length > 0) {
          const historyMessages: Message[] = data.messages.map((m) => ({
            id: `db-${m.id}`,
            role: m.role as "user" | "assistant",
            content: m.content,
            ts: m.ts,
          }));
          setMessages([
            {
              id: "welcome",
              role: "assistant",
              content: WelcomeMessage({ firstName: profile?.firstName }),
              ts: 0,
            },
            ...historyMessages,
          ]);
        }
      } catch {
        // If history fails, just show welcome
      }
      setHistoryLoaded(true);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If no history found, show welcome
  useEffect(() => {
    if (historyLoaded && messages.length === 0) {
      setMessages([
        {
          id: "welcome",
          role: "assistant",
          content: WelcomeMessage({ firstName: profile?.firstName }),
          ts: Date.now(),
        },
      ]);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyLoaded, profile?.firstName]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const handleSend = async () => {
    const msg = input.trim();
    if (!msg || loading) return;
    setInput("");

    const userMsg: Message = { id: crypto.randomUUID(), role: "user", content: msg, ts: Date.now() };
    const assistantId = crypto.randomUUID();

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "", ts: Date.now(), streaming: true },
    ]);
    setLoading(true);

    const tg = window.Telegram?.WebApp;
    const initData = tg?.initData ?? "";

    abortRef.current = new AbortController();

    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/miniapp/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-telegram-init-data": initData,
        },
        body: JSON.stringify({ message: msg }),
        signal: abortRef.current.signal,
      });

      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { reply?: string; error?: string };
        const reply = data.reply ?? data.error ?? "Couldn't reach me right now — try again.";
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: reply, streaming: false } : m)),
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;
          try {
            const evt = JSON.parse(raw) as { chunk?: string; done?: boolean; fullReply?: string; tokenLimit?: boolean };
            if (evt.done) {
              const finalText = evt.fullReply || accumulated;
              const displayText = evt.tokenLimit
                ? finalText + "\n\n_I've reached my token limit for this section. Say 'continue' and I'll pick up right where I left off._"
                : finalText;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: displayText, streaming: false } : m,
                ),
              );
            } else if (evt.chunk) {
              accumulated += evt.chunk;
              const snap = accumulated;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, content: snap, streaming: true } : m,
                ),
              );
            }
          } catch {
            /* skip */
          }
        }
      }
    } catch (err: unknown) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || err.message.includes("aborted"));
      if (!isAbort) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: "Connection hiccup — try again.", streaming: false }
              : m,
          ),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
        );
      }
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <Layout>
      <div className="flex flex-col h-[calc(100dvh-130px)] -mx-4 -mt-1">
        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border/50 bg-background/80 backdrop-blur-sm shrink-0">
          <div className="relative">
            <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
              <Brain className="w-4 h-4 text-primary" />
            </div>
            {loading && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-background animate-pulse" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-mono text-sm font-bold text-foreground">AJIKE</p>
            <p className="font-mono text-[10px] flex items-center gap-1">
              {loading ? (
                <span className="text-amber-400 flex items-center gap-1">
                  <Zap className="w-2.5 h-2.5" />
                  REASONING...
                </span>
              ) : (
                <span className="text-green-500 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse inline-block" />
                  ONLINE — AUTONOMOUS
                </span>
              )}
            </p>
          </div>
          <button
            onClick={() => setShowHistory((s) => !s)}
            className="text-[10px] font-mono text-muted-foreground/50 hover:text-muted-foreground transition-colors px-2 py-1 rounded border border-border/30 hover:border-border/60 flex items-center gap-1"
          >
            <History className="w-3 h-3" />
            {showHistory ? "hide" : "history"}
          </button>
          {loading && (
            <button
              onClick={() => abortRef.current?.abort()}
              className="text-[10px] font-mono text-muted-foreground/50 hover:text-muted-foreground transition-colors px-2 py-1 rounded border border-border/30 hover:border-border/60"
            >
              stop
            </button>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 scroll-smooth">
          {!historyLoaded ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground/40" />
            </div>
          ) : (
            <>
              {showHistory && (
                <div className="text-[10px] font-mono text-muted-foreground/40 text-center pb-2 border-b border-border/30 mb-2">
                  Showing full persistent history — your conversation never disappears
                </div>
              )}
              {messages.map((msg) => (
                <div key={msg.id} className={cn("flex gap-2", msg.role === "user" ? "flex-row-reverse" : "flex-row")}>
                  <div
                    className={cn(
                      "w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                      msg.role === "assistant"
                        ? "bg-primary/10 border border-primary/30"
                        : "bg-secondary border border-border",
                    )}
                  >
                    {msg.role === "assistant" ? (
                      <Bot className="w-3.5 h-3.5 text-primary" />
                    ) : (
                      <UserIcon className="w-3.5 h-3.5 text-muted-foreground" />
                    )}
                  </div>

                  <div
                    className={cn(
                      "max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                      msg.role === "assistant"
                        ? "bg-card/80 border border-border/50 text-foreground rounded-tl-sm"
                        : "bg-primary text-primary-foreground rounded-tr-sm",
                    )}
                  >
                    {msg.content ? (
                      <p className="whitespace-pre-wrap break-words font-sans">{msg.content}</p>
                    ) : msg.streaming ? (
                      <span className="flex items-center gap-1 py-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.3s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce [animation-delay:-0.15s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce" />
                      </span>
                    ) : null}

                    {msg.streaming && msg.content && (
                      <span className="inline-block w-0.5 h-3.5 bg-primary/80 ml-0.5 animate-pulse align-text-bottom" />
                    )}

                    <p
                      className={cn(
                        "text-[10px] mt-1 font-mono",
                        msg.role === "assistant" ? "text-muted-foreground/40" : "text-primary-foreground/50"
                      )}
                    >
                      {msg.ts > 0 ? new Date(msg.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                    </p>
                  </div>
                </div>
              ))}
            </>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="px-4 py-3 border-t border-border/50 bg-background/80 backdrop-blur-sm shrink-0">
          <div className="flex gap-2 items-end">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask AJIKE anything... (say 'continue' to resume long-form)"
              className="resize-none min-h-[44px] max-h-32 text-sm"
              rows={1}
              disabled={loading}
            />
            <Button
              size="icon"
              onClick={() => void handleSend()}
              disabled={loading || !input.trim()}
              className="shrink-0 h-11 w-11 bg-primary hover:bg-primary/90"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </div>
          <p className="text-[10px] font-mono text-muted-foreground/40 text-center mt-1.5">
            Enter to send · Shift+Enter for new line · History persists forever
          </p>
        </div>
      </div>
    </Layout>
  );
}
