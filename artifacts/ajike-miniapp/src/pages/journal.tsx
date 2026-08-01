import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { BookOpen, Loader2, Brain } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const EMOTIONS = ["😱","😰","😐","😊","🧘"];
const MISTAKE_COLORS: Record<string, string> = { fomo: "border-red-500 text-red-500", revenge: "border-orange-500 text-orange-500", overleverage: "border-yellow-500 text-yellow-500", no_stop: "border-pink-500 text-pink-500" };

interface JournalEntry { id: number; tradeId: number | null; notes: string | null; emotionRating: number | null; mistakeFlag: string | null; lessonLearned: string | null; createdAt: string; }

export default function JournalPage() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/miniapp/journal", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json()).then(d => setEntries(d.entries ?? [])).finally(() => setLoading(false));
  }, []);

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <BookOpen className="w-6 h-6" /> TRADE JOURNAL
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">Annotate · Learn · Improve</p>
        </header>
        <p className="font-mono text-[10px] text-muted-foreground">Add notes via Telegram: /annotate_trade &lt;tradeId&gt; &lt;emotion 1-5&gt; &lt;mistake&gt; &lt;lesson&gt;</p>
        {loading && <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>}
        {entries.map(e => (
          <Card key={e.id} className="bg-card/30 border-border/50">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] text-muted-foreground">{new Date(e.createdAt).toLocaleDateString()}</span>
                {e.emotionRating && <span className="text-lg">{EMOTIONS[e.emotionRating - 1]}</span>}
                {e.mistakeFlag && <Badge variant="outline" className={cn("font-mono text-[9px]", MISTAKE_COLORS[e.mistakeFlag] ?? "")}>{e.mistakeFlag}</Badge>}
              </div>
              {e.notes && <p className="font-mono text-xs">{e.notes}</p>}
              {e.lessonLearned && <p className="font-mono text-[10px] text-primary italic">Lesson: {e.lessonLearned}</p>}
            </CardContent>
          </Card>
        ))}
        {!loading && entries.length === 0 && (
          <div className="text-center py-8">
            <Brain className="w-8 h-8 text-muted-foreground mx-auto mb-2 opacity-40" />
            <p className="font-mono text-xs text-muted-foreground">No journal entries yet.</p>
          </div>
        )}
      </div>
    </Layout>
  );
}
