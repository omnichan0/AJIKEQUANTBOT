import { useGetMiniAppProfile, useCheckMiniAppSubscription } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import { ShieldAlert, Key, Zap, Clock, RefreshCw, Copy, CheckCircle2, ChevronRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { format, differenceInDays } from "date-fns";
import { cn } from "@/lib/utils";

export default function Subscription() {
  const { data: profile, isLoading, refetch } = useGetMiniAppProfile();
  const checkSub = useCheckMiniAppSubscription();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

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

  const sub = profile.subscription;
  const isActive = sub.status === 'active';
  const isExpired = sub.status === 'expired';
  const isPending = sub.status === 'pending';
  
  const daysRemaining = sub.expiresAt ? Math.max(0, differenceInDays(new Date(sub.expiresAt), new Date())) : 0;

  const handleCopy = () => {
    navigator.clipboard.writeText(sub.tronAddress);
    setCopied(true);
    toast({
      title: "ADDRESS COPIED",
      description: "TRON USDT address copied to clipboard.",
      duration: 2000,
    });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRefresh = () => {
    checkSub.mutate(undefined, {
      onSuccess: () => {
        refetch();
        toast({
          title: "SCAN COMPLETE",
          description: "TRON chain scanned for payments. Status updated.",
        });
      },
      onError: () => {
        toast({
          title: "SCAN FAILED",
          description: "Unable to verify payments at this time.",
          variant: "destructive",
        });
      }
    });
  };

  return (
    <Layout>
      <div className="space-y-6">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Key className="w-6 h-6" /> ACCESS KEY
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Core System Authorization
          </p>
        </header>

        <Card className={cn(
          "border relative overflow-hidden transition-all duration-500",
          isActive ? "bg-primary/5 border-primary/30" : "bg-card/50 border-border/50"
        )}>
          {isActive && <div className="absolute top-0 left-0 w-full h-1 bg-primary shadow-[0_0_10px_rgba(var(--primary),0.8)]" />}
          {isExpired && <div className="absolute top-0 left-0 w-full h-1 bg-destructive" />}
          
          <CardContent className="p-6 text-center space-y-6">
            <div className="flex justify-center">
              <div className={cn(
                "w-20 h-20 rounded-full flex items-center justify-center border-2 border-dashed",
                isActive ? "border-primary text-primary shadow-[0_0_20px_rgba(var(--primary),0.2)]" : "border-muted-foreground text-muted-foreground",
                isExpired ? "border-destructive text-destructive" : ""
              )}>
                {isActive ? <ShieldAlert className="w-10 h-10" /> : <LockIcon className="w-10 h-10" />}
              </div>
            </div>

            <div>
              <h2 className="text-lg font-mono font-bold tracking-widest uppercase">
                {isActive ? "SYSTEM AUTHORIZED" : isExpired ? "ACCESS REVOKED" : "AUTHORIZATION PENDING"}
              </h2>
              {isActive && sub.expiresAt && (
                <p className="text-sm font-mono text-muted-foreground mt-2">
                  Valid for <span className="text-primary font-bold">{daysRemaining}</span> more days
                  <br/>
                  <span className="text-xs opacity-70">Expires: {format(new Date(sub.expiresAt), 'MMM dd, yyyy')}</span>
                </p>
              )}
            </div>

            <Badge variant="outline" className={cn(
              "font-mono uppercase tracking-widest px-4 py-1",
              isActive ? "text-primary border-primary" : "text-destructive border-destructive"
            )}>
              STATUS: {sub.status}
            </Badge>
          </CardContent>
        </Card>

        {(!isActive || daysRemaining < 7) && (
          <Card className="bg-secondary/20 border-border border-dashed">
            <CardContent className="p-5 space-y-5">
              <div className="space-y-1">
                <h3 className="font-mono text-sm font-bold flex items-center gap-2 text-foreground">
                  <Zap className="w-4 h-4 text-primary" /> ACQUIRE CLEARANCE
                </h3>
                <p className="text-xs font-mono text-muted-foreground">
                  Send exactly <span className="text-primary font-bold">{sub.planPriceUsdt} USDT</span> (TRC20) to maintain AJIKE risk protection for {sub.subscriptionDays} days.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">Payment Address (TRC20)</label>
                <div className="flex gap-2">
                  <div className="flex-1 bg-background border border-input rounded-md px-3 py-2 font-mono text-xs overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground flex items-center">
                    {sub.tronAddress}
                  </div>
                  <Button size="icon" variant="outline" onClick={handleCopy} className="shrink-0 border-primary/20 hover:bg-primary/10 hover:text-primary">
                    {copied ? <CheckCircle2 className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
              </div>

              <Button 
                className="w-full font-mono uppercase tracking-widest" 
                onClick={handleRefresh}
                disabled={checkSub.isPending}
              >
                {checkSub.isPending ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4 mr-2" />
                )}
                Verify Payment
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </Layout>
  );
}

function LockIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  )
}
