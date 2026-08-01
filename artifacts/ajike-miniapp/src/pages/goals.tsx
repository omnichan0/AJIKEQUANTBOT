import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Target, Loader2, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Goal { id: number; title: string; emoji: string; targetUsdt: string; currentUsdt: string; deadline: string | null; isCompleted: boolean; }

function getInitData() { return window.Telegram?.WebApp?.initData ?? ""; }

export default function GoalsPage() {
  const [goals, setGoals]   = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle]   = useState("");
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const r = await fetch("/api/miniapp/goals", { headers: { "x-telegram-init-data": getInitData() } });
    const d = await r.json();
    setGoals(d.goals ?? []);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function addGoal() {
    if (!title || !target) return;
    setSaving(true);
    await fetch("/api/miniapp/goals", { method: "POST", headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() }, body: JSON.stringify({ title, targetUsdt: parseFloat(target) }) });
    setTitle(""); setTarget("");
    await load();
    setSaving(false);
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Target className="w-6 h-6" /> LIFE GOALS
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">Track Real-World Milestones</p>
        </header>
        <div className="flex gap-2">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Buy a house..." className="font-mono text-xs h-9 bg-secondary/40 border-border/50 flex-1" />
          <Input value={target} onChange={e => setTarget(e.target.value)} placeholder="$50000" type="number" className="font-mono text-xs h-9 bg-secondary/40 border-border/50 w-28" />
          <Button onClick={addGoal} disabled={saving} className="h-9 font-mono text-xs px-3">SET</Button>
        </div>
        {loading && <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>}
        {goals.map(g => {
          const current = Number(g.currentUsdt ?? 0);
          const target  = Number(g.targetUsdt);
          const pct     = Math.min(100, Math.round((current / target) * 100));
          return (
            <Card key={g.id} className={cn("bg-card/30 border-border/50", g.isCompleted && "border-green-500/50")}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold">{g.emoji ?? "🎯"} {g.title}</span>
                  {g.isCompleted && <CheckCircle2 className="w-4 h-4 text-green-400" />}
                </div>
                <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
                  <span>${current.toFixed(2)} saved</span>
                  <span>${target.toLocaleString()} goal</span>
                </div>
                <Progress value={pct} className="h-2" />
                <p className="font-mono text-[10px] text-primary">{pct}% complete</p>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </Layout>
  );
}
