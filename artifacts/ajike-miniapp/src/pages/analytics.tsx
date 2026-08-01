/**
 * P&L Analytics — trade history chart + stats
 * Pulls from /api/miniapp/trades-history
 */
import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { TrendingUp, TrendingDown, BarChart2, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface TradeHistoryItem {
  id: number;
  symbol: string;
  side: string;
  pnl: number;
  entryPrice: number;
  exitPrice: number;
  closedAt: string;
  reason: string;
}

interface AnalyticsData {
  trades: TradeHistoryItem[];
  totalPnl: number;
  winRate: number;
  totalTrades: number;
  wins: number;
  losses: number;
}

function MiniChart({ trades }: { trades: TradeHistoryItem[] }) {
  if (trades.length < 2) return (
    <div className="h-24 flex items-center justify-center font-mono text-[10px] text-muted-foreground">
      Not enough data for chart
    </div>
  );

  // Cumulative P&L
  let cumulative = 0;
  const points = trades.map(t => { cumulative += t.pnl; return cumulative; });
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const W = 300, H = 80;

  const path = points.map((v, i) => {
    const x = (i / (points.length - 1)) * W;
    const y = H - ((v - min) / range) * H;
    return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");

  const isPositive = cumulative >= 0;

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-24" preserveAspectRatio="none">
        <defs>
          <linearGradient id="pnlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={isPositive ? "#22c55e" : "#ef4444"} stopOpacity="0.3" />
            <stop offset="100%" stopColor={isPositive ? "#22c55e" : "#ef4444"} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path
          d={`${path} L${W},${H} L0,${H} Z`}
          fill="url(#pnlGrad)"
        />
        <path
          d={path}
          fill="none"
          stroke={isPositive ? "#22c55e" : "#ef4444"}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <line x1="0" y1={H - ((-min) / range) * H} x2={W} y2={H - ((-min) / range) * H}
          stroke="#ffffff20" strokeWidth="1" strokeDasharray="4 4" />
      </svg>
    </div>
  );
}

export default function AnalyticsPage() {
  const [data, setData]     = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]   = useState("");

  useEffect(() => {
    fetch("/api/miniapp/trades-history?limit=50", {
      headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
    })
      .then(r => r.json())
      .then(setData)
      .catch(() => setError("Could not load trade history"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <BarChart2 className="w-6 h-6" /> P&L ANALYTICS
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Trade Performance History
          </p>
        </header>

        {loading && (
          <div className="flex items-center justify-center h-40">
            <Loader2 className="w-6 h-6 text-primary animate-spin" />
          </div>
        )}
        {error && <p className="font-mono text-xs text-destructive">{error}</p>}

        {data && (
          <>
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Total P&L", val: `${data.totalPnl >= 0 ? "+" : ""}$${data.totalPnl.toFixed(2)}`, pos: data.totalPnl >= 0 },
                { label: "Win Rate",  val: `${data.winRate.toFixed(0)}%`,   pos: data.winRate >= 50 },
                { label: "Trades",    val: String(data.totalTrades),         pos: true },
              ].map(({ label, val, pos }) => (
                <Card key={label} className="bg-card/30 border-border/50">
                  <CardContent className="p-3 text-center">
                    <p className="font-mono text-[10px] text-muted-foreground uppercase">{label}</p>
                    <p className={cn("font-mono text-base font-bold mt-1", pos ? "text-green-400" : "text-red-400")}>{val}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card className="bg-card/30 border-border/50">
              <CardContent className="p-4">
                <p className="font-mono text-[10px] text-muted-foreground uppercase mb-2">Cumulative P&L</p>
                <MiniChart trades={data.trades} />
              </CardContent>
            </Card>

            <div className="space-y-2">
              <p className="font-mono text-[10px] text-muted-foreground uppercase">Recent Trades</p>
              {data.trades.slice(0, 15).map(t => (
                <div key={t.id} className="flex items-center justify-between px-3 py-2 rounded border border-border/30 bg-card/20">
                  <div>
                    <span className="font-mono text-xs font-bold">{t.symbol}</span>
                    <Badge variant="outline" className={cn("ml-2 font-mono text-[9px]",
                      t.side === "Buy" ? "border-green-500 text-green-500" : "border-red-500 text-red-500"
                    )}>{t.side}</Badge>
                  </div>
                  <span className={cn("font-mono text-xs font-bold",
                    t.pnl >= 0 ? "text-green-400" : "text-red-400"
                  )}>
                    {t.pnl >= 0 ? "+" : ""}${t.pnl.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
