import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Newspaper, Loader2, ExternalLink, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface NewsItem { title: string; source: string; url: string; sentiment: string; at: number; }

export default function NewsPage() {
  const [items, setItems]     = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/miniapp/news", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json()).then(d => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, []);

  const sentimentIcon = (s: string) => {
    if (s === "bullish" || s === "positive") return <TrendingUp className="w-3 h-3 text-green-400" />;
    if (s === "bearish" || s === "negative") return <TrendingDown className="w-3 h-3 text-red-400" />;
    return <Minus className="w-3 h-3 text-muted-foreground" />;
  };

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Newspaper className="w-6 h-6" /> MARKET INTEL
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Live News · Sentiment Analysis
          </p>
        </header>
        {loading && <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>}
        {!loading && items.length === 0 && (
          <p className="font-mono text-xs text-muted-foreground text-center py-10">No news loaded yet — check back shortly.</p>
        )}
        <div className="space-y-3">
          {items.map((item, i) => (
            <a key={i} href={item.url} target="_blank" rel="noopener noreferrer"
              className="block px-3 py-3 rounded border border-border/30 bg-card/20 hover:bg-card/40 transition-colors space-y-1">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex-shrink-0">{sentimentIcon(item.sentiment)}</div>
                <p className="font-mono text-xs leading-relaxed text-foreground">{item.title}</p>
                <ExternalLink className="w-3 h-3 text-muted-foreground flex-shrink-0 mt-0.5" />
              </div>
              <div className="flex items-center gap-2 pl-5">
                <Badge variant="outline" className="font-mono text-[9px] border-muted text-muted-foreground">{item.source}</Badge>
                <span className="font-mono text-[9px] text-muted-foreground">{new Date(item.at).toLocaleTimeString()}</span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </Layout>
  );
}
