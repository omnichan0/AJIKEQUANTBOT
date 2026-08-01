/**
 * Feature 38 — Deploy Pipeline UI
 * Shows current git commit hash, last deploy time, uptime, and "Deploy Update" button.
 * Admin triggers Render deploy hook from inside Telegram mini app.
 */
import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { GitBranch, Clock, CheckCircle2, Loader2, RefreshCw, Zap } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface DeployInfo { commit: string; branch: string; deployedAt: string; uptime: string; nodeVersion: string; env: string; }

export default function DeployPage() {
  const [info, setInfo]       = useState<DeployInfo | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [log, setLog]         = useState<string[]>([]);
  const initData              = window.Telegram?.WebApp?.initData ?? "";

  useEffect(() => {
    fetch("/api/admin/deploy-info", { headers: { "x-telegram-init-data": initData } })
      .then(r => r.json()).then(setInfo).catch(() => {});
  }, []);

  async function triggerDeploy() {
    setDeploying(true);
    setLog(["Triggering Render deploy hook..."]);
    const r = await fetch("/api/admin/deploy", { method: "POST", headers: { "x-telegram-init-data": initData } });
    const d = await r.json() as { ok: boolean; message: string };
    setLog(prev => [...prev, d.message, d.ok ? "✅ Deploy triggered." : "❌ Failed."]);
    setDeploying(false);
  }

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-3">
          <h1 className="text-xl font-bold font-mono text-primary flex items-center gap-2">
            <GitBranch className="w-5 h-5" /> DEPLOY PIPELINE
          </h1>
          <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Admin · Render</p>
        </header>
        {info ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Commit", value: info.commit?.slice(0,10) ?? "N/A" },
                { label: "Branch", value: info.branch ?? "main" },
                { label: "Uptime", value: info.uptime },
                { label: "Node", value: info.nodeVersion },
                { label: "Env", value: info.env },
                { label: "Deployed", value: new Date(info.deployedAt).toDateString() },
              ].map(item => (
                <Card key={item.label} className="bg-card/20 border-border/30">
                  <CardContent className="p-2">
                    <p className="font-mono text-[9px] text-muted-foreground uppercase">{item.label}</p>
                    <p className="font-mono text-xs font-bold">{item.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <Button onClick={triggerDeploy} disabled={deploying} className="w-full font-mono text-xs">
              {deploying ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : <Zap className="w-3 h-3 mr-2" />}
              {deploying ? "Deploying..." : "Deploy Latest"}
            </Button>
            {log.map((l, i) => <p key={i} className="font-mono text-[10px] text-muted-foreground">{l}</p>)}
          </div>
        ) : (
          <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
        )}
      </div>
    </Layout>
  );
}
