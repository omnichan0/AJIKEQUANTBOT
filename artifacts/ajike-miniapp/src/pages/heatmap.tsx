import { useState, useEffect, useMemo } from "react";
import { Layout } from "@/components/layout";
import { Grid3x3, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface PriceItem { symbol: string; price: number; sources: string[]; at: number; }

function colorForChange(pct: number): string {
  if (pct > 5)  return "bg-green-400 text-black";
  if (pct > 3)  return "bg-green-500 text-black";
  if (pct > 1)  return "bg-green-700 text-white";
  if (pct > 0)  return "bg-green-900 text-green-300";
  if (pct > -1) return "bg-red-900 text-red-300";
  if (pct > -3) return "bg-red-700 text-white";
  if (pct > -5) return "bg-red-500 text-white";
  return "bg-red-400 text-white";
}

export default function HeatmapPage() {
  const [prices, setPrices]         = useState<PriceItem[]>([]);
  const [prevMap, setPrev]          = useState<Map<string, number>>(new Map());
  const [loading, setLoading]       = useState(true);
  const [selected, setSelected]     = useState<PriceItem | null>(null);

  useEffect(() => {
    let alive = true;
    async function poll() {
      const r = await fetch("/api/ticker", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } }).catch(() => null);
      if (r?.ok) {
        const d = await r.json();
        setPrices(prev => { setPrev(new Map(prev.map(p => [p.symbol, p.price]))); return d.prices ?? []; });
        setLoading(false);
      }
      if (alive) setTimeout(poll, 3000);
    }
    poll();
    return () => { alive = false; };
  }, []);

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Grid3x3 className="w-6 h-6" /> MARKET HEATMAP
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            All Assets · 3-second refresh · Tap for detail
          </p>
        </header>

        {loading && <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>}

        {selected && (
          <div className="bg-card/50 border border-border rounded p-3 space-y-1">
            <p className="font-mono text-sm font-bold">{selected.symbol.replace("USDT","")}</p>
            <p className="font-mono text-xs text-primary">${selected.price.toLocaleString(undefined, { maximumFractionDigits: 4 })}</p>
            <p className="font-mono text-[10px] text-muted-foreground">Sources: {selected.sources.join(" · ")}</p>
            <button onClick={() => setSelected(null)} className="font-mono text-[10px] text-muted-foreground underline">dismiss</button>
          </div>
        )}

        <div className="grid grid-cols-4 gap-1.5">
          {prices.map(item => {
            const prev    = prevMap.get(item.symbol);
            const changePct = prev ? ((item.price - prev) / prev * 100) : 0;
            const base    = item.symbol.replace("USDT","").replace("USD","");
            const size    = base.length <= 3 ? "text-xs" : "text-[10px]";
            return (
              <button key={item.symbol}
                className={cn("rounded p-2 flex flex-col items-center justify-center min-h-[56px] transition-all active:scale-95", colorForChange(changePct))}
                onClick={() => setSelected(item)}
              >
                <span className={cn("font-mono font-bold", size)}>{base}</span>
                <span className="font-mono text-[9px] opacity-80">
                  {changePct >= 0 ? "+" : ""}{changePct.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Layout>
  );
}
