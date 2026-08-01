import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Loader2, Download, FileText, Play, ArrowLeft, Clock, ChevronRight, PenTool, BookOpen, Film, Code2, Briefcase, GraduationCap, FlaskConical, BookMarked } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Category {
  id: string;
  name: string;
  icon: string;
  description: string;
}

interface Generation {
  id: number;
  title: string;
  preview: string;
  length: number;
  ts: number;
  content: string;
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

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  "movie": Film,
  "textbook": BookOpen,
  "novel": BookMarked,
  "essay": PenTool,
  "coding": Code2,
  "business": Briefcase,
  "syllabus": GraduationCap,
  "research": FlaskConical,
};

export default function LongFormPage() {
  const [view, setView] = useState<"catalog" | "generations" | "reader">("catalog");
  const [categories, setCategories] = useState<Category[]>([]);
  const [generations, setGenerations] = useState<Generation[]>([]);
  const [selectedGen, setSelectedGen] = useState<Generation | null>(null);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [genStatus, setGenStatus] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [catData, genData] = await Promise.all([
          apiGet<{ categories: Category[] }>("/miniapp/longform/categories"),
          apiGet<{ generations: Generation[] }>("/miniapp/longform"),
        ]);
        setCategories(catData.categories);
        setGenerations(genData.generations);
      } catch {
        // ignore
      }
      setLoading(false);
    })();
  }, []);

  const startGeneration = async (categoryId: string) => {
    if (!prompt.trim()) return;
    setGenerating(true);
    setGenStatus("Starting generation...");

    const promptMap: Record<string, string> = {
      movie: `Write a full screenplay for: ${prompt}. Include scene headings, action lines, character dialogue, and transitions.`,
      textbook: `Write a textbook chapter on: ${prompt}. Include sections, subsections, examples, key terms, and exercises.`,
      novel: `Write a novel chapter for: ${prompt}. Include rich character development, scene-setting, dialogue, and plot advancement.`,
      essay: `Write a deep analytical essay on: ${prompt}. Include thesis, arguments, evidence, counterarguments, and conclusion.`,
      coding: `Design a full-stack project for: ${prompt}. Include architecture, tech stack, file structure, key code snippets, and setup instructions.`,
      business: `Write a complete business plan for: ${prompt}. Include executive summary, market analysis, financial projections, and strategy.`,
      syllabus: `Create a course syllabus for: ${prompt}. Include modules, weekly schedule, readings, assignments, and grading rubric.`,
      research: `Write a research paper on: ${prompt}. Include abstract, literature review, methodology, findings, and references.`,
    };

    const fullPrompt = promptMap[categoryId] || prompt;

    try {
      setGenStatus("AJIKE is writing...");
      const data = await apiPost<{ reply: string; intent: string }>("/miniapp/chat", { message: fullPrompt });
      setGenStatus("Done! Check your generations.");
      // Refresh generations list
      const genData = await apiGet<{ generations: Generation[] }>("/miniapp/longform");
      setGenerations(genData.generations);
      setPrompt("");
      setView("generations");
    } catch {
      setGenStatus("Generation failed — try again.");
    } finally {
      setGenerating(false);
    }
  };

  const downloadGeneration = (gen: Generation) => {
    const blob = new Blob([gen.content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${gen.title.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 50)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground/40" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <FileText className="w-6 h-6" /> LONG FORM
          </h1>
          <p className="text-xs text-muted-foreground mt-1 font-mono">
            Generate and download full-length content
          </p>
        </header>

        {/* View toggle */}
        <div className="flex gap-2">
          <Button
            variant={view === "catalog" ? "default" : "outline"}
            size="sm"
            onClick={() => setView("catalog")}
            className="font-mono text-xs"
          >
            Create
          </Button>
          <Button
            variant={view === "generations" ? "default" : "outline"}
            size="sm"
            onClick={() => setView("generations")}
            className="font-mono text-xs"
          >
            Library ({generations.length})
          </Button>
        </div>

        {/* CATALOG VIEW */}
        {view === "catalog" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {categories.map((cat) => {
                const Icon = iconMap[cat.id] || FileText;
                return (
                  <button
                    key={cat.id}
                    onClick={() => {
                      setPrompt("");
                      setGenStatus("");
                    }}
                    className={cn(
                      "p-4 rounded-xl border text-left transition-all",
                      "bg-card/50 border-border/50 hover:border-primary/50 hover:bg-card/80"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-bold text-foreground">{cat.name}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5 leading-tight">{cat.description}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Prompt input */}
            <div className="space-y-3 pt-2">
              <div className="space-y-2">
                <p className="text-xs font-mono text-muted-foreground">Select a category and describe what you want:</p>
                <div className="flex gap-2 flex-wrap">
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => {
                        // Track selected category by storing in prompt placeholder
                        const el = document.getElementById("lf-prompt") as HTMLTextAreaElement;
                        if (el) el.placeholder = `${cat.icon} ${cat.name}: Describe your project...`;
                        el.dataset.category = cat.id;
                      }}
                      className="text-[10px] font-mono px-2 py-1 rounded-md border border-border/50 hover:border-primary/50 hover:bg-primary/5 text-muted-foreground"
                    >
                      {cat.icon} {cat.name}
                    </button>
                  ))}
                </div>
                <textarea
                  id="lf-prompt"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Select a category above, then describe your project..."
                  className="w-full min-h-[80px] max-h-48 p-3 rounded-xl bg-card/50 border border-border/50 text-sm resize-none focus:outline-none focus:border-primary/50"
                  rows={3}
                />
              </div>

              <Button
                onClick={() => {
                  const el = document.getElementById("lf-prompt") as HTMLTextAreaElement;
                  const cat = el?.dataset.category || "essay";
                  void startGeneration(cat);
                }}
                disabled={!prompt.trim() || generating}
                className="w-full font-mono text-sm"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    {genStatus || "Generating..."}
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 mr-2" />
                    Generate
                  </>
                )}
              </Button>
              {genStatus && generating && (
                <p className="text-[10px] font-mono text-amber-400 text-center">{genStatus}</p>
              )}
              <p className="text-[10px] font-mono text-muted-foreground/40 text-center">
                Say "continue" in chat to extend long generations
              </p>
            </div>
          </div>
        )}

        {/* GENERATIONS LIBRARY */}
        {view === "generations" && (
          <div className="space-y-3">
            {generations.length === 0 ? (
              <div className="text-center py-12">
                <FileText className="w-10 h-10 text-muted-foreground/20 mx-auto mb-3" />
                <p className="text-sm font-mono text-muted-foreground">No generations yet</p>
                <p className="text-[10px] font-mono text-muted-foreground/50 mt-1">
                  Create one from the catalog above
                </p>
              </div>
            ) : (
              generations.map((gen) => (
                <div
                  key={gen.id}
                  className="p-4 rounded-xl border border-border/50 bg-card/50 hover:border-primary/40 transition-all cursor-pointer"
                  onClick={() => {
                    setSelectedGen(gen);
                    setView("reader");
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-sm font-bold text-foreground truncate">{gen.title}</p>
                      <p className="text-[10px] text-muted-foreground mt-1 line-clamp-2">{gen.preview}...</p>
                      <div className="flex items-center gap-3 mt-2">
                        <span className="text-[10px] font-mono text-muted-foreground/50 flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          {new Date(gen.ts).toLocaleDateString()}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground/50">
                          {(gen.length / 1000).toFixed(1)}K chars
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground/40 shrink-0 mt-1" />
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* READER VIEW */}
        {view === "reader" && selectedGen && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setView("generations")}
                className="font-mono text-xs"
              >
                <ArrowLeft className="w-4 h-4 mr-1" />
                Back
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadGeneration(selectedGen)}
                className="font-mono text-xs ml-auto"
              >
                <Download className="w-4 h-4 mr-1" />
                Download
              </Button>
            </div>

            <div className="p-5 rounded-xl border border-border/50 bg-card/50">
              <h2 className="font-mono text-base font-bold text-foreground mb-3">
                {selectedGen.title}
              </h2>
              <div className="flex items-center gap-3 mb-4 pb-3 border-b border-border/30">
                <span className="text-[10px] font-mono text-muted-foreground/50 flex items-center gap-1">
                  <Clock className="w-2.5 h-2.5" />
                  {new Date(selectedGen.ts).toLocaleString()}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground/50">
                  {selectedGen.length.toLocaleString()} chars
                </span>
              </div>
              <div className="prose prose-sm max-w-none">
                <p className="whitespace-pre-wrap text-sm leading-relaxed font-sans text-foreground/90">
                  {selectedGen.content}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
