import { useGetMiniAppProfile } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ShieldAlert, Crosshair, Target, TrendingUp, TrendingDown, Calendar, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { format, differenceInDays } from "date-fns";

export default function Boxes() {
  const { data: profile, isLoading } = useGetMiniAppProfile();

  if (isLoading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-[60vh]">
          <ShieldAlert className="w-8 h-8 text-primary animate-pulse" />
        </div>
      </Layout>
    );
  }
  if (!profile) return null;

  return (
    <Layout>
      <div className="space-y-6">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Target className="w-6 h-6" /> TARGET BOXES
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Risk Containers · Capital Allocation
          </p>
        </header>

        {profile.boxes.length === 0 ? (
          <div className="text-center py-12 space-y-3">
            <Crosshair className="w-12 h-12 text-muted-foreground mx-auto opacity-50" />
            <h3 className="font-mono text-sm uppercase tracking-widest text-muted-foreground">No Target Boxes</h3>
            <p className="text-xs text-muted-foreground">Start one via Telegram: /new_target</p>
          </div>
        ) : (
          <div className="space-y-4">
            {profile.boxes.map(box => {
              const capital    = parseFloat(box.capital);
              const pnl        = parseFloat(box.realizedPnl);
              const target     = parseFloat(box.targetGoal);
              const needed     = Math.max(0, target - capital);
              const progress   = needed > 0 ? Math.min(100, Math.round((pnl / needed) * 100)) : 100;
              const isPositive = pnl >= 0;
              const deadline   = new Date(box.deadline);
              const daysLeft   = differenceInDays(deadline, new Date());
              const urgency    = daysLeft <= 3 ? "text-destructive" : daysLeft <= 7 ? "text-amber-500" : "text-muted-foreground";

              return (
                <Card key={box.id} className="bg-card/30 border-border/50">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <CardTitle className="font-mono text-sm text-foreground">{box.purpose}</CardTitle>
                        <p className="font-mono text-[10px] text-muted-foreground mt-0.5">Box #{box.id}</p>
                      </div>
                      <div className="flex gap-2">
                        <Badge variant="outline" className={cn("font-mono text-[9px]",
                          box.status === "active"    ? "border-primary text-primary" :
                          box.status === "completed" ? "border-green-500 text-green-500" :
                          "border-destructive text-destructive"
                        )}>
                          {box.status.toUpperCase()}
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {/* Capital + Goal */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <p className="font-mono text-[10px] text-muted-foreground uppercase">Capital</p>
                        <p className="font-mono text-sm font-bold">${capital.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="font-mono text-[10px] text-muted-foreground uppercase">P&L</p>
                        <p className={cn("font-mono text-sm font-bold", isPositive ? "text-green-400" : "text-red-400")}>
                          {isPositive ? "+" : ""}${Math.abs(pnl).toFixed(2)}
                        </p>
                      </div>
                      <div>
                        <p className="font-mono text-[10px] text-muted-foreground uppercase">Goal</p>
                        <p className="font-mono text-sm font-bold">${target.toLocaleString()}</p>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-mono text-[10px] text-muted-foreground">Progress to Goal</span>
                        <span className={cn("font-mono text-[10px] font-bold",
                          progress >= 100 ? "text-green-400" : isPositive ? "text-primary" : "text-destructive"
                        )}>
                          {progress}%
                        </span>
                      </div>
                      <div className="relative h-2 rounded-full bg-secondary/60 overflow-hidden">
                        <div
                          className={cn("h-full rounded-full transition-all duration-500",
                            progress >= 100 ? "bg-green-500" : isPositive ? "bg-primary" : "bg-destructive"
                          )}
                          style={{ width: `${Math.max(2, progress)}%` }}
                        />
                      </div>
                    </div>

                    {/* Deadline + leverage */}
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className={cn("flex items-center gap-1", urgency)}>
                        <Calendar className="w-3 h-3" />
                        {daysLeft > 0 ? `${daysLeft}d left` : "Deadline passed"}
                        &nbsp;({format(deadline, "MMM d")})
                      </span>
                      <span className="text-muted-foreground flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Max {box.leverageCap}x
                      </span>
                    </div>

                    {/* Trend mini indicator */}
                    <div className={cn("flex items-center gap-2 px-2 py-1.5 rounded text-[10px] font-mono",
                      isPositive ? "bg-green-500/10 text-green-400" : "bg-red-500/10 text-red-400"
                    )}>
                      {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                      {isPositive ? "On track" : "Behind target"} · Leverage cap {box.leverageCap}x
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}
