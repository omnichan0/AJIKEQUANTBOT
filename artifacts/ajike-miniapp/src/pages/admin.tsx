/**
 * Admin Control Room — only visible to the admin (isAdmin: true from profile API).
 * Gives Omni-SAMA a full live dashboard over all users, boxes, activity, and settings.
 */
import { useState, useEffect, useCallback } from "react";
import { Layout } from "@/components/layout";
import {
  Users, Box, Activity, Shield, Search,
  Gift, AlertTriangle, ChevronRight, RefreshCw, Loader2, Zap, DollarSign,
  Code2, CheckCircle2, XCircle, Clock, FileCode2, ChevronDown, ChevronUp, Share2,
  Gauge, Wifi, WifiOff, Radio
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

interface AdminStats {
  totalUsers: number;
  activeSubs: number;
  activeBoxes: number;
  autonomousMode: string;
  temperature: number;
  planPriceUsdt: string;
  subscriptionDays: number;
  maxDailyDrawdownPct: number;
  baseMaxLeverage: number;
  customDirectives: string | null;
}

interface AdminUser {
  id: number;
  internalCode: string;
  telegramId: number;
  username: string | null;
  firstName: string | null;
  bybitLinked: boolean;
  subscription: { status: string; tier: string; expiresAt: string | null } | null;
  createdAt: string;
  lastSeenAt: string | null;
}

interface AdminBox {
  id: number;
  userId: number;
  userCode: string;
  username: string | null;
  firstName: string | null;
  symbol: string;
  purpose: string;
  capital: string;
  targetGoal: string;
  realizedPnl: string;
  status: string;
  leverageCap: number;
  deadline: string;
}

interface UserDetail {
  user: AdminUser;
  subscription: { status: string; planPriceUsdt: string; expiresAt: string | null };
  memories: { content: string; type: string; date: string }[];
  recentDecisions: { id: number; action: string; symbol: string; price: string | null; qty: string | null; outcome: string | null; createdAt: string }[];
}

function getInitData() {
  return window.Telegram?.WebApp?.initData ?? "";
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    headers: { "x-telegram-init-data": getInitData() },
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}

async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-telegram-init-data": getInitData() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? `API ${path} failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Subscription Pricing Panel
// ─────────────────────────────────────────────────────────────────────────────
interface PricingSettings {
  scoutPriceUsdt: number;
  scoutDays: number;
  scoutMaxBoxes: number;
  operatorPriceUsdt: number;
  operatorDays: number;
  operatorMaxBoxes: number;
  syndicatePriceUsdt: number;
  syndicateDays: number;
  syndicateMaxBoxes: number;
  maxDailyDrawdownPct: number;
  baseMaxLeverage: number;
  referralRewardDays: number;
  autonomousTradingEnabled: boolean;
}

function NumInput({
  label,
  value,
  onChange,
  min,
  step,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  step?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="font-mono text-xs text-muted-foreground flex-1">{label}</span>
      <Input
        type="number"
        min={min}
        step={step ?? 1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="font-mono text-xs bg-secondary/50 w-24 h-7 text-right"
      />
    </div>
  );
}

function SubscriptionPricingPanel() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<PricingSettings>({
    scoutPriceUsdt: 9,
    scoutDays: 30,
    scoutMaxBoxes: 1,
    operatorPriceUsdt: 15,
    operatorDays: 30,
    operatorMaxBoxes: 3,
    syndicatePriceUsdt: 39,
    syndicateDays: 30,
    syndicateMaxBoxes: 10,
    maxDailyDrawdownPct: 10,
    baseMaxLeverage: 5,
    referralRewardDays: 7,
    autonomousTradingEnabled: true,
  });

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiGet<PricingSettings>("/miniapp/admin/settings");
        setForm(data);
      } catch {
        toast({ title: "Error", description: "Couldn't load pricing settings", variant: "destructive" });
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const set = (key: keyof PricingSettings) => (v: number) =>
    setForm((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    setSaving(true);
    try {
      await apiPatch("/miniapp/admin/settings", form);
      toast({ title: "Saved", description: "Subscription pricing updated" });
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  const tierCards = [
    {
      id: "scout" as const,
      label: "Scout",
      priceKey: "scoutPriceUsdt" as const,
      daysKey: "scoutDays" as const,
      boxesKey: "scoutMaxBoxes" as const,
      color: "text-blue-400",
    },
    {
      id: "operator" as const,
      label: "Operator",
      priceKey: "operatorPriceUsdt" as const,
      daysKey: "operatorDays" as const,
      boxesKey: "operatorMaxBoxes" as const,
      color: "text-primary",
    },
    {
      id: "syndicate" as const,
      label: "Syndicate",
      priceKey: "syndicatePriceUsdt" as const,
      daysKey: "syndicateDays" as const,
      boxesKey: "syndicateMaxBoxes" as const,
      color: "text-yellow-500",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Subscription Pricing</h2>
      </div>

      {tierCards.map(({ label, priceKey, daysKey, boxesKey, color }) => (
        <Card key={label} className="bg-card/30 border-border/50">
          <CardHeader className="pb-2 pt-3 px-4">
            <CardTitle className={cn("font-mono text-sm font-bold", color)}>{label}</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-2">
            <NumInput label="Price (USDT)" value={form[priceKey]} onChange={set(priceKey)} min={0.01} step={0.01} />
            <NumInput label="Duration (days)" value={form[daysKey]} onChange={set(daysKey)} min={1} />
            <NumInput label="Max Boxes" value={form[boxesKey]} onChange={set(boxesKey)} min={1} />
          </CardContent>
        </Card>
      ))}

      <Card className="bg-card/30 border-border/50">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="font-mono text-sm font-bold text-muted-foreground">Risk Defaults</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-2">
          <NumInput label="Max Daily Drawdown (%)" value={form.maxDailyDrawdownPct} onChange={set("maxDailyDrawdownPct")} min={0.1} step={0.1} />
          <NumInput label="Base Max Leverage (x)" value={form.baseMaxLeverage} onChange={set("baseMaxLeverage")} min={1} />
        </CardContent>
      </Card>

      <Card className="bg-card/30 border-border/50">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="font-mono text-sm font-bold text-muted-foreground">Referrals & Autonomy</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-3">
          <NumInput label="Referral Reward (days)" value={form.referralRewardDays} onChange={set("referralRewardDays")} min={0} />
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs text-muted-foreground flex-1">Autonomous Trading</span>
            <div className="flex items-center gap-2">
              <span className={cn("font-mono text-[10px]", form.autonomousTradingEnabled ? "text-green-500" : "text-destructive")}>
                {form.autonomousTradingEnabled ? "RUNNING" : "STOPPED"}
              </span>
              <Switch
                checked={form.autonomousTradingEnabled}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, autonomousTradingEnabled: checked }))}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Button
        className="w-full font-mono text-xs"
        onClick={() => void save()}
        disabled={saving}
      >
        {saving ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <DollarSign className="w-3 h-3 mr-1" />}
        Save Pricing
      </Button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stats Panel
// ─────────────────────────────────────────────────────────────────────────────
function StatsPanel({ stats, onRefresh }: { stats: AdminStats; onRefresh: () => void }) {
  const modeColor = stats.autonomousMode === "FULL_AUTONOMY"
    ? "text-green-500 border-green-500"
    : stats.autonomousMode === "NOTIFY_ONLY"
      ? "text-yellow-500 border-yellow-500"
      : "text-red-500 border-red-500";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Live Status</h2>
        <Button size="sm" variant="ghost" onClick={onRefresh} className="h-7 px-2 font-mono text-xs">
          <RefreshCw className="w-3 h-3 mr-1" /> Refresh
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Users", value: stats.totalUsers, icon: Users, color: "text-primary" },
          { label: "Active Subs", value: stats.activeSubs, icon: Shield, color: "text-green-500" },
          { label: "Live Boxes", value: stats.activeBoxes, icon: Box, color: "text-blue-400" },
        ].map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="bg-card/30 border-border/50">
            <CardContent className="p-3 text-center">
              <Icon className={cn("w-4 h-4 mx-auto mb-1", color)} />
              <p className={cn("font-mono text-xl font-bold", color)}>{value}</p>
              <p className="font-mono text-[9px] text-muted-foreground uppercase tracking-wider">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="bg-card/30 border-border/50">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">Autonomous Mode</span>
            <Badge variant="outline" className={cn("font-mono text-[10px]", modeColor)}>
              {stats.autonomousMode}
            </Badge>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">AI Temperature</span>
            <span className="font-mono text-xs text-primary">{stats.temperature}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">Plan Price</span>
            <span className="font-mono text-xs text-foreground">${stats.planPriceUsdt} USDT</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">Sub Length</span>
            <span className="font-mono text-xs text-foreground">{stats.subscriptionDays} days</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">Max Drawdown</span>
            <span className="font-mono text-xs text-foreground">{stats.maxDailyDrawdownPct.toFixed(1)}%</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">Base Leverage Cap</span>
            <span className="font-mono text-xs text-foreground">{stats.baseMaxLeverage}x</span>
          </div>
        </CardContent>
      </Card>

      {stats.customDirectives && (
        <Card className="bg-secondary/20 border-dashed border-border/50">
          <CardContent className="p-3">
            <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Standing Directives</p>
            <p className="font-mono text-xs text-foreground/80 whitespace-pre-wrap">{stats.customDirectives}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Users Panel
// ─────────────────────────────────────────────────────────────────────────────
function UsersPanel({ users }: { users: AdminUser[] }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [grantingId, setGrantingId] = useState<number | null>(null);
  const { toast } = useToast();

  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    return (
      u.internalCode.toLowerCase().includes(q) ||
      (u.username?.toLowerCase() ?? "").includes(q) ||
      (u.firstName?.toLowerCase() ?? "").includes(q)
    );
  });

  const loadDetail = useCallback(async (user: AdminUser) => {
    setSelected(user);
    setDetailLoading(true);
    try {
      const data = await apiGet<UserDetail>(`/miniapp/admin/user/${user.internalCode}`);
      setDetail(data);
    } catch {
      toast({ title: "Error", description: "Couldn't load user detail", variant: "destructive" });
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  const grantSub = async (userId: number) => {
    setGrantingId(userId);
    try {
      await apiPost("/miniapp/admin/grant-sub", { userId, days: 14 });
      toast({ title: "Done", description: `14-day sub granted to ${users.find((u) => u.id === userId)?.internalCode}` });
    } catch {
      toast({ title: "Failed", description: "Couldn't grant subscription", variant: "destructive" });
    } finally {
      setGrantingId(null);
    }
  };

  if (selected) {
    return (
      <div className="space-y-4">
        <button
          onClick={() => { setSelected(null); setDetail(null); }}
          className="font-mono text-xs text-primary flex items-center gap-1"
        >
          ← Back to user list
        </button>

        {detailLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        ) : detail ? (
          <div className="space-y-4">
            <Card className="bg-card/30 border-primary/20">
              <CardContent className="p-4 space-y-2">
                <p className="font-mono text-base font-bold text-primary">{detail.user.firstName ?? "Unknown"}</p>
                <p className="font-mono text-xs text-muted-foreground">@{detail.user.username ?? "no-username"} · {detail.user.internalCode}</p>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div>
                    <p className="font-mono text-[10px] text-muted-foreground">Bybit</p>
                    <p className={cn("font-mono text-xs font-bold", detail.user.bybitLinked ? "text-green-500" : "text-red-400")}>
                      {detail.user.bybitLinked ? "Linked" : "Not linked"}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[10px] text-muted-foreground">Subscription</p>
                    <p className={cn("font-mono text-xs font-bold", detail.subscription.status === "active" ? "text-green-500" : "text-red-400")}>
                      {detail.subscription.status}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full font-mono text-xs mt-2"
                  onClick={() => void grantSub(detail.user.id)}
                  disabled={grantingId === detail.user.id}
                >
                  {grantingId === detail.user.id ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Gift className="w-3 h-3 mr-1" />}
                  Grant 14-Day Free Sub
                </Button>
              </CardContent>
            </Card>

            {detail.memories.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">What AJIKE Remembers</p>
                {detail.memories.slice(0, 8).map((m, i) => (
                  <div key={i} className="bg-secondary/30 rounded-lg px-3 py-2">
                    <p className="font-mono text-xs text-foreground/80">{m.content}</p>
                    <p className="font-mono text-[10px] text-muted-foreground mt-0.5">{m.type}</p>
                  </div>
                ))}
              </div>
            )}

            {detail.recentDecisions.length > 0 && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Recent Autonomous Decisions</p>
                {detail.recentDecisions.slice(0, 5).map((d) => (
                  <div key={d.id} className="bg-secondary/20 rounded-lg px-3 py-2 flex justify-between items-start">
                    <div>
                      <p className="font-mono text-xs font-bold">{d.action.replace("_", " ")} {d.symbol}</p>
                      {d.price && <p className="font-mono text-[10px] text-muted-foreground">@ ${parseFloat(d.price).toFixed(2)}</p>}
                    </div>
                    {d.outcome && (
                      <p className={cn("font-mono text-[10px] font-bold", d.outcome.includes("-") ? "text-red-400" : "text-green-500")}>
                        {d.outcome}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search users..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 font-mono text-sm bg-secondary/50"
        />
      </div>

      <div className="space-y-2">
        {filtered.slice(0, 30).map((u) => (
          <button
            key={u.id}
            onClick={() => void loadDetail(u)}
            className="w-full text-left"
          >
            <Card className="bg-card/30 border-border/50 hover:border-primary/30 transition-colors">
              <CardContent className="p-3 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center shrink-0">
                    <span className="font-mono text-xs text-muted-foreground">
                      {(u.firstName?.[0] ?? u.username?.[0] ?? "?").toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <p className="font-mono text-sm font-bold text-foreground">
                      {u.firstName ?? u.username ?? u.internalCode}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground">{u.internalCode}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={cn(
                      "font-mono text-[9px] uppercase",
                      u.subscription?.status === "active" ? "border-green-500/50 text-green-500" : "border-muted text-muted-foreground",
                    )}
                  >
                    {u.subscription?.status ?? "no sub"}
                  </Badge>
                  <ChevronRight className="w-3 h-3 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="text-center font-mono text-sm text-muted-foreground py-8">No users found</p>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Boxes Panel
// ─────────────────────────────────────────────────────────────────────────────
function BoxesPanel({ boxes }: { boxes: AdminBox[] }) {
  const [filter, setFilter] = useState<"all" | "active">("active");
  const shown = filter === "active" ? boxes.filter((b) => b.status === "active") : boxes;

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Button size="sm" variant={filter === "active" ? "default" : "outline"} onClick={() => setFilter("active")} className="font-mono text-xs">
          Active ({boxes.filter((b) => b.status === "active").length})
        </Button>
        <Button size="sm" variant={filter === "all" ? "default" : "outline"} onClick={() => setFilter("all")} className="font-mono text-xs">
          All ({boxes.length})
        </Button>
      </div>

      <div className="space-y-3">
        {shown.map((b) => {
          const capital = parseFloat(b.capital);
          const pnl = parseFloat(b.realizedPnl);
          const isPos = pnl >= 0;
          return (
            <Card key={b.id} className="bg-card/30 border-border/50">
              <CardContent className="p-4">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <p className="font-mono text-xs font-bold text-foreground">{b.purpose}</p>
                    <p className="font-mono text-[10px] text-muted-foreground mt-0.5">
                      {b.firstName ?? b.username ?? b.userCode} · {b.symbol}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={cn("font-mono text-sm font-bold", isPos ? "text-green-500" : "text-destructive")}>
                      {isPos ? "+" : ""}{pnl.toFixed(2)}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground">P&L USDT</p>
                  </div>
                </div>
                <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
                  <span>Capital: ${capital.toFixed(2)}</span>
                  <span>Target: ${parseFloat(b.targetGoal).toFixed(2)}</span>
                  <span>{b.leverageCap}x lev</span>
                  <Badge variant="outline" className={cn("text-[9px] font-mono", b.status === "active" ? "border-green-500/50 text-green-500" : "border-muted text-muted-foreground")}>
                    {b.status}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {shown.length === 0 && (
          <p className="text-center font-mono text-sm text-muted-foreground py-8">No boxes</p>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Referrals Panel
// ─────────────────────────────────────────────────────────────────────────────
interface ReferralEntry {
  userId: number;
  internalCode: string;
  username: string | null;
  firstName: string | null;
  referralCode: string | null;
  referralCount: number;
}

function ReferralsPanel() {
  const [data, setData] = useState<{ leaderboard: ReferralEntry[]; rewardDays: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [grantingId, setGrantingId] = useState<number | null>(null);
  const [grantDays, setGrantDays] = useState(14);
  const { toast } = useToast();

  useEffect(() => {
    void apiGet<{ leaderboard: ReferralEntry[]; rewardDays: number }>("/miniapp/admin/referrals")
      .then(setData)
      .catch(() => toast({ title: "Error loading referrals", variant: "destructive" }))
      .finally(() => setLoading(false));
  }, [toast]);

  const grant = async (userId: number, name: string) => {
    setGrantingId(userId);
    try {
      await apiPost("/miniapp/admin/grant-sub", { userId, days: grantDays });
      toast({ title: "Done", description: `${grantDays}-day sub granted to ${name}` });
    } catch {
      toast({ title: "Failed", variant: "destructive" });
    } finally { setGrantingId(null); }
  };

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>;

  const totalReferrals = data?.leaderboard.reduce((s, r) => s + r.referralCount, 0) ?? 0;

  return (
    <div className="space-y-4">
      {/* Stats header */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <Card className="bg-card/30 border-border/50"><CardContent className="p-3">
          <p className="font-mono text-xl font-bold text-primary">{data?.leaderboard.length ?? 0}</p>
          <p className="font-mono text-[9px] text-muted-foreground uppercase">Referrers</p>
        </CardContent></Card>
        <Card className="bg-card/30 border-border/50"><CardContent className="p-3">
          <p className="font-mono text-xl font-bold text-foreground">{totalReferrals}</p>
          <p className="font-mono text-[9px] text-muted-foreground uppercase">Total Refs</p>
        </CardContent></Card>
        <Card className="bg-card/30 border-border/50"><CardContent className="p-3">
          <p className="font-mono text-xl font-bold text-green-400">{data?.rewardDays ?? 0}d</p>
          <p className="font-mono text-[9px] text-muted-foreground uppercase">Per Ref</p>
        </CardContent></Card>
      </div>

      {/* Custom grant days */}
      <Card className="bg-secondary/20 border-dashed border-border/40">
        <CardContent className="p-3 flex items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground shrink-0">Grant days:</span>
          <input
            type="number" min={1} max={365} value={grantDays}
            onChange={(e) => setGrantDays(Math.max(1, Number(e.target.value)))}
            className="w-16 bg-secondary/60 border border-border/50 rounded px-2 py-1 font-mono text-xs text-foreground text-center"
          />
          <span className="font-mono text-[10px] text-muted-foreground">days per manual grant</span>
        </CardContent>
      </Card>

      {/* Leaderboard */}
      <div className="space-y-2">
        <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Referral Leaderboard</p>
        {data?.leaderboard.length === 0 && (
          <p className="text-center font-mono text-sm text-muted-foreground py-8">No referrals yet</p>
        )}
        {data?.leaderboard.map((entry, i) => (
          <Card key={entry.userId} className="bg-card/30 border-border/50">
            <CardContent className="p-3 flex items-center gap-3">
              <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                <span className="font-mono text-[10px] text-primary font-bold">#{i + 1}</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-mono text-xs font-bold text-foreground truncate">
                  {entry.firstName ?? entry.username ?? entry.internalCode}
                </p>
                <p className="font-mono text-[9px] text-muted-foreground">{entry.internalCode} · code: {entry.referralCode ?? "none"}</p>
              </div>
              <div className="text-right shrink-0 mr-2">
                <p className="font-mono text-sm font-bold text-primary">{entry.referralCount}</p>
                <p className="font-mono text-[9px] text-muted-foreground">referrals</p>
              </div>
              <button
                onClick={() => void grant(entry.userId, entry.firstName ?? entry.internalCode)}
                disabled={grantingId === entry.userId}
                className="shrink-0 flex items-center gap-1 bg-secondary/60 hover:bg-secondary/80 rounded px-2 py-1.5 font-mono text-[9px] text-foreground transition-colors"
              >
                {grantingId === entry.userId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Gift className="w-3 h-3" />}
                +{grantDays}d
              </button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// AI Code Proposals Panel
// ─────────────────────────────────────────────────────────────────────────────

interface ProposedFile { path: string; content: string; isNew: boolean; }
interface Proposal {
  id: number;
  title: string;
  description: string;
  status: string;
  requestedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
  appliedAt: string | null;
  proposedFiles?: ProposedFile[];
  adminNotes?: string | null;
}

function ProposalStatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: "border-yellow-500/60 text-yellow-400",
    approved: "border-green-500/60 text-green-400",
    rejected: "border-red-500/60 text-red-400",
  };
  return (
    <Badge variant="outline" className={cn("font-mono text-[9px] uppercase", map[status] ?? "border-muted text-muted-foreground")}>
      {status === "pending" && <Clock className="w-2.5 h-2.5 mr-0.5" />}
      {status === "approved" && <CheckCircle2 className="w-2.5 h-2.5 mr-0.5" />}
      {status === "rejected" && <XCircle className="w-2.5 h-2.5 mr-0.5" />}
      {status}
    </Badge>
  );
}

function ProposalsPanel() {
  const { toast } = useToast();
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const [selected, setSelected] = useState<Proposal | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<"approve" | "reject" | null>(null);
  const [expandedFile, setExpandedFile] = useState<number | null>(null);
  const [adminNotes, setAdminNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filter === "all" ? "" : `?status=${filter}`;
      const data = await apiGet<{ proposals: Proposal[] }>(`/miniapp/admin/proposals${qs}`);
      setProposals(data.proposals);
    } catch {
      toast({ title: "Error", description: "Couldn't load proposals", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [filter, toast]);

  useEffect(() => { void load(); }, [load]);

  const loadDetail = async (p: Proposal) => {
    setDetailLoading(true);
    setSelected(p);
    setAdminNotes(p.adminNotes ?? "");
    try {
      const data = await apiGet<{ proposal: Proposal }>(`/miniapp/admin/proposals/${p.id}`);
      setSelected(data.proposal);
      setAdminNotes(data.proposal.adminNotes ?? "");
    } catch {
      toast({ title: "Error", description: "Couldn't load proposal detail", variant: "destructive" });
    } finally {
      setDetailLoading(false);
    }
  };

  const act = async (action: "approve" | "reject") => {
    if (!selected) return;
    setActionLoading(action);
    try {
      // Save notes first
      if (adminNotes !== (selected.adminNotes ?? "")) {
        await apiPatch(`/miniapp/admin/proposals/${selected.id}`, { adminNotes });
      }
      if (action === "approve") {
        const result = await apiPost<{ ok: boolean; filesWritten: string[] }>(
          `/miniapp/admin/proposals/${selected.id}/approve`, {}
        );
        toast({ title: "✅ Applied", description: `${result.filesWritten.length} file(s) written to disk` });
      } else {
        await apiPost(`/miniapp/admin/proposals/${selected.id}/reject`, { adminNotes });
        toast({ title: "Rejected", description: "Proposal marked as rejected" });
      }
      setSelected(null);
      void load();
    } catch (err) {
      toast({ title: "Failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  if (selected) {
    return (
      <div className="space-y-4">
        <button onClick={() => setSelected(null)} className="font-mono text-xs text-primary flex items-center gap-1">
          ← Back to proposals
        </button>

        {detailLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : (
          <div className="space-y-4">
            <Card className="bg-card/30 border-primary/20">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-sm font-bold text-primary">{selected.title}</p>
                    <p className="font-mono text-[10px] text-muted-foreground mt-0.5">
                      by {selected.requestedBy ?? "system"} · {new Date(selected.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <ProposalStatusBadge status={selected.status} />
                </div>
                <p className="font-mono text-xs text-foreground/80 whitespace-pre-wrap">{selected.description}</p>
              </CardContent>
            </Card>

            {/* File viewer */}
            <div className="space-y-2">
              <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Proposed Files</p>
              {(selected.proposedFiles ?? []).map((file, i) => (
                <Card key={i} className="bg-secondary/20 border-border/40">
                  <button
                    className="w-full p-3 flex items-center justify-between gap-2"
                    onClick={() => setExpandedFile(expandedFile === i ? null : i)}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="w-3.5 h-3.5 text-primary shrink-0" />
                      <span className="font-mono text-xs text-foreground truncate">{file.path}</span>
                      {file.isNew && <Badge variant="outline" className="font-mono text-[9px] border-blue-500/50 text-blue-400 shrink-0">NEW</Badge>}
                    </div>
                    {expandedFile === i ? <ChevronUp className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />}
                  </button>
                  {expandedFile === i && (
                    <div className="px-3 pb-3">
                      <pre className="font-mono text-[10px] text-foreground/80 bg-black/30 rounded p-3 overflow-x-auto max-h-64 whitespace-pre-wrap break-all">
                        {file.content}
                      </pre>
                    </div>
                  )}
                </Card>
              ))}
            </div>

            {/* Admin notes */}
            {selected.status === "pending" && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Your Notes (optional)</p>
                <textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Add notes before approving or rejecting..."
                  className="w-full h-20 bg-secondary/50 border border-border/50 rounded-lg px-3 py-2 font-mono text-xs text-foreground resize-none focus:outline-none focus:border-primary/50"
                />
              </div>
            )}

            {/* Action buttons */}
            {selected.status === "pending" && (
              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="outline"
                  className="font-mono text-xs border-red-500/40 text-red-400 hover:bg-red-500/10"
                  onClick={() => void act("reject")}
                  disabled={!!actionLoading}
                >
                  {actionLoading === "reject" ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <XCircle className="w-3 h-3 mr-1" />}
                  Reject
                </Button>
                <Button
                  className="font-mono text-xs bg-green-600 hover:bg-green-500 text-white"
                  onClick={() => void act("approve")}
                  disabled={!!actionLoading}
                >
                  {actionLoading === "approve" ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <CheckCircle2 className="w-3 h-3 mr-1" />}
                  Apply to Disk
                </Button>
              </div>
            )}

            {selected.adminNotes && selected.status !== "pending" && (
              <Card className="bg-secondary/20 border-dashed border-border/40">
                <CardContent className="p-3">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest mb-1">Admin Notes</p>
                  <p className="font-mono text-xs text-foreground/80">{selected.adminNotes}</p>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1.5">
          {(["pending", "approved", "rejected", "all"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
              className="font-mono text-[10px] h-7 px-2"
            >
              {f}
            </Button>
          ))}
        </div>
        <Button size="sm" variant="ghost" onClick={() => void load()} className="h-7 px-2">
          <RefreshCw className="w-3 h-3" />
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
      ) : proposals.length === 0 ? (
        <div className="text-center py-12">
          <Code2 className="w-8 h-8 mx-auto mb-3 text-muted-foreground/40" />
          <p className="font-mono text-xs text-muted-foreground">No {filter === "all" ? "" : filter} proposals</p>
          <p className="font-mono text-[10px] text-muted-foreground/60 mt-1">AJIKE generates proposals via /grow &lt;idea&gt; in Telegram</p>
        </div>
      ) : (
        <div className="space-y-2">
          {proposals.map((p) => (
            <button key={p.id} onClick={() => void loadDetail(p)} className="w-full text-left">
              <Card className="bg-card/30 border-border/50 hover:border-primary/30 transition-colors">
                <CardContent className="p-3 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2 min-w-0">
                    <Code2 className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-foreground truncate">{p.title}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {new Date(p.createdAt).toLocaleDateString()} · by {p.requestedBy ?? "system"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <ProposalStatusBadge status={p.status} />
                    <ChevronRight className="w-3 h-3 text-muted-foreground" />
                  </div>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Latency Panel
// ─────────────────────────────────────────────────────────────────────────────
interface LatencyData {
  feeds: Array<{ name: string; connected: boolean; reconnects: number; lastMsgAgeMs: number | null; pricesTracked: number }>;
  bybitTicks: Array<{ symbol: string; price: number; ageMs: number }>;
  oracleCacheEntries: Array<{ key: string; price: number; ageMs: number }>;
  lagSignals: Array<{ platform: string; symbol: string; lagPct: number; direction: string; confidence: number }>;
  rtts: Array<{ name: string; rttMs: number; status: number; error?: string }>;
  probeAt: number;
}

function LatencyPanel() {
  const [data, setData] = useState<LatencyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const { toast } = useToast();

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/api/miniapp/admin/latency", {
        headers: { "x-telegram-init-data": getInitData() },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setData(await r.json() as LatencyData);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed";
      setErr(msg);
      toast({ title: "Latency probe failed", description: msg, variant: "destructive" });
    } finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const ageColor = (ms: number | null) => {
    if (ms === null) return "text-muted-foreground";
    if (ms < 2_000) return "text-green-400";
    if (ms < 10_000) return "text-yellow-400";
    return "text-red-400";
  };
  const rttColor = (ms: number) => {
    if (ms <= 10)  return "text-cyan-400";
    if (ms <= 50)  return "text-green-400";
    if (ms <= 150) return "text-yellow-400";
    return "text-red-400";
  };
  const rttLabel = (ms: number) => {
    if (ms <= 10)  return "co-lo";
    if (ms <= 50)  return "fast";
    if (ms <= 150) return "ok";
    return "slow";
  };
  const fmtAge = (ms: number | null) => ms === null ? "—" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Oracle Latency Monitor</h3>
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading} className="font-mono text-xs h-7">
          {loading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RefreshCw className="w-3 h-3 mr-1" />}
          Probe
        </Button>
      </div>

      {err && <p className="text-xs text-red-400 font-mono">{err}</p>}

      {/* Oracle WS Connections */}
      <Card className="bg-card/60 border-border/40">
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-xs font-mono flex items-center gap-1.5"><Radio className="w-3.5 h-3.5" /> Oracle WebSocket Feeds</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          {data ? (
            <div className="space-y-2">
              {data.feeds.map((f) => (
                <div key={f.name} className="flex items-center justify-between text-xs font-mono">
                  <div className="flex items-center gap-1.5">
                    {f.connected
                      ? <Wifi className="w-3 h-3 text-green-400" />
                      : <WifiOff className="w-3 h-3 text-red-400" />}
                    <span className={f.connected ? "text-foreground" : "text-muted-foreground"}>{f.name}</span>
                    {f.reconnects > 0 && <Badge variant="outline" className="text-[9px] h-3.5 px-1 text-yellow-400 border-yellow-400/40">{f.reconnects}x reconn</Badge>}
                  </div>
                  <div className="flex items-center gap-3 text-muted-foreground">
                    <span>{f.pricesTracked} prices</span>
                    <span className={ageColor(f.lastMsgAgeMs)}>
                      {f.lastMsgAgeMs === null ? "no msgs" : `last ${fmtAge(f.lastMsgAgeMs)} ago`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground font-mono">{loading ? "Probing…" : "No data"}</p>
          )}
        </CardContent>
      </Card>

      {/* Active Lag Signals */}
      <Card className="bg-card/60 border-border/40">
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-xs font-mono flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-yellow-400" /> Active Lag Signals
            {data && <Badge className="ml-1 bg-yellow-500/20 text-yellow-400 border-yellow-400/30 text-[9px]">{data.lagSignals.length}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          {data?.lagSignals.length ? (
            <div className="space-y-2">
              {data.lagSignals.map((s, i) => (
                <div key={i} className="flex items-center justify-between text-xs font-mono border border-border/30 rounded px-2 py-1.5">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="text-[9px] h-4 px-1">{s.platform}</Badge>
                    <span className="text-foreground">{s.symbol}</span>
                    <span className={s.lagPct > 0 ? "text-green-400" : "text-red-400"}>
                      {s.lagPct > 0 ? "+" : ""}{s.lagPct}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span className="text-[9px]">{s.direction.replace(/_/g, " ")}</span>
                    <span className="text-[9px]">conf {(s.confidence * 100).toFixed(0)}%</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground font-mono">{loading ? "Probing…" : data ? "No active signals" : "—"}</p>
          )}
        </CardContent>
      </Card>

      {/* Broker HTTP RTTs */}
      <Card className="bg-card/60 border-border/40">
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-xs font-mono flex items-center gap-1.5"><Gauge className="w-3.5 h-3.5" /> Broker HTTP RTT</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3">
          {data ? (
            <div className="space-y-1.5">
              {data.rtts.map((r) => (
                <div key={r.name} className="flex items-center justify-between text-xs font-mono">
                  <span className="text-muted-foreground">{r.name}</span>
                  <div className="flex items-center gap-2">
                    {r.error
                      ? <span className="text-red-400 text-[10px]">{r.error}</span>
                      : (
                        <span className="flex items-center gap-1.5">
                          <span className={`font-bold ${rttColor(r.rttMs)}`}>{r.rttMs}ms</span>
                          <span className={`text-[9px] px-1 rounded border ${rttColor(r.rttMs)} opacity-80`}>{rttLabel(r.rttMs)}</span>
                        </span>
                      )}
                    {r.status > 0 && !r.error && <span className="text-muted-foreground text-[9px]">HTTP {r.status}</span>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground font-mono">{loading ? "Probing…" : "No data"}</p>
          )}
        </CardContent>
      </Card>

      {/* Bybit WS tick freshness */}
      {data && data.bybitTicks.length > 0 && (
        <Card className="bg-card/60 border-border/40">
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-mono flex items-center gap-1.5"><Activity className="w-3.5 h-3.5" /> Bybit WS Tick Freshness</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3">
            <div className="grid grid-cols-2 gap-1.5">
              {data.bybitTicks.map((t) => (
                <div key={t.symbol} className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-muted-foreground">{t.symbol}</span>
                  <span className={ageColor(t.ageMs)}>{fmtAge(t.ageMs)}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* RTT Legend */}
      <div className="flex items-center gap-3 text-[9px] font-mono text-muted-foreground">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400 inline-block" />≤10ms co-lo</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-400 inline-block" />≤50ms fast</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-yellow-400 inline-block" />≤150ms ok</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400 inline-block" />&gt;150ms slow</span>
      </div>

      {/* Infrastructure Recommendations */}
      <Card className="bg-amber-950/20 border-amber-500/25">
        <CardHeader className="py-3 px-4">
          <CardTitle className="text-xs font-mono flex items-center gap-1.5 text-amber-400"><AlertTriangle className="w-3.5 h-3.5" /> Infrastructure Recommendations</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3 space-y-2 text-[10px] font-mono text-muted-foreground">
          <p><span className="text-amber-400 font-bold">To reach ≤10ms RTT (co-lo tier):</span> Deploy on AWS ap-southeast-1 (Singapore) — same AZ as Bybit&apos;s matching engine. Render Singapore gets ~5–15ms. Replit dev server gets ~150–200ms.</p>
          <p><span className="text-foreground font-semibold">Oracle feed reliability:</span> Run a dedicated VPS in Singapore for the Pyth/Hyperliquid/dYdX WebSocket bridges — no shared serverless cold starts on the signal path.</p>
          <p><span className="text-foreground font-semibold">Bybit execution:</span> Use Bybit&apos;s co-location API endpoint <code className="text-cyan-400">stream.bybit.com</code> → upgrade to <code className="text-cyan-400">stream.bytick.com</code> for Tokyo/SIN co-lo if available on your account tier.</p>
          <p><span className="text-foreground font-semibold">GMX/Helix:</span> Pyth keeper nodes run on AWS — co-locating in SIN closes the final gap between Pyth tick and on-chain price update.</p>
          <p><span className="text-foreground font-semibold">Database:</span> Use Neon (AWS SIN) or Supabase (AP) — not US East — to keep DB round-trips inside the same region as the engine.</p>
          <p><span className="text-foreground font-semibold">Perfect stack:</span> AWS EC2 c6i.large Singapore → Bybit WS + Oracle WS → 0.3–2ms total signal latency. Cost: ~$70/mo.</p>
        </CardContent>
      </Card>

      {data && <p className="text-[9px] text-muted-foreground font-mono text-right">Probed at {new Date(data.probeAt).toLocaleTimeString()}</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Admin Page
// ─────────────────────────────────────────────────────────────────────────────
export default function Admin() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [boxes, setBoxes] = useState<AdminBox[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statsData, usersData, boxesData] = await Promise.all([
        apiGet<AdminStats>("/miniapp/admin/stats"),
        apiGet<{ users: AdminUser[] }>("/miniapp/admin/users"),
        apiGet<{ boxes: AdminBox[] }>("/miniapp/admin/boxes"),
      ]);
      setStats(statsData);
      setUsers(usersData.users);
      setBoxes(boxesData.boxes);
    } catch {
      setError(true);
      toast({ title: "Load failed", description: "Couldn't fetch admin data", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center h-[60vh] gap-4">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
          <p className="font-mono text-xs text-muted-foreground uppercase tracking-widest">Loading control room...</p>
        </div>
      </Layout>
    );
  }

  if (error || !stats) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center h-[60vh] gap-4">
          <AlertTriangle className="w-8 h-8 text-destructive" />
          <p className="font-mono text-xs text-muted-foreground">Failed to load admin data</p>
          <Button size="sm" onClick={() => void load()} className="font-mono text-xs">Retry</Button>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-5">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Zap className="w-6 h-6" /> CONTROL ROOM
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Omni-SAMA · Admin Access
          </p>
        </header>

        <Tabs defaultValue="stats" className="w-full">
          <TabsList className="grid grid-cols-6 w-full font-mono h-9">
            <TabsTrigger value="stats" className="gap-0.5 text-[9px] px-1"><Activity className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Status</span></TabsTrigger>
            <TabsTrigger value="users" className="gap-0.5 text-[9px] px-1"><Users className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Users</span></TabsTrigger>
            <TabsTrigger value="boxes" className="gap-0.5 text-[9px] px-1"><Box className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Boxes</span></TabsTrigger>
            <TabsTrigger value="referrals" className="gap-0.5 text-[9px] px-1"><Share2 className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Refs</span></TabsTrigger>
            <TabsTrigger value="proposals" className="gap-0.5 text-[9px] px-1"><Code2 className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Code</span></TabsTrigger>
            <TabsTrigger value="latency" className="gap-0.5 text-[9px] px-1"><Gauge className="w-3 h-3 shrink-0" /><span className="hidden sm:inline">Latency</span></TabsTrigger>
          </TabsList>

          <TabsContent value="stats" className="mt-4">
            <StatsPanel stats={stats} onRefresh={() => void load()} />
          </TabsContent>
          <TabsContent value="users" className="mt-4">
            <UsersPanel users={users} />
          </TabsContent>
          <TabsContent value="boxes" className="mt-4">
            <BoxesPanel boxes={boxes} />
          </TabsContent>
          <TabsContent value="referrals" className="mt-4">
            <ReferralsPanel />
          </TabsContent>
          <TabsContent value="proposals" className="mt-4">
            <ProposalsPanel />
          </TabsContent>
          <TabsContent value="latency" className="mt-4">
            <LatencyPanel />
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
