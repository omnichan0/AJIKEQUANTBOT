import { useState, useEffect } from "react";
import { useGetMiniAppProfile } from "@workspace/api-client-react";
import { Layout } from "@/components/layout";
import {
  ShieldAlert, User, Shield, Fingerprint, Database,
  MessageCircle, CheckCircle2, Loader2, Unlink, QrCode, ExternalLink, Smartphone
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface WaLinkInfo {
  code: string;
  deepLink: string;
  qrLink: string;
  alreadyLinked: boolean;
  linkedPhone: string | null;
}

function WhatsAppCard({ telegramId }: { telegramId: number }) {
  const [info, setInfo]       = useState<WaLinkInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [unlinked, setUnlinked] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/whatsapp/link-info?telegramId=${telegramId}`, {
        headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
      });
      const d = await r.json();
      setInfo(d);
    } catch {}
    setLoading(false);
  }

  async function unlink() {
    setLoading(true);
    try {
      await fetch("/api/miniapp/link-whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
        body: JSON.stringify({ phone: null }),
      });
      setUnlinked(true);
      if (info) setInfo({ ...info, alreadyLinked: false, linkedPhone: null });
    } catch {}
    setLoading(false);
  }

  const isLinked = !unlinked && info?.alreadyLinked;

  return (
    <Card className="bg-card/30 border-border/50">
      <CardContent className="p-4 space-y-3">
        {/* Header row */}
        <div
          className="flex items-center justify-between cursor-pointer"
          onClick={() => { if (!expanded) { setExpanded(true); load(); } else setExpanded(false); }}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-secondary flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-green-400" />
            </div>
            <div>
              <p className="font-mono text-sm font-bold">WhatsApp</p>
              <p className="font-mono text-[10px] text-muted-foreground uppercase">Chat with AJIKE</p>
            </div>
          </div>
          {!info && !expanded && (
            <Badge variant="outline" className="border-muted text-muted-foreground font-mono text-[10px]">TAP</Badge>
          )}
          {loading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
          {info && isLinked && <Badge variant="outline" className="border-green-500 text-green-500 font-mono text-[10px]">LINKED</Badge>}
          {info && !isLinked && <Badge variant="outline" className="border-yellow-500 text-yellow-500 font-mono text-[10px]">NOT LINKED</Badge>}
        </div>

        {/* Expanded content */}
        {expanded && info && (
          <>
            {isLinked ? (
              /* Already linked */
              <div className="space-y-2">
                <div className="flex items-center justify-between bg-secondary/40 rounded px-3 py-2">
                  <span className="font-mono text-xs text-green-400 flex items-center gap-2">
                    <CheckCircle2 className="w-3 h-3" /> {info.linkedPhone}
                  </span>
                  <Button variant="ghost" size="sm"
                    className="h-6 text-[10px] font-mono text-destructive hover:text-destructive px-2"
                    onClick={unlink} disabled={loading}
                  >
                    <Unlink className="w-3 h-3 mr-1" />UNLINK
                  </Button>
                </div>
                <p className="font-mono text-[10px] text-muted-foreground">
                  Your WhatsApp is linked. Open WhatsApp and message the AJIKE number to chat.
                </p>
              </div>
            ) : (
              /* Not yet linked — show code + deep link + QR */
              <div className="space-y-3">
                <p className="font-mono text-[10px] text-muted-foreground leading-relaxed">
                  Tap the button below — WhatsApp opens with your code pre-typed. Just hit Send.
                </p>

                {/* Activation code */}
                <div className="bg-secondary/60 rounded px-3 py-2 text-center">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase mb-1">Your activation code</p>
                  <p className="font-mono text-lg font-bold text-primary tracking-widest">{info.code}</p>
                </div>

                {/* Open WhatsApp button */}
                <a href={info.deepLink} target="_blank" rel="noopener noreferrer">
                  <Button className="w-full h-10 font-mono text-xs gap-2 bg-green-600 hover:bg-green-500 text-white">
                    <ExternalLink className="w-4 h-4" />
                    OPEN WHATSAPP & SEND CODE
                  </Button>
                </a>

                {/* QR code for desktop */}
                <div className="flex flex-col items-center gap-2 pt-1">
                  <p className="font-mono text-[10px] text-muted-foreground uppercase flex items-center gap-1">
                    <QrCode className="w-3 h-3" /> Scan on another device
                  </p>
                  <img
                    src={info.qrLink}
                    alt="WhatsApp QR"
                    className="w-32 h-32 rounded border border-border/50 bg-white p-1"
                  />
                </div>

                <p className="font-mono text-[10px] text-muted-foreground text-center">
                  After sending the code, come back here and tap to refresh.
                </p>
                <Button variant="outline" size="sm" className="w-full h-8 font-mono text-[10px]"
                  onClick={load} disabled={loading}
                >
                  {loading ? <Loader2 className="w-3 h-3 animate-spin mr-2" /> : null}
                  CHECK LINK STATUS
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}


// ─── iMessage Link Card ───────────────────────────────────────────────────────
interface ImLinkInfo {
  code: string;
  deepLink: string;
  qrLink: string;
  imNumber: string;
  alreadyLinked: boolean;
  linkedPhone: string | null;
}

function IMessageCard({ telegramId }: { telegramId: number }) {
  const [info, setInfo]         = useState<ImLinkInfo | null>(null);
  const [loading, setLoading]   = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [unlinked, setUnlinked] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const r = await fetch(`/api/imessage/link-info?telegramId=${telegramId}`, {
        headers: { "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
      });
      const d = await r.json();
      setInfo(d);
    } catch {}
    setLoading(false);
  }

  async function unlink() {
    setLoading(true);
    try {
      await fetch("/api/imessage/unlink", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
        body: JSON.stringify({ telegramId }),
      });
      setUnlinked(true);
      if (info) setInfo({ ...info, alreadyLinked: false, linkedPhone: null });
    } catch {}
    setLoading(false);
  }

  const isLinked = !unlinked && info?.alreadyLinked;

  return (
    <Card className="bg-card/30 border-border/50">
      <CardContent className="p-4 space-y-3">
        {/* Header row */}
        <div
          className="flex items-center justify-between cursor-pointer"
          onClick={() => { if (!expanded && !info) load(); setExpanded(e => !e); }}
        >
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-blue-400" />
            <span className="font-mono text-sm font-bold text-blue-400">iMessage</span>
            {isLinked && <Badge variant="outline" className="text-xs text-green-400 border-green-400/40">Linked</Badge>}
          </div>
          <span className="text-xs text-muted-foreground">{expanded ? "▲" : "▼"}</span>
        </div>

        {expanded && (
          <div className="space-y-3">
            {loading && <div className="flex justify-center"><Loader2 className="w-4 h-4 animate-spin" /></div>}

            {info && isLinked && (
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-green-400 text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>iMessage linked — {info.linkedPhone}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Open iMessage and text the AJIKE number to chat — all 195 commands work here.
                </p>
                <Button variant="outline" size="sm" className="text-red-400 border-red-400/30 text-xs" onClick={unlink} disabled={loading}>
                  <Unlink className="w-3 h-3 mr-1" /> Unlink iMessage
                </Button>
              </div>
            )}

            {info && !isLinked && (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Link your iPhone so you can chat with AJIKE on iMessage — same brain, same memory, same commands as Telegram.
                </p>

                {/* Deep link button (works on iPhone) */}
                <a href={info.deepLink} className="block">
                  <Button className="w-full bg-blue-500 hover:bg-blue-600 text-white text-sm">
                    <ExternalLink className="w-4 h-4 mr-2" />
                    Open iMessage with your code
                  </Button>
                </a>

                {/* QR code */}
                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <QrCode className="w-3 h-3" /> Scan from another device
                  </div>
                  <img src={info.qrLink} alt="iMessage QR" className="w-40 h-40 rounded-lg border border-border/30" />
                </div>

                {/* Manual instructions */}
                <div className="bg-muted/30 rounded-lg p-3 space-y-1 text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">Manual linking:</p>
                  <p>1. Open iMessage on your iPhone</p>
                  <p>2. New message → To: <span className="font-mono text-blue-400">{info.imNumber || "see Telegram /link_imessage"}</span></p>
                  <p>3. Type exactly: <span className="font-mono text-yellow-400">{info.code}</span></p>
                  <p>4. Hit Send — you'll get a confirmation</p>
                </div>

                <p className="text-xs text-muted-foreground text-center">
                  Or type <span className="font-mono">/link_imessage</span> in Telegram for the same code.
                </p>
              </div>
            )}

            {!info && !loading && (
              <Button variant="outline" size="sm" className="text-xs w-full" onClick={load}>
                Load iMessage Setup
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Profile() {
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

  // Derive numeric telegramId from the internalCode (AJK-000042 → look it up server-side)
  // We pass it via the /link-info endpoint which uses the mini app's initData to auth
  const telegramId = window.Telegram?.WebApp?.initDataUnsafe?.user?.id ?? 0;

  return (
    <Layout>
      <div className="space-y-6">
        <header className="border-b border-border/50 pb-4">
          <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
            <Fingerprint className="w-6 h-6" /> IDENTITY
          </h1>
          <p className="text-xs text-muted-foreground font-mono uppercase tracking-widest mt-1">
            Operator Credentials
          </p>
        </header>

        <div className="flex flex-col items-center py-6">
          <div className="w-24 h-24 rounded-full bg-secondary border-2 border-primary/30 flex items-center justify-center mb-4 relative overflow-hidden">
            <div className="absolute inset-0 bg-primary/5" />
            <User className="w-12 h-12 text-primary opacity-80" />
          </div>
          <h2 className="text-xl font-mono font-bold text-foreground tracking-widest uppercase">
            {profile.firstName || "UNKNOWN_OPERATOR"}
          </h2>
          <p className="text-sm font-mono text-primary mt-1">ID: {profile.internalCode}</p>
          {profile.isAdmin && (
            <Badge variant="outline" className="mt-3 border-primary text-primary font-mono bg-primary/10">
              <Shield className="w-3 h-3 mr-1" /> SYSTEM ADMIN
            </Badge>
          )}
        </div>

        <div className="space-y-4">
          <h3 className="font-mono text-xs text-muted-foreground uppercase tracking-widest border-b border-border/50 pb-2">
            Integrations
          </h3>

          <Card className="bg-card/30 border-border/50">
            <CardContent className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded bg-secondary flex items-center justify-center">
                  <Database className="w-5 h-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-mono text-sm font-bold">Bybit Exchange</p>
                  <p className="font-mono text-[10px] text-muted-foreground uppercase">Trade Execution API</p>
                </div>
              </div>
              <Badge variant="outline" className={cn(
                "font-mono text-[10px]",
                profile.hasLinkedBybit ? "border-green-500 text-green-500" : "border-destructive text-destructive"
              )}>
                {profile.hasLinkedBybit ? "CONNECTED" : "DISCONNECTED"}
              </Badge>
            </CardContent>
          </Card>

          <Card className="bg-card/30 border-border/50">
            <CardContent className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded bg-secondary flex items-center justify-center">
                  <User className="w-5 h-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-mono text-sm font-bold">Telegram Core</p>
                  <p className="font-mono text-[10px] text-muted-foreground uppercase">Identity Provider</p>
                </div>
              </div>
              <Badge variant="outline" className="border-primary text-primary font-mono text-[10px]">
                VERIFIED
              </Badge>
            </CardContent>
          </Card>

          {telegramId > 0 && <WhatsAppCard telegramId={telegramId} />}
          {telegramId > 0 && <IMessageCard telegramId={telegramId} />}
        </div>
      </div>
    </Layout>
  );
}
