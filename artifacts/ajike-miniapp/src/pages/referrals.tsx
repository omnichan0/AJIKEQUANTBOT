import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Gift, Users, Copy, Check, Loader2, Share2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ReferralStats {
  referralCode: string; referralLink: string;
  referralCount: number; rewardGranted: boolean;
  totalRewardDays: number; referredUsers: { username?: string; firstName?: string; createdAt: string }[];
}

export default function ReferralsPage() {
  const [data, setData]     = useState<ReferralStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/miniapp/referral-stats", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json()).then(setData).finally(() => setLoading(false));
  }, []);

  function copy() {
    if (!data) return;
    navigator.clipboard.writeText(data.referralLink).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });
  }
  function share() {
    if (!data) return;
    window.Telegram?.WebApp?.switchInlineQuery?.(data.referralLink);
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Gift className="w-6 h-6" /> REFERRALS
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Invite · Earn Rewards · Track Joins
          </p>
        </header>

        {loading && <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Card className="bg-card/30 border-border/50">
                <CardContent className="p-4 text-center">
                  <Users className="w-5 h-5 text-primary mx-auto mb-1" />
                  <p className="font-mono text-2xl font-bold">{data.referralCount}</p>
                  <p className="font-mono text-[10px] text-muted-foreground uppercase">Users Invited</p>
                </CardContent>
              </Card>
              <Card className="bg-card/30 border-border/50">
                <CardContent className="p-4 text-center">
                  <Gift className="w-5 h-5 text-green-400 mx-auto mb-1" />
                  <p className="font-mono text-2xl font-bold text-green-400">{data.totalRewardDays}</p>
                  <p className="font-mono text-[10px] text-muted-foreground uppercase">Reward Days Earned</p>
                </CardContent>
              </Card>
            </div>

            <Card className="bg-card/30 border-border/50">
              <CardContent className="p-4 space-y-3">
                <p className="font-mono text-[10px] text-muted-foreground uppercase">Your Referral Link</p>
                <div className="bg-secondary/40 rounded px-3 py-2 font-mono text-[10px] text-primary break-all">
                  {data.referralLink}
                </div>
                <div className="flex gap-2">
                  <Button onClick={copy} variant="outline" className="flex-1 h-9 font-mono text-[10px] gap-2">
                    {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
                    {copied ? "COPIED" : "COPY LINK"}
                  </Button>
                  <Button onClick={share} className="flex-1 h-9 font-mono text-[10px] gap-2">
                    <Share2 className="w-3 h-3" /> SHARE
                  </Button>
                </div>
              </CardContent>
            </Card>

            {data.referredUsers.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] text-muted-foreground uppercase">Who Joined</p>
                {data.referredUsers.map((u, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 rounded border border-border/30 bg-card/20">
                    <span className="font-mono text-xs">{u.firstName ?? u.username ?? `User #${i+1}`}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{new Date(u.createdAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
