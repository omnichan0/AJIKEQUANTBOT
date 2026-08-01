/**
 * Live Price Ticker — ALL assets from all connected brokers
 * Pyth / Hyperliquid / dYdX + Bybit feeds
 * Updates every 2 seconds via polling (no WS needed in miniapp)
 */
import { useState, useEffect, useMemo } from "react";
import { Layout } from "@/components/layout";
import { Activity, Search, TrendingUp, TrendingDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface PriceItem {
  symbol: string;
  price: number;
  sources: string[];
  at: number;
}

function useTickerFeed() {
  const [prices, setPrices] = useState<PriceItem[]>([]);
  const [prevPrices, setPrev] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const r = await fetch("/api/ticker", {
          headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
        });
        const d = await r.json();
        setPrices(prev => {
          const map = new Map(prev.map(p => [p.symbol, p.price]));
          setPrev(map);
          return d.prices ?? [];
        });
        setLoading(false);
      } catch {}
      if (alive) setTimeout(poll, 2000);
    }
    poll();
    return () => { alive = false; };
  }, []);

  return { prices, prevPrices, loading };
}

function formatPrice(p: number): string {
  if (p >= 1000) return p.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (p >= 1)    return p.toFixed(4);
  return p.toFixed(6);
}

export default function TickerPage() {
  const { prices, prevPrices, loading } = useTickerFeed();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search) return prices;
    return prices.filter(p => p.symbol.toLowerCase().includes(search.toLowerCase()));
  }, [prices, search]);

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Activity className="w-6 h-6" /> LIVE MARKETS
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            All Assets · Pyth · Hyperliquid · dYdX · Bybit
          </p>
        </header>

        <div className="relative">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search symbol..."
            className="pl-9 font-mono text-sm h-9 bg-secondary/40 border-border/50"
          />
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-40">
            <Activity className="w-6 h-6 text-primary animate-pulse" />
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map(item => {
              const prev    = prevPrices.get(item.symbol);
              const up      = prev !== undefined && item.price > prev;
              const down    = prev !== undefined && item.price < prev;
              const base    = item.symbol.replace(/USDT$/, "");
              const stale   = Date.now() - item.at > 10_000;
              return (
                <div key={item.symbol}
                  className={cn(
                    "flex items-center justify-between px-3 py-2 rounded border border-border/30",
                    "bg-card/20 transition-colors duration-300",
                    up   && "border-green-500/30 bg-green-500/5",
                    down && "border-red-500/30 bg-red-500/5",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-foreground w-20 truncate">{base}</span>
                    <span className="font-mono text-[10px] text-muted-foreground hidden sm:inline">
                      {item.sources.join("·")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={cn(
                      "font-mono text-sm font-bold tabular-nums",
                      up && "text-green-400",
                      down && "text-red-400",
                      !up && !down && "text-foreground",
                    )}>
                      ${formatPrice(item.price)}
                    </span>
                    {up   && <TrendingUp  className="w-3 h-3 text-green-400" />}
                    {down && <TrendingDown className="w-3 h-3 text-red-400"  />}
                    {stale && <span className="w-1.5 h-1.5 rounded-full bg-yellow-500" title="Stale" />}
                    {!stale && <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />}
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <p className="text-center font-mono text-xs text-muted-foreground py-8">No symbols found</p>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
