/**
 * Feature 24 — Affiliate Dashboard
 * Full earnings: clicks, conversions, active subs, lifetime value, monthly payout.
 */
import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Share2, Loader2, Copy, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface AffiliateStats {
  referralCode: string; referralLink: string;
  totalReferrals: number; activeReferrals: number;
  monthlyEarningsUsdt: number; lifetimeEarningsUsdt: number;
  pendingPayoutUsdt: number; nextPayoutDate: string;
  recentReferrals: Array<{ id: string; joinedAt: string; tier: string; status: string }>;
}

export default function AffiliatesPage() {
  const [data, setData]       = useState<AffiliateStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied]   = useState(false);

  useEffect(() => {
    fetch("/api/miniapp/affiliate-stats", { headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" } })
      .then(r => r.json()).then(setData).finally(() => setLoading(false));
  }, []);

  function copyLink() {
    if (!data?.referralLink) return;
    navigator.clipboard.writeText(data.referralLink);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-3">
          <h1 className="text-xl font-bold font-mono text-primary flex items-center gap-2">
            <Share2 className="w-5 h-5" /> AFFILIATES
          </h1>
          <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Earn 10% of Every Referral</p>
        </header>
        {loading ? <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div> : data && (
          <>
            <div className="bg-card/20 border border-border/40 rounded p-3 space-y-1">
              <p className="font-mono text-[9px] text-muted-foreground uppercase">Your referral link</p>
              <div className="flex items-center gap-2">
                <p className="font-mono text-[10px] text-primary truncate flex-1">{data.referralLink}</p>
                <button onClick={copyLink} className="shrink-0">
                  {copied ? <CheckCircle2 className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4 text-muted-foreground" />}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Monthly earnings", value: `$${data.monthlyEarningsUsdt.toFixed(2)}`, accent: true },
                { label: "Lifetime earned", value: `$${data.lifetimeEarningsUsdt.toFixed(2)}` },
                { label: "Pending payout", value: `$${data.pendingPayoutUsdt.toFixed(2)}`, accent: true },
                { label: "Active referrals", value: `${data.activeReferrals}/${data.totalReferrals}` },
              ].map(item => (
                <Card key={item.label} className="bg-card/20 border-border/30">
                  <CardContent className="p-3">
                    <p className="font-mono text-[9px] text-muted-foreground uppercase">{item.label}</p>
                    <p className={cn("font-mono text-sm font-bold", item.accent ? "text-primary" : "")}>{item.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
            <p className="font-mono text-[10px] text-muted-foreground">Next payout: {data.nextPayoutDate}</p>
            <div className="space-y-1">
              <p className="font-mono text-[9px] text-muted-foreground uppercase">Recent referrals</p>
              {data.recentReferrals.slice(0, 5).map((r, i) => (
                <div key={i} className="flex justify-between font-mono text-[10px] px-2 py-1 rounded bg-card/10 border border-border/20">
                  <span className="text-muted-foreground">{new Date(r.joinedAt).toLocaleDateString()}</span>
                  <span>{r.tier}</span>
                  <span className={r.status === "active" ? "text-green-400" : "text-muted-foreground"}>{r.status}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
