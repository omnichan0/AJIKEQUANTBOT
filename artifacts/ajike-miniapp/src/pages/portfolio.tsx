import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { PieChart, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const COLORS = ["#00ff88","#3b82f6","#f59e0b","#ef4444","#8b5cf6","#ec4899","#06b6d4","#84cc16"];

interface AssetSlice { label: string; value: number; pct: number; color: string; }

export default function PortfolioPage() {
  const [slices, setSlices] = useState<AssetSlice[]>([]);
  const [total, setTotal]   = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/miniapp/wallet", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json())
      .then(d => {
        const items: Array<{ label: string; value: number }> = [];
        if (d.evm)     for (const c of d.evm) if (c.usdcBalance > 0) items.push({ label: `USDC (${c.chain})`, value: c.usdcBalance });
        if (d.tron?.usdtBalance > 0) items.push({ label: "USDT (Tron)", value: d.tron.usdtBalance });
        if (d.bitcoin?.btcBalance > 0 && d.bitcoin?.btcUsdPrice) items.push({ label: "BTC", value: d.bitcoin.btcBalance * d.bitcoin.btcUsdPrice });
        if (d.solana?.solBalance > 0 && d.solana?.solUsdPrice)   items.push({ label: "SOL", value: d.solana.solBalance * d.solana.solUsdPrice });
        const tot = items.reduce((s, i) => s + i.value, 0);
        setTotal(tot);
        setSlices(items.map((i, idx) => ({ ...i, pct: tot > 0 ? (i.value/tot)*100 : 0, color: COLORS[idx % COLORS.length] })));
      })
      .finally(() => setLoading(false));
  }, []);

  // Simple SVG pie
  function buildPie(s: AssetSlice[]) {
    let cumAngle = 0;
    const cx = 80, cy = 80, r = 70;
    return s.map((slice, i) => {
      const angle = (slice.pct / 100) * 360;
      const startR = (cumAngle - 90) * Math.PI / 180;
      const endR   = (cumAngle + angle - 90) * Math.PI / 180;
      cumAngle += angle;
      const x1 = cx + r * Math.cos(startR), y1 = cy + r * Math.sin(startR);
      const x2 = cx + r * Math.cos(endR),   y2 = cy + r * Math.sin(endR);
      const large = angle > 180 ? 1 : 0;
      return <path key={i} d={`M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${large},1 ${x2},${y2} Z`} fill={slice.color} opacity="0.85" />;
    });
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <PieChart className="w-6 h-6" /> PORTFOLIO
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">Asset Allocation</p>
        </header>
        {loading && <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>}
        {!loading && slices.length > 0 && (
          <>
            <div className="flex justify-center">
              <svg viewBox="0 0 160 160" className="w-48 h-48">{buildPie(slices)}</svg>
            </div>
            <p className="font-mono text-center text-sm font-bold">Total: ${total.toLocaleString(undefined,{maximumFractionDigits:2})}</p>
            <div className="space-y-2">
              {slices.map(s => (
                <div key={s.label} className="flex items-center justify-between px-3 py-2 rounded bg-card/20 border border-border/30">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className="font-mono text-xs">{s.label}</span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-xs font-bold">${s.value.toFixed(2)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground ml-2">{s.pct.toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        {!loading && slices.length === 0 && (
          <p className="font-mono text-xs text-muted-foreground text-center py-10">No wallet balance found. Deposit to see your portfolio.</p>
        )}
      </div>
    </Layout>
  );
}
