import { useState, useEffect } from "react";
import { useGetMiniAppProfile, useSetMiniAppDemoMode, getGetMiniAppProfileQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { ShieldAlert, Crosshair, AlertTriangle, CheckCircle2, Box, Activity, FlaskConical, Radio, Timer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Link } from "wouter";
import { cn } from "@/lib/utils";

function ReboundCountdown({ exhaustedAt, reboundHours }: { exhaustedAt: string; reboundHours: number }) {
  const readyAt = new Date(exhaustedAt).getTime() + reboundHours * 60 * 60 * 1000;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const msLeft = Math.max(0, readyAt - now);
  const hoursLeft = Math.floor(msLeft / (60 * 60 * 1000));
  const minutesLeft = Math.floor((msLeft % (60 * 60 * 1000)) / (60 * 1000));
  return (
    <span className="flex items-center gap-1 text-amber-500">
      <Timer className="w-3 h-3" /> Refills in {hoursLeft}h {minutesLeft}m
    </span>
  );
}

export default function Home() {
  const { data: profile, isLoading, error } = useGetMiniAppProfile();
  const queryClient = useQueryClient();
  const [pendingMode, setPendingMode] = useState<boolean | null>(null);
  const setDemoMode = useSetMiniAppDemoMode({
    mutation: {
      onMutate: (vars) => setPendingMode(vars.data.demoMode),
      onSettled: () => {
        setPendingMode(null);
        queryClient.invalidateQueries({ queryKey: getGetMiniAppProfileQueryKey() });
      },
    },
  });

  if (isLoading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-[60vh]">
          <div className="flex flex-col items-center space-y-4">
            <ShieldAlert className="w-8 h-8 text-primary animate-pulse" />
            <span className="text-sm font-mono text-muted-foreground uppercase tracking-widest animate-pulse">Initializing Console...</span>
          </div>
        </div>
      </Layout>
    );
  }

  if (error || !profile) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center h-[60vh] space-y-4 text-center">
          <AlertTriangle className="w-12 h-12 text-destructive" />
          <h2 className="text-xl font-bold text-destructive font-mono uppercase tracking-widest">Connection Failed</h2>
          <p className="text-muted-foreground text-sm max-w-[250px]">Unable to establish secure link with AJIKE core.</p>
        </div>
      </Layout>
    );
  }

  const activeBoxes = profile.boxes.filter(b => b.status === 'active');
  const subscriptionActive = profile.subscription.status === 'active';

  return (
    <Layout>
      <div className="space-y-6">
        <header className="flex items-center justify-between border-b border-border/50 pb-4">
          <div>
            <h1 className="text-2xl font-bold font-mono text-primary tracking-tight">AJIKE // CORE</h1>
            <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
              Operator: {profile.internalCode}
            </p>
          </div>
          <Badge variant={subscriptionActive ? "default" : "destructive"} className="font-mono uppercase px-2 py-0.5 border-primary/20">
            {subscriptionActive ? "Sys Active" : "Sys Locked"}
          </Badge>
        </header>

        <section className="space-y-3">
          <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <Crosshair className="w-3 h-3 text-primary" /> Active Target Boxes
          </h2>
          
          {activeBoxes.length === 0 ? (
            <Card className="border-dashed border-muted bg-transparent">
              <CardContent className="flex flex-col items-center justify-center py-8 text-center">
                <Box className="w-8 h-8 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground font-mono">No active risk containers.</p>
                <Link href="/boxes" className="mt-4 text-xs text-primary hover:underline font-mono uppercase">
                  Deploy New Box
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {activeBoxes.map(box => {
                const capitalNum = parseFloat(box.capital);
                const pnlNum = parseFloat(box.realizedPnl);
                const pnlPercent = (pnlNum / capitalNum) * 100;
                const isPositive = pnlNum >= 0;

                return (
                  <Card key={box.id} className="bg-card/50 backdrop-blur-sm border-primary/20 overflow-hidden relative group">
                    <div className="absolute top-0 left-0 w-1 h-full bg-primary" />
                    <CardContent className="p-4 pl-5">
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <h3 className="font-mono text-sm font-bold text-foreground truncate max-w-[180px]">{box.purpose}</h3>
                          <p className="text-xs text-muted-foreground font-mono mt-1">ID: BOX-{box.id.toString().padStart(4, '0')}</p>
                        </div>
                        <div className="text-right">
                          <span className={cn("text-sm font-mono font-bold", isPositive ? "text-green-500" : "text-destructive")}>
                            {isPositive ? '+' : ''}{pnlNum.toFixed(2)} USDT
                          </span>
                          <p className="text-[10px] text-muted-foreground font-mono mt-1">PNL</p>
                        </div>
                      </div>
                      
                      <div className="space-y-2">
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-muted-foreground">Capital: {capitalNum.toFixed(2)}</span>
                          <span className="text-muted-foreground">Target: {box.targetGoal}</span>
                        </div>
                        <Progress value={Math.max(0, Math.min(100, 50 + (pnlPercent / 2)))} className="h-1.5" />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <Card className={cn(
            "border overflow-hidden relative",
            profile.demo.demoMode ? "border-amber-500/40 bg-amber-500/5" : "border-green-500/40 bg-green-500/5",
          )}>
            <div className={cn("absolute top-0 left-0 w-1 h-full", profile.demo.demoMode ? "bg-amber-500" : "bg-green-500")} />
            <CardContent className="p-4 pl-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {profile.demo.demoMode ? (
                  <FlaskConical className="w-5 h-5 text-amber-500" />
                ) : (
                  <Radio className="w-5 h-5 text-green-500 animate-pulse" />
                )}
                <div>
                  <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">
                    {profile.demo.demoMode ? "Demo Mode — Virtual Funds" : "Live Mode — Real Exchange"}
                  </p>
                  <p className="text-sm font-mono font-bold mt-0.5 text-foreground">
                    ${Number(profile.demo.demoBalance).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                  {profile.demo.demoMode && profile.demo.demoExhaustedAt && (
                    <p className="text-[10px] font-mono mt-1">
                      <ReboundCountdown exhaustedAt={profile.demo.demoExhaustedAt} reboundHours={profile.demo.reboundHours} />
                    </p>
                  )}
                </div>
              </div>
              <Switch
                checked={!profile.demo.demoMode}
                disabled={setDemoMode.isPending}
                onCheckedChange={(checked) => setDemoMode.mutate({ data: { demoMode: !checked } })}
                aria-label="Toggle live trading"
              />
            </CardContent>
          </Card>
          <p className="text-[10px] text-muted-foreground font-mono text-center mt-2">
            {(pendingMode ?? profile.demo.demoMode)
              ? "Trading against virtual play money — zero real risk."
              : "Trading against your real linked exchange account."}
          </p>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <Card className="bg-secondary/30 border-border">
            <CardContent className="p-4 flex flex-col items-center justify-center text-center space-y-2">
              <ShieldAlert className="w-5 h-5 text-primary" />
              <div>
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">Bybit Link</p>
                <p className="text-sm font-mono font-bold mt-0.5 text-foreground">
                  {profile.hasLinkedBybit ? (
                    <span className="text-green-500 flex items-center gap-1 justify-center"><CheckCircle2 className="w-3 h-3" /> SECURED</span>
                  ) : (
                    <span className="text-destructive flex items-center gap-1 justify-center"><AlertTriangle className="w-3 h-3" /> PENDING</span>
                  )}
                </p>
              </div>
            </CardContent>
          </Card>
          
          <Card className="bg-secondary/30 border-border">
            <CardContent className="p-4 flex flex-col items-center justify-center text-center space-y-2">
              <Activity className="w-5 h-5 text-primary" />
              <div>
                <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">Sys Status</p>
                <p className="text-sm font-mono font-bold mt-0.5 text-green-500 flex items-center gap-1 justify-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> NOMINAL
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Recent Projects */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground">Recent Projects</h3>
            <Link href="/projects">
              <span className="text-xs text-primary hover:underline cursor-pointer">View all →</span>
            </Link>
          </div>
          <RecentProjects />
        </section>
      </div>
    </Layout>
  );
}

function RecentProjects() {
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const initData = window.Telegram?.WebApp?.initData ?? "";
        const res = await fetch(`${import.meta.env.BASE_URL}api/miniapp/projects?limit=3`, {
          headers: { "x-telegram-init-data": initData },
        });
        if (res.ok) {
          const data = await res.json();
          setProjects(data.projects || []);
        }
      } catch {
        // ignore
      }
      setLoading(false);
    })();
  }, []);

  if (loading) return <p className="text-xs text-muted-foreground">Loading...</p>;
  if (projects.length === 0) {
    return (
      <Link href="/projects">
        <div className="bg-secondary/30 border border-border rounded-lg p-4 text-center cursor-pointer hover:border-primary/50 transition-colors">
          <p className="text-xs text-muted-foreground">No projects yet. Tap to create one →</p>
        </div>
      </Link>
    );
  }

  const catIcons: Record<string, string> = {
    movie: "🎬", novel: "📖", essay: "📝", textbook: "📚",
    business: "📊", syllabus: "🎓", research: "🔬", coding: "💻",
  };

  return (
    <div className="space-y-2">
      {projects.map((p) => (
        <Link key={p.id} href={`/projects`}>
          <div className="bg-secondary/30 border border-border rounded-lg p-3 flex items-center gap-3 cursor-pointer hover:border-primary/50 transition-colors">
            <span className="text-lg">{catIcons[p.category] || "📄"}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{p.name}</p>
              <p className="text-[10px] text-muted-foreground">
                {p.category} · {p.type === "zip" ? `${p.fileCount} files` : `${p.wordCount} words`} · {new Date(p.updatedAt).toLocaleDateString()}
              </p>
            </div>
            {p.starred && <span className="text-yellow-500 text-sm">★</span>}
          </div>
        </Link>
      ))}
    </div>
  );
}
