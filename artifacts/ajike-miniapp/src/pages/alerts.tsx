import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Bell, BellOff, Plus, Trash2, Loader2, TrendingUp, TrendingDown } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface Alert { id: number; symbol: string; condition: string; target: string; channel: string; }

function getInitData() { return window.Telegram?.WebApp?.initData ?? ""; }

export default function AlertsPage() {
  const [alerts, setAlerts]   = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [symbol, setSymbol]   = useState("");
  const [price, setPrice]     = useState("");
  const [condition, setCond]  = useState<"above" | "below">("above");
  const [saving, setSaving]   = useState(false);
  const [msg, setMsg]         = useState("");

  async function load() {
    setLoading(true);
    const r = await fetch("/api/miniapp/alerts", { headers: { "x-telegram-init-data": getInitData() } });
    const d = await r.json();
    setAlerts(d.alerts ?? []);
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function addAlert() {
    if (!symbol || !price) return;
    setSaving(true); setMsg("");
    const r = await fetch("/api/miniapp/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
      body: JSON.stringify({ symbol: symbol.toUpperCase(), condition, target: parseFloat(price) }),
    });
    const d = await r.json();
    if (r.ok) { setMsg("✅ Alert set!"); setSymbol(""); setPrice(""); await load(); }
    else setMsg(`❌ ${d.error ?? "Failed"}`);
    setSaving(false);
  }

  async function removeAlert(id: number) {
    await fetch(`/api/miniapp/alerts/${id}`, {
      method: "DELETE", headers: { "x-telegram-init-data": getInitData() },
    });
    await load();
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Bell className="w-6 h-6" /> PRICE ALERTS
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            All assets · Telegram + WhatsApp delivery
          </p>
        </header>

        <Card className="bg-card/30 border-border/50">
          <CardContent className="p-4 space-y-3">
            <p className="font-mono text-[10px] text-muted-foreground uppercase">New Alert</p>
            <div className="flex gap-2">
              <Input value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())}
                placeholder="BTC / ETH / SOL..." className="font-mono text-sm h-9 bg-secondary/40 border-border/50 w-32" />
              <div className="flex rounded overflow-hidden border border-border/50">
                <button onClick={() => setCond("above")}
                  className={cn("px-3 font-mono text-[10px] uppercase transition-colors",
                    condition === "above" ? "bg-green-600 text-white" : "bg-secondary/40 text-muted-foreground"
                  )}>
                  <TrendingUp className="w-3 h-3" />
                </button>
                <button onClick={() => setCond("below")}
                  className={cn("px-3 font-mono text-[10px] uppercase transition-colors",
                    condition === "below" ? "bg-red-600 text-white" : "bg-secondary/40 text-muted-foreground"
                  )}>
                  <TrendingDown className="w-3 h-3" />
                </button>
              </div>
              <Input value={price} onChange={e => setPrice(e.target.value)}
                placeholder="Price..." className="font-mono text-sm h-9 bg-secondary/40 border-border/50 flex-1"
                type="number" />
            </div>
            <Button onClick={addAlert} disabled={saving || !symbol || !price}
              className="w-full h-9 font-mono text-xs gap-2">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              SET ALERT
            </Button>
            {msg && <p className="font-mono text-[10px] text-center">{msg}</p>}
          </CardContent>
        </Card>

        <div className="space-y-2">
          <p className="font-mono text-[10px] text-muted-foreground uppercase">Active Alerts ({alerts.length})</p>
          {loading && <Loader2 className="w-5 h-5 animate-spin text-primary mx-auto" />}
          {!loading && alerts.length === 0 && (
            <div className="text-center py-8">
              <BellOff className="w-8 h-8 text-muted-foreground mx-auto mb-2 opacity-40" />
              <p className="font-mono text-xs text-muted-foreground">No active alerts</p>
            </div>
          )}
          {alerts.map(a => (
            <div key={a.id} className="flex items-center justify-between px-3 py-2 rounded border border-border/30 bg-card/20">
              <div className="flex items-center gap-2">
                <Bell className="w-3 h-3 text-primary" />
                <span className="font-mono text-xs font-bold">{a.symbol.replace("USDT","")}</span>
                <Badge variant="outline" className={cn("font-mono text-[9px]",
                  a.condition === "above" ? "border-green-500 text-green-500" : "border-red-500 text-red-500"
                )}>{a.condition === "above" ? ">" : "<"} ${Number(a.target).toLocaleString()}</Badge>
              </div>
              <button onClick={() => removeAlert(a.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </Layout>
  );
}
