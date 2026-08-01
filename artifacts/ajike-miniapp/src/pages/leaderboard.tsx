import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Trophy, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface LeaderEntry { rank: number; label: string; roiPct: number; totalTrades: number; winRate: number; }

export default function LeaderboardPage() {
  const [data, setData]     = useState<LeaderEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/miniapp/leaderboard", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json()).then(d => setData(d.leaders ?? [])).finally(() => setLoading(false));
  }, []);

  const medals = ["🥇","🥈","🥉"];

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Trophy className="w-6 h-6" /> LEADERBOARD
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">Top Performers · Opt-in · Anonymous</p>
        </header>
        {loading && <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>}
        <div className="space-y-2">
          {data.map((e, i) => (
            <div key={i} className={cn("flex items-center justify-between px-3 py-3 rounded border bg-card/20", i < 3 ? "border-primary/40" : "border-border/30")}>
              <div className="flex items-center gap-3">
                <span className="font-mono text-lg w-8">{medals[i] ?? `#${i+1}`}</span>
                <div>
                  <p className="font-mono text-xs font-bold">{e.label}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{e.totalTrades} trades · {e.winRate.toFixed(0)}% win rate</p>
                </div>
              </div>
              <span className={cn("font-mono text-sm font-bold", e.roiPct >= 0 ? "text-green-400" : "text-red-400")}>
                {e.roiPct >= 0 ? "+" : ""}{e.roiPct.toFixed(1)}%
              </span>
            </div>
          ))}
          {!loading && data.length === 0 && (
            <p className="font-mono text-xs text-muted-foreground text-center py-8">Leaderboard populates as trades close.</p>
          )}
        </div>
      </div>
    </Layout>
  );
}
