/**
 * Platforms — AJIKE's live correlation terminal.
 *
 * ChainBrief: a real-time canvas oscilloscope that streams oracle-vs-Bybit
 * spread directly from the WebSocket feed. Every Bybit tick redraws the
 * canvas — no React re-render overhead, no recharts library, pure 2D canvas
 * at full WS frame rate.
 *
 * Panels:
 *  1. ChainBrief oscilloscope  — scrolling neon waveform + threshold bands
 *  2. Depth Ladder             — live 25-level bid/ask heat bars (500 tracked)
 *  3. Oracle ticker row        — live spread % per platform with edge alerts
 *  4. Signal tape              — signals pour in from the top with flash entry
 *  5. All-signals cross-symbol — every active signal across every market
 *  6. Platform toggles         — arm AJIKE for live on-chain execution
 *  7. EVM wallets              — chain balances, copy address
 *  8. Intelligence feed        — OSINT stream pouring in live
 */
import { useState, useEffect, useCallback, useRef, useMemo, type RefObject } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Layout } from "@/components/layout";
import {
  Zap, Copy, Check, TrendingUp, TrendingDown,
  Wifi, WifiOff, ExternalLink, Activity, Circle, Radio, Globe, Signal,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { getTelegramInitData } from "@workspace/api-client-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SymbolPrices {
  bybit?: number;
  gmx?: number;
  hyperliquid?: number;
  dydx?: number;
  helix?: number;
}

interface LagSignal {
  platform: string;
  symbol: string;
  bybitPrice: number;
  platformOraclePrice: number;
  lagPct: number;
  direction: "bybit_ahead_up" | "bybit_ahead_down";
  confidence: number;
}

interface BookLevel {
  price: number;
  qty:   number;
  usd:   number;
}

interface ImbalanceSnap {
  symbol:       string;
  at:           number;
  bestBid:      number;
  bestAsk:      number;
  spreadBps:    number;
  imbalanceL1:  number;
  imbalanceL10: number;
  deltaFlow:    number;
  combined:     number;
  pressure:     "buy" | "sell" | "neutral";
  bidDepthUsd:  number;
  askDepthUsd:  number;
  topBids?:     BookLevel[];
  topAsks?:     BookLevel[];
}

interface WsTick {
  type:        "tick";
  ts:          number;
  prices:      Record<string, SymbolPrices>;
  signals:     LagSignal[];
  imbalances?: ImbalanceSnap[];
  symbols?:    string[];
}

interface IntelItem {
  source: "hn" | "gdelt" | "twitter" | "rss" | "reddit" | "telegram" | "truth" | "ddg" | "searx";
  title: string;
  snippet: string;
  url: string;
  ts: number;
}

interface ChainWallet {
  chain: string;
  address: string;
  usdcBalance: number;
  nativeBalance: number;
  nativeSymbol: string;
}

interface PlatformStatus {
  chainWallets: ChainWallet[];
  activeLagSignals: LagSignal[];
  gmxEnabled: boolean;
  hlEnabled: boolean;
  kalshiEnabled: boolean;
}

interface SpreadPoint {
  ts:       number;
  label:    string;
  gmx?:     number | null;
  hl?:      number | null;
  dydx?:    number | null;
  helix?:   number | null;
  hasSignal: boolean;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const RING_SIZE      = 200;
const THRESHOLD_LOW  = 0.2;
const THRESHOLD_HIGH = 0.5;
const INTEL_MAX      = 80;

// ── 7-Platform universe ───────────────────────────────────────────────────────
const REACTOR_PLATFORMS = [
  { key: "bybit",       label: "BYBIT",   color: "#fbbf24", isPrediction: false },
  { key: "gmx",         label: "GMX",     color: "#3b82f6", isPrediction: false },
  { key: "hyperliquid", label: "HL",      color: "#22c55e", isPrediction: false },
  { key: "dydx",        label: "dYdX",    color: "#a855f7", isPrediction: false },
  { key: "helix",       label: "HELIX",   color: "#06b6d4", isPrediction: false },
  { key: "kalshi",      label: "KALSHI",  color: "#f97316", isPrediction: true  },
  { key: "polymarket",  label: "POLY",    color: "#ec4899", isPrediction: true  },
] as const;

type ReactorPlatformKey = (typeof REACTOR_PLATFORMS)[number]["key"];

// Maps reactor platform key → SymbolPrices field
const REACTOR_PRICE_KEY: Partial<Record<ReactorPlatformKey, keyof SymbolPrices>> = {
  bybit:        "bybit",
  gmx:          "gmx",
  hyperliquid:  "hyperliquid",
  dydx:         "dydx",
  helix:        "helix",
} as const;

// ── Particle type ─────────────────────────────────────────────────────────────
interface Particle {
  id:       number;
  laneIdx:  number;
  x:        number;
  y:        number;
  vx:       number;
  vy:       number;
  r:        number;
  color:    string;
  alpha:    number;
  decay:    number;
  isUp:     boolean;
  isBurst:  boolean;
}

let _pId = 0;

const PRIORITY_SYMS = [
  "BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","AVAXUSDT",
  "ARBUSDT","OPUSDT","LINKUSDT","AAVEUSDT","UNIUSDT",
];

const PLATFORM_LINES: {
  key: keyof Omit<SpreadPoint, "ts" | "label" | "hasSignal">;
  label: string;
  color: string;
  glow: string;
}[] = [
  { key: "gmx",   label: "GMX",   color: "#3b82f6", glow: "rgba(59,130,246,0.55)"  },
  { key: "hl",    label: "HL",    color: "#22c55e", glow: "rgba(34,197,94,0.55)"   },
  { key: "dydx",  label: "dYdX",  color: "#a855f7", glow: "rgba(168,85,247,0.55)"  },
  { key: "helix", label: "HELIX", color: "#06b6d4", glow: "rgba(6,182,212,0.55)"   },
];

// Maps SpreadPoint key → SymbolPrices key (hl → hyperliquid)
const PLATFORM_PRICE_KEYS: Record<string, keyof Omit<SymbolPrices, "bybit">> = {
  gmx:   "gmx",
  hl:    "hyperliquid",
  dydx:  "dydx",
  helix: "helix",
};

const CHAIN_META: Record<string, { label: string; color: string; explorer: string }> = {
  arbitrum:  { label: "Arbitrum",  color: "text-blue-400",   explorer: "https://arbiscan.io/address/" },
  base:      { label: "Base",      color: "text-blue-500",   explorer: "https://basescan.org/address/" },
  optimism:  { label: "Optimism",  color: "text-red-400",    explorer: "https://optimistic.etherscan.io/address/" },
  avalanche: { label: "Avalanche", color: "text-red-500",    explorer: "https://snowtrace.io/address/" },
  polygon:   { label: "Polygon",   color: "text-purple-400", explorer: "https://polygonscan.com/address/" },
};

const PLATFORM_TOGGLES: { key: "gmx" | "hyperliquid" | "kalshi"; label: string; desc: string }[] = [
  { key: "gmx",         label: "GMX v2",      desc: "Oracle-lag perps · Arbitrum" },
  { key: "hyperliquid", label: "Hyperliquid",  desc: "On-chain order book L1" },
  { key: "kalshi",      label: "Kalshi",       desc: "CFTC prediction markets" },
];

const SOURCE_META: Record<IntelItem["source"], { label: string; color: string; bg: string }> = {
  hn:       { label: "HN",     color: "text-orange-400",  bg: "bg-orange-500/15 border-orange-500/25" },
  twitter:  { label: "X",      color: "text-sky-400",     bg: "bg-sky-500/15 border-sky-500/25" },
  telegram: { label: "TG",     color: "text-blue-400",    bg: "bg-blue-500/15 border-blue-500/25" },
  truth:    { label: "TRUTH",  color: "text-red-400",     bg: "bg-red-500/15 border-red-500/25" },
  reddit:   { label: "REDDIT", color: "text-orange-500",  bg: "bg-orange-600/15 border-orange-600/25" },
  gdelt:    { label: "GDELT",  color: "text-purple-400",  bg: "bg-purple-500/15 border-purple-500/25" },
  rss:      { label: "NEWS",   color: "text-green-400",   bg: "bg-green-500/15 border-green-500/25" },
  ddg:      { label: "DDG",    color: "text-slate-400",   bg: "bg-slate-500/15 border-slate-500/25" },
  searx:    { label: "SEARX",  color: "text-indigo-400",  bg: "bg-indigo-500/15 border-indigo-500/25" },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

function symLabel(sym: string): string {
  return sym.endsWith("USDT") ? sym.slice(0, -4) : sym;
}

async function authHeaders(): Promise<Record<string, string>> {
  const initData = await getTelegramInitData();
  return initData ? { "X-Telegram-Init-Data": initData } : {};
}
async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: await authHeaders() });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json() as Promise<T>;
}
async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json() as Promise<T>;
}

function pct(oracle: number | undefined, bybit: number | undefined): number | null {
  if (!oracle || !bybit || bybit === 0) return null;
  return ((oracle - bybit) / bybit) * 100;
}
function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("en-GB", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}
function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 5)    return "just now";
  if (s < 60)   return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
}

// ── WebSocket hook ─────────────────────────────────────────────────────────────

function useLiveStream() {
  const [tick, setTick]               = useState<WsTick | null>(null);
  const [connected, setConnected]     = useState(false);
  const [intel, setIntel]             = useState<IntelItem[]>([]);
  const [liveSymbols, setLiveSymbols] = useState<string[]>([]);
  const wsRef                         = useRef<WebSocket | null>(null);
  const retryRef                      = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryDelay                    = useRef(1_000);

  useEffect(() => {
    let destroyed = false;

    function clearRetry() {
      if (retryRef.current) { clearTimeout(retryRef.current); retryRef.current = null; }
    }

    async function connect() {
      clearRetry();
      const initData = await getTelegramInitData();
      if (destroyed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url   = `${proto}//${window.location.host}${BASE}/api/miniapp/ws${initData ? `?initData=${encodeURIComponent(initData)}` : ""}`;
      const ws    = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen  = () => { setConnected(true); retryDelay.current = 1_000; };
      ws.onerror = () => setConnected(false);
      ws.onclose = () => {
        setConnected(false);
        if (destroyed) return;
        retryRef.current = setTimeout(() => { if (!destroyed) void connect(); }, retryDelay.current);
        retryDelay.current = Math.min(retryDelay.current * 2, 10_000);
      };
      ws.onmessage = (e: MessageEvent) => {
        try {
          const data = JSON.parse(e.data as string) as WsTick | (IntelItem & { type: "intel" });
          if (data.type === "tick") {
            const t = data as WsTick;
            setTick(t);
            const syms = t.symbols ?? Object.keys(t.prices).filter((s) => t.prices[s]?.bybit);
            if (syms.length > 0) {
              setLiveSymbols((prev) => {
                return prev.length === syms.length && prev.every((s, i) => s === syms[i])
                  ? prev : syms;
              });
            }
          } else if (data.type === "intel") {
            const item = data as IntelItem & { type: "intel" };
            setIntel((prev) => {
              const key = item.title.slice(0, 60);
              if (prev.some((p) => p.title.slice(0, 60) === key)) return prev;
              const next = [item, ...prev];
              return next.length > INTEL_MAX ? next.slice(0, INTEL_MAX) : next;
            });
          }
        } catch { /* ignore parse errors */ }
      };
    }

    void connect();
    return () => {
      destroyed = true;
      clearRetry();
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  return { tick, connected, intel, liveSymbols };
}

// ── Spread ring-buffer hook ────────────────────────────────────────────────────

function useSpreadBuffer(tick: WsTick | null, symbol: string): SpreadPoint[] {
  const bufferRef = useRef<SpreadPoint[]>([]);
  const [points, setPoints] = useState<SpreadPoint[]>([]);

  useEffect(() => {
    if (!tick) return;
    const row = tick.prices[symbol] as SymbolPrices | undefined;
    if (!row?.bybit) return;

    const hasSignal = tick.signals.some((s) => s.symbol === symbol);
    const point: SpreadPoint = {
      ts:       tick.ts,
      label:    fmtTime(tick.ts),
      gmx:      pct(row.gmx,         row.bybit),
      hl:       pct(row.hyperliquid, row.bybit),
      dydx:     pct(row.dydx,        row.bybit),
      helix:    pct(row.helix,       row.bybit),
      hasSignal,
    };

    const buf = bufferRef.current;
    buf.push(point);
    if (buf.length > RING_SIZE) buf.splice(0, buf.length - RING_SIZE);
    setPoints([...buf]);
  }, [tick, symbol]);

  return points;
}

// ── Canvas oscilloscope draw (pure function — no React inside) ─────────────────
//
// Called on every tick. Draws the entire scene from scratch:
//   • Dark background (#030407)
//   • Threshold band fills (amber edge zone, red OOB zone)
//   • Faint grid (h+v)
//   • Reference lines (zero, ±0.2%, ±0.5%)
//   • Per-platform neon lines with glow pass
//   • Latest-value dots at the right edge (blinking alive indicators)
//   • Signal flash dots where hasSignal = true (yellow sunburst)
//   • Time labels along bottom

function drawOscilloscope(
  ctx:       CanvasRenderingContext2D,
  cssW:      number,
  cssH:      number,
  points:    SpreadPoint[],
  connected: boolean,
): void {
  // ── Background ──────────────────────────────────────────────────────────────
  ctx.fillStyle = "#030407";
  ctx.fillRect(0, 0, cssW, cssH);

  const yCenter = cssH / 2;
  const yRange  = THRESHOLD_HIGH + 0.18;           // total visible % range (half)
  const yScale  = (cssH / 2) / yRange;             // px per 1%
  const yOf     = (v: number) => yCenter - v * yScale;

  // ── Threshold band fills ────────────────────────────────────────────────────
  // OOB zones (above 0.5% and below -0.5%)
  ctx.fillStyle = "rgba(239,68,68,0.07)";
  ctx.fillRect(0, 0,                          cssW, yOf(THRESHOLD_HIGH));
  ctx.fillRect(0, yOf(-THRESHOLD_HIGH),       cssW, cssH - yOf(-THRESHOLD_HIGH));

  // Edge entry zones (between 0.2% and 0.5%)
  ctx.fillStyle = "rgba(234,179,8,0.05)";
  ctx.fillRect(0, yOf(THRESHOLD_HIGH),        cssW, yOf(THRESHOLD_LOW)  - yOf(THRESHOLD_HIGH));
  ctx.fillRect(0, yOf(-THRESHOLD_LOW),        cssW, yOf(-THRESHOLD_HIGH) - yOf(-THRESHOLD_LOW));

  // ── Grid ────────────────────────────────────────────────────────────────────
  ctx.save();
  ctx.strokeStyle = "rgba(99,102,241,0.07)";
  ctx.lineWidth   = 1;
  // Horizontal
  for (let v = -yRange; v <= yRange; v += 0.1) {
    const y = yOf(v);
    if (y < 0 || y > cssH) continue;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke();
  }
  // Vertical (4 dividers)
  for (let i = 1; i < 5; i++) {
    const x = (i / 5) * cssW;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cssH); ctx.stroke();
  }
  ctx.restore();

  // ── Reference lines ─────────────────────────────────────────────────────────
  const refLine = (v: number, color: string, dash: number[]) => {
    const y = yOf(v);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth   = 1;
    ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke();
    ctx.restore();
  };
  refLine(0,               "rgba(255,255,255,0.18)", [3, 3]);
  refLine( THRESHOLD_LOW,  "rgba(234,179,8,0.70)",   [5, 3]);
  refLine(-THRESHOLD_LOW,  "rgba(234,179,8,0.70)",   [5, 3]);
  refLine( THRESHOLD_HIGH, "rgba(239,68,68,0.60)",   [3, 5]);
  refLine(-THRESHOLD_HIGH, "rgba(239,68,68,0.60)",   [3, 5]);

  // Threshold labels
  ctx.font         = "7px monospace";
  ctx.fillStyle    = "rgba(234,179,8,0.65)";
  ctx.fillText(`+${THRESHOLD_LOW}%`,  4, yOf( THRESHOLD_LOW)  - 3);
  ctx.fillText(`-${THRESHOLD_LOW}%`,  4, yOf(-THRESHOLD_LOW)  + 10);
  ctx.fillStyle    = "rgba(239,68,68,0.55)";
  ctx.fillText(`+${THRESHOLD_HIGH}%`, 4, yOf( THRESHOLD_HIGH) - 3);
  ctx.fillText(`-${THRESHOLD_HIGH}%`, 4, yOf(-THRESHOLD_HIGH) + 10);

  // ── Scanning animation (no data yet) ────────────────────────────────────────
  if (connected && points.length < 2) {
    const scanX = ((Date.now() % 1800) / 1800) * cssW;
    const grad  = ctx.createLinearGradient(Math.max(0, scanX - 40), 0, scanX + 2, 0);
    grad.addColorStop(0, "rgba(6,182,212,0)");
    grad.addColorStop(1, "rgba(6,182,212,0.18)");
    ctx.fillStyle   = grad;
    ctx.fillRect(Math.max(0, scanX - 40), 0, 42, cssH);
    ctx.save();
    ctx.strokeStyle = "rgba(6,182,212,0.6)";
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(scanX, 0); ctx.lineTo(scanX, cssH); ctx.stroke();
    ctx.restore();
    return;
  }

  if (points.length < 2) return;

  const xOf = (i: number) => (i / Math.max(RING_SIZE - 1, 1)) * cssW;

  // ── Platform waveform lines ──────────────────────────────────────────────────
  for (const line of PLATFORM_LINES) {
    // Build contiguous segments (break on null gaps)
    const segments: { x: number; y: number }[][] = [];
    let current: { x: number; y: number }[] = [];

    for (let i = 0; i < points.length; i++) {
      const val = points[i][line.key] as number | null | undefined;
      if (val == null) {
        if (current.length > 1) segments.push(current);
        current = [];
        continue;
      }
      current.push({ x: xOf(i), y: yOf(val) });
    }
    if (current.length > 1) segments.push(current);
    if (segments.length === 0) continue;

    for (const seg of segments) {
      // Glow pass
      ctx.save();
      ctx.shadowBlur   = 12;
      ctx.shadowColor  = line.glow;
      ctx.strokeStyle  = line.glow;
      ctx.lineWidth    = 4;
      ctx.lineJoin     = "round";
      ctx.lineCap      = "round";
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      for (let k = 1; k < seg.length; k++) ctx.lineTo(seg[k].x, seg[k].y);
      ctx.stroke();
      ctx.restore();

      // Sharp core line
      ctx.save();
      ctx.strokeStyle = line.color;
      ctx.lineWidth   = 1.5;
      ctx.lineJoin    = "round";
      ctx.lineCap     = "round";
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      for (let k = 1; k < seg.length; k++) ctx.lineTo(seg[k].x, seg[k].y);
      ctx.stroke();
      ctx.restore();
    }

    // Latest-value dot at right edge
    const lastSeg = segments[segments.length - 1];
    const lastPt  = lastSeg?.[lastSeg.length - 1];
    if (lastPt) {
      ctx.save();
      ctx.fillStyle   = line.color;
      ctx.shadowBlur  = 10;
      ctx.shadowColor = line.color;
      ctx.beginPath();
      ctx.arc(lastPt.x, lastPt.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ── Signal flash dots (yellow sunburst on hasSignal ticks) ──────────────────
  for (let i = 0; i < points.length; i++) {
    if (!points[i].hasSignal) continue;
    const x = xOf(i);
    ctx.save();
    ctx.shadowBlur  = 16;
    ctx.shadowColor = "#fbbf24";
    ctx.fillStyle   = "#fbbf24";
    ctx.beginPath();
    ctx.arc(x, yCenter, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ── X-axis time labels ───────────────────────────────────────────────────────
  if (points.length >= 5) {
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.font      = "7px monospace";
    const step = Math.max(1, Math.floor(points.length / 4));
    for (let i = 0; i < points.length; i += step) {
      const x = xOf(i);
      const lbl = points[i]?.label ?? "";
      ctx.fillText(lbl, x + 2, cssH - 3);
    }
  }
}

// ── Oscilloscope canvas hook ───────────────────────────────────────────────────

function useOscilloscope(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  points:    SpreadPoint[],
  connected: boolean,
) {
  // Animate scanning when no data
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function draw() {
      if (!canvas) return;
      const dpr  = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.offsetWidth;
      const cssH = canvas.offsetHeight;
      if (!cssW || !cssH) return;
      if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
        canvas.width  = cssW * dpr;
        canvas.height = cssH * dpr;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawOscilloscope(ctx, cssW, cssH, points, connected);
    }

    if (connected && points.length < 2) {
      // Animate scanner until first data arrives
      function loop() {
        draw();
        rafRef.current = requestAnimationFrame(loop);
      }
      rafRef.current = requestAnimationFrame(loop);
    } else {
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
      draw();
    }
    // Unified cleanup
    return () => {
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, connected]);
}

// ── Sync Matrix — cross-asset × cross-platform live lag grid ─────────────────
//
// Rows = live symbols, Columns = platforms (GMX / HL / dYdX / HELIX).
// Each cell is colour-coded by lag magnitude and zone:
//   green/red gradient  → oracle below/above Bybit (faint)
//   yellow              → signal zone (0.20 – 0.50%)
//   red solid           → OOB lag (> 0.50%) — actionable
// Clicking a row selects that symbol in the oscilloscope.

function SyncMatrix({ tick, liveSymbols, symbol, onSymbolChange }: {
  tick:           WsTick | null;
  liveSymbols:    string[];
  symbol:         string;
  onSymbolChange: (s: string) => void;
}) {
  const syms = useMemo(() => {
    const pri  = PRIORITY_SYMS.filter(s => liveSymbols.includes(s));
    const rest = liveSymbols.filter(s => !PRIORITY_SYMS.includes(s)).sort();
    return [...pri, ...rest].slice(0, 14);
  }, [liveSymbols]);

  // Per-platform average absolute lag across all symbols → sync quality bar
  const syncQuality = useMemo<Record<string, number | null>>(() => {
    if (!tick) return {};
    return Object.fromEntries(PLATFORM_LINES.map(pl => {
      const pk = PLATFORM_PRICE_KEYS[pl.key];
      const lags = syms
        .map(sym => {
          const row = tick.prices[sym] as SymbolPrices | undefined;
          return pct(pk ? row?.[pk] : undefined, row?.bybit);
        })
        .filter((v): v is number => v != null);
      const avg = lags.length > 0
        ? lags.reduce((s, v) => s + Math.abs(v), 0) / lags.length
        : null;
      return [pl.key, avg];
    }));
  }, [tick, syms]);

  if (syms.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/25 py-5 text-center">
        <Activity className="w-4 h-4 text-muted-foreground/25 mx-auto mb-1" />
        <p className="text-[9px] font-mono text-muted-foreground/35 animate-pulse">
          Awaiting oracle price feeds…
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/20 bg-[#030407] overflow-hidden">

      {/* ── Platform sync gauges ── */}
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-border/15">
        <span className="text-[7.5px] font-mono text-muted-foreground/35 uppercase tracking-widest shrink-0 w-10">
          SYNC
        </span>
        {PLATFORM_LINES.map(pl => {
          const avg = syncQuality[pl.key] as number | null;
          const quality = avg == null ? null
            : avg < 0.10 ? "high"
            : avg < 0.30 ? "mid"
            : "low";
          const bar = avg == null ? 0 : Math.max(2, Math.round((1 - avg / THRESHOLD_HIGH) * 100));
          return (
            <div key={pl.key} className="flex items-center gap-1 flex-1 min-w-0">
              <span className="text-[7px] font-mono font-bold shrink-0"
                    style={{ color: pl.color }}>{pl.label}</span>
              <div className="flex-1 h-1 rounded-full bg-muted/15 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${bar}%`,
                    background: quality === "high" ? "#22c55e"
                      : quality === "mid"  ? "#eab308"
                      : "#ef4444",
                  }}
                />
              </div>
              {avg != null && (
                <span className="text-[7px] font-mono tabular-nums shrink-0"
                      style={{
                        color: quality === "high" ? "#4ade80"
                          : quality === "mid"  ? "#facc15"
                          : "#f87171",
                      }}>
                  {avg.toFixed(2)}%
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Column header ── */}
      <div
        className="grid border-b border-border/15"
        style={{ gridTemplateColumns: "52px repeat(4, 1fr)" }}
      >
        <div className="px-1.5 py-1 text-[7px] font-mono text-muted-foreground/25 uppercase">ASSET</div>
        {PLATFORM_LINES.map(pl => (
          <div key={pl.key}
               className="py-1 text-center text-[7.5px] font-mono font-bold uppercase"
               style={{ color: pl.color }}>
            {pl.label}
          </div>
        ))}
      </div>

      {/* ── Symbol rows ── */}
      {syms.map(sym => {
        const row       = tick?.prices[sym] as SymbolPrices | undefined;
        const bybit     = row?.bybit;
        const hasSignal = (tick?.signals ?? []).some(s => s.symbol === sym);
        const isSel     = sym === symbol;

        return (
          <button
            key={sym}
            onClick={() => onSymbolChange(sym)}
            className={cn(
              "w-full grid border-b border-border/8 last:border-0 text-left hover:bg-white/3 transition-colors",
              isSel      && "bg-primary/10 border-l-2 border-l-primary",
              hasSignal  && !isSel && "bg-yellow-500/4",
            )}
            style={{ gridTemplateColumns: "52px repeat(4, 1fr)" }}
          >
            {/* Symbol label */}
            <div className="px-1.5 py-1.5 flex items-center gap-1 min-w-0">
              {hasSignal && (
                <span className="w-1 h-1 rounded-full bg-yellow-400 animate-pulse shrink-0" />
              )}
              <span className={cn(
                "text-[8px] font-mono font-bold truncate",
                isSel ? "text-primary" : "text-foreground/70",
              )}>
                {symLabel(sym)}
              </span>
            </div>

            {/* Lag cells */}
            {PLATFORM_LINES.map(pl => {
              const pk    = PLATFORM_PRICE_KEYS[pl.key];
              const lag   = pct(pk ? row?.[pk] : undefined, bybit);
              const abs   = lag == null ? null : Math.abs(lag);
              const isSig = abs != null && abs >= THRESHOLD_LOW && abs <= THRESHOLD_HIGH;
              const isOOB = abs != null && abs > THRESHOLD_HIGH;
              const alpha = abs == null ? 0 : Math.min(abs / THRESHOLD_HIGH, 1);

              const bg = lag == null ? "transparent"
                : isOOB  ? `rgba(239,68,68,${0.20 + alpha * 0.10})`
                : isSig  ? `rgba(234,179,8,${0.14 + alpha * 0.06})`
                : lag > 0 ? `rgba(239,68,68,${alpha * 0.08})`
                :            `rgba(34,197,94,${alpha * 0.08})`;

              return (
                <div key={pl.key}
                     className="py-1.5 flex items-center justify-center"
                     style={{ background: bg }}>
                  {lag == null ? (
                    <span className="text-[6.5px] font-mono text-muted-foreground/20">—</span>
                  ) : (
                    <span className={cn(
                      "text-[7.5px] font-mono font-bold tabular-nums",
                      isOOB ? "text-red-400"
                      : isSig ? "text-yellow-300"
                      : lag > 0 ? "text-red-400/55"
                      :           "text-green-400/55",
                    )}>
                      {lag >= 0 ? "+" : ""}{lag.toFixed(2)}
                    </span>
                  )}
                </div>
              );
            })}
          </button>
        );
      })}
    </div>
  );
}

// ── DataFlowReactor — 7-platform live particle stream ────────────────────────
//
// Like rice pouring from a tank into a reservoir:
//   • 7 vertical lanes, one per trading platform
//   • Each Bybit WS tick spawns particles at the top of the relevant lane
//   • Particles fall with gravity, drift laterally, fade as they reach the reservoir
//   • The reservoir at the bottom shows the live price for each platform
//   • Signal events (oracle lag detected) spawn a golden burst in the lag platform's lane
//   • Bybit is the "source" (always densest lane — every price moves there first)
//   • Other platforms lag behind — you can SEE the lag visually as density difference
//
// No imports needed — pure canvas + requestAnimationFrame.

function DataFlowReactor({
  tick, connected, symbol, liveSymbols, onSymbolChange,
}: {
  tick:           WsTick | null;
  connected:      boolean;
  symbol:         string;
  liveSymbols:    string[];
  onSymbolChange: (s: string) => void;
}) {
  const canvasRef      = useRef<HTMLCanvasElement | null>(null);
  const particlesRef   = useRef<Particle[]>([]);
  const rafRef         = useRef<number | null>(null);
  // Per-platform per-symbol previous price (for delta detection)
  const prevPricesRef  = useRef<Map<string, number>>(new Map());
  // Latest live price for each platform for the reservoir display
  const livePricesRef  = useRef<Map<ReactorPlatformKey, number>>(new Map());
  const lastTickTsRef  = useRef<number>(0);

  // ── Spawn particles on each WS tick ──────────────────────────────────────────
  useEffect(() => {
    if (!tick) return;
    // Allow spawning every tick even if ts unchanged (server may reuse ts)
    lastTickTsRef.current = tick.ts;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = canvas.offsetWidth || 320;
    const H = canvas.offsetHeight || 260;
    const RESERVOIR_Y = H - 50;
    const laneW = W / REACTOR_PLATFORMS.length;

    const allSyms = liveSymbols.length > 0 ? liveSymbols : [symbol];

    REACTOR_PLATFORMS.forEach((platform, laneIdx) => {
      const centerX = laneW * (laneIdx + 0.5);

      // ── Prediction markets: spawn on signal activity ───────────────────────
      if (platform.isPrediction) {
        const hasSig = tick.signals.some(s =>
          s.platform.toLowerCase().includes(platform.key) ||
          (platform.key === "polymarket" && s.platform === "polymarket"),
        );
        if (hasSig) {
          for (let i = 0; i < 4; i++) {
            particlesRef.current.push({
              id: _pId++,
              laneIdx,
              x:     centerX + (Math.random() - 0.5) * laneW * 0.6,
              y:     18 + Math.random() * 8,
              vx:    (Math.random() - 0.5) * 0.4,
              vy:    0.7 + Math.random() * 1.2,
              r:     2,
              color: platform.color,
              alpha: 0.85,
              decay: 0.009 + Math.random() * 0.007,
              isUp:  true,
              isBurst: false,
            });
          }
        }
        return;
      }

      // ── Market data platforms: spawn on price change ───────────────────────
      const priceKey = REACTOR_PRICE_KEY[platform.key];
      if (!priceKey) return;

      let totalMovePct = 0;
      let upCount = 0;
      let moveCount = 0;
      let latestPrice = 0;

      for (const sym of allSyms.slice(0, 20)) {
        const row = tick.prices[sym] as SymbolPrices | undefined;
        if (!row) continue;
        const price = row[priceKey];
        if (!price || price <= 0) continue;

        if (sym === symbol) latestPrice = price;

        const mapKey = `${platform.key}:${sym}`;
        const prior  = prevPricesRef.current.get(mapKey);
        prevPricesRef.current.set(mapKey, price);
        if (!prior || prior <= 0) continue;

        const movePct = Math.abs((price - prior) / prior);
        if (movePct < 0.000001) continue; // truly unchanged

        totalMovePct += movePct;
        if (price > prior) upCount++;
        moveCount++;
      }

      // Update reservoir price
      if (latestPrice > 0) {
        livePricesRef.current.set(platform.key as ReactorPlatformKey, latestPrice);
      }

      // Bybit always gets at least 1 particle per tick (it IS the source)
      const forceOne = platform.key === "bybit";

      if (moveCount === 0 && !forceOne) return;

      const avgMove  = moveCount > 0 ? totalMovePct / moveCount : 0.00005;
      const isUp     = upCount >= moveCount / 2;
      // Particle count: 1 to 6, proportional to average move
      const count    = Math.max(forceOne ? 1 : 1, Math.min(6, Math.ceil(avgMove * 2000)));
      // Radius: 1.5 to 4.5 px
      const r        = 1.5 + Math.min(avgMove * 800, 3.0);

      for (let i = 0; i < count; i++) {
        const jitter = (Math.random() - 0.5) * laneW * 0.72;
        particlesRef.current.push({
          id:     _pId++,
          laneIdx,
          x:      centerX + jitter,
          y:      14 + Math.random() * 8,
          vx:     (Math.random() - 0.5) * 0.3,
          vy:     0.8 + Math.random() * 1.3,
          r,
          color:  platform.color,
          alpha:  0.70 + Math.random() * 0.28,
          decay:  0.005 + Math.random() * 0.007,
          isUp,
          isBurst: false,
        });
      }
    });

    // ── Signal burst: golden explosion in the lagging platform's lane ─────────
    for (const sig of tick.signals) {
      if (sig.symbol !== symbol) continue;
      const plIdx = REACTOR_PLATFORMS.findIndex(
        p => p.key === sig.platform || p.label === sig.platform.toUpperCase(),
      );
      if (plIdx < 0) continue;
      const centerX = (laneW * REACTOR_PLATFORMS.length / REACTOR_PLATFORMS.length) * (plIdx + 0.5);
      for (let i = 0; i < 16; i++) {
        const angle = (Math.PI * 2 * i) / 16;
        particlesRef.current.push({
          id:     _pId++,
          laneIdx: plIdx,
          x:      centerX + Math.sin(angle) * 5,
          y:      60 + Math.cos(angle) * 5,
          vx:     Math.sin(angle) * 1.2,
          vy:     Math.cos(angle) * 0.8 + 0.5,
          r:      2.5,
          color:  "#fbbf24",
          alpha:  1,
          decay:  0.022,
          isUp:   sig.direction === "bybit_ahead_up",
          isBurst: true,
        });
      }
    }

    // Cap total
    if (particlesRef.current.length > 900) {
      particlesRef.current = particlesRef.current.slice(-600);
    }
  }, [tick, symbol, liveSymbols]);

  // ── RAF animation loop ────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function draw() {
      if (!canvas) { rafRef.current = requestAnimationFrame(draw); return; }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W   = canvas.offsetWidth;
      const H   = canvas.offsetHeight;
      if (!W || !H) { rafRef.current = requestAnimationFrame(draw); return; }

      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width  = W * dpr;
        canvas.height = H * dpr;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) { rafRef.current = requestAnimationFrame(draw); return; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const laneW      = W / REACTOR_PLATFORMS.length;
      const RESERVOIR_Y = H - 50;

      // ── Background ──────────────────────────────────────────────────────────
      ctx.fillStyle = "#030407";
      ctx.fillRect(0, 0, W, H);

      // ── Lane backgrounds ────────────────────────────────────────────────────
      REACTOR_PLATFORMS.forEach((pl, i) => {
        const lx = laneW * i;
        const cx = lx + laneW / 2;
        // Gradient tube effect
        const g = ctx.createLinearGradient(lx, 0, lx + laneW, 0);
        g.addColorStop(0,   "rgba(0,0,0,0)");
        g.addColorStop(0.3, `${pl.color}0a`);
        g.addColorStop(0.7, `${pl.color}0a`);
        g.addColorStop(1,   "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(lx, 0, laneW, RESERVOIR_Y);

        // Lane divider
        if (i > 0) {
          ctx.strokeStyle = "rgba(255,255,255,0.04)";
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 5]);
          ctx.beginPath();
          ctx.moveTo(lx, 0);
          ctx.lineTo(lx, RESERVOIR_Y);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Platform label
        ctx.font      = "bold 6.5px monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = `${pl.color}99`;
        ctx.fillText(pl.label, cx, 11);
      });

      // ── Update + draw particles ─────────────────────────────────────────────
      const alive: Particle[] = [];
      for (const p of particlesRef.current) {
        p.vy  += 0.06;      // gravity
        p.vx  *= 0.97;      // horizontal damping
        p.x   += p.vx;
        p.y   += p.vy;
        p.alpha -= p.decay;
        if (p.alpha <= 0.01 || p.y > RESERVOIR_Y + 4) continue;
        alive.push(p);

        ctx.save();
        ctx.globalAlpha = p.alpha;
        if (p.isBurst || p.r > 3) {
          ctx.shadowBlur  = 8;
          ctx.shadowColor = p.color;
        }
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      particlesRef.current = alive;

      // ── Scanning pulse (no data yet) ────────────────────────────────────────
      if (connected && alive.length < 3) {
        const phase  = (Date.now() % 2200) / 2200;
        const scanX  = phase * W;
        const sg     = ctx.createLinearGradient(Math.max(0, scanX - 44), 0, scanX + 2, 0);
        sg.addColorStop(0, "rgba(6,182,212,0)");
        sg.addColorStop(1, "rgba(6,182,212,0.10)");
        ctx.fillStyle = sg;
        ctx.fillRect(Math.max(0, scanX - 44), 0, 46, RESERVOIR_Y);
        ctx.strokeStyle = "rgba(6,182,212,0.38)";
        ctx.lineWidth   = 1;
        ctx.beginPath();
        ctx.moveTo(scanX, 0);
        ctx.lineTo(scanX, RESERVOIR_Y);
        ctx.stroke();
      }

      // ── Reservoir separator ─────────────────────────────────────────────────
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth   = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(0, RESERVOIR_Y);
      ctx.lineTo(W, RESERVOIR_Y);
      ctx.stroke();
      ctx.setLineDash([]);

      // ── Reservoir ───────────────────────────────────────────────────────────
      ctx.fillStyle = "rgba(3,4,7,0.97)";
      ctx.fillRect(0, RESERVOIR_Y, W, 50);

      REACTOR_PLATFORMS.forEach((pl, i) => {
        const cx    = laneW * (i + 0.5);
        const price = livePricesRef.current.get(pl.key as ReactorPlatformKey);

        // Accumulation pulse dot at reservoir mouth
        const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 280 + i);
        ctx.save();
        ctx.globalAlpha = 0.20 + 0.18 * pulse;
        ctx.shadowBlur  = 10;
        ctx.shadowColor = pl.color;
        ctx.fillStyle   = pl.color;
        ctx.beginPath();
        ctx.arc(cx, RESERVOIR_Y + 4, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Platform label in reservoir
        ctx.font      = "bold 6px monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = `${pl.color}aa`;
        ctx.fillText(pl.label, cx, RESERVOIR_Y + 17);

        // Live price
        ctx.font      = "bold 7.5px monospace";
        ctx.textAlign = "center";
        if (price && price > 0) {
          const ps = price >= 100_000 ? `${(price / 1000).toFixed(1)}k`
            : price >= 10_000 ? price.toFixed(0)
            : price >= 1_000  ? price.toFixed(1)
            : price >= 10     ? price.toFixed(2)
            : price.toFixed(4);
          ctx.fillStyle = "#ffffffbb";
          ctx.fillText(ps, cx, RESERVOIR_Y + 30);
        } else {
          ctx.fillStyle = "#ffffff28";
          ctx.font      = "7px monospace";
          ctx.fillText(pl.isPrediction ? "EVENT" : "—", cx, RESERVOIR_Y + 30);
        }
      });

      rafRef.current = requestAnimationFrame(draw);
    }

    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [connected]);

  return (
    <div className="rounded-xl border border-border/25 overflow-hidden bg-[#030407]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-2 pb-1.5 border-b border-border/12">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse" />
          <span className="text-[9px] font-mono text-muted-foreground/55 uppercase tracking-widest">
            AJIKE Data Flow · 7 Platforms · Latency Arb Engine
          </span>
        </div>
        <div className={cn(
          "flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-mono uppercase border",
          connected
            ? "border-green-500/40 text-green-400 bg-green-500/8"
            : "border-muted/30 text-muted-foreground/40",
        )}>
          <Circle className={cn("w-1.5 h-1.5 fill-current", connected && "animate-pulse")} />
          {connected ? "LIVE" : "CONNECTING"}
        </div>
      </div>

      {/* Symbol row */}
      <div className="flex gap-0.5 px-2 pt-1.5 pb-0.5 overflow-x-auto no-scrollbar">
        {(liveSymbols.length > 0 ? liveSymbols : PRIORITY_SYMS).slice(0, 12).map(sym => (
          <button
            key={sym}
            onClick={() => onSymbolChange(sym)}
            className={cn(
              "flex-shrink-0 px-2 py-0.5 rounded text-[9px] font-mono font-bold transition-colors",
              symbol === sym
                ? "bg-yellow-400/15 text-yellow-400 border border-yellow-400/35"
                : "text-muted-foreground/45 hover:text-muted-foreground/80",
            )}
          >
            {symLabel(sym)}
          </button>
        ))}
      </div>

      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="w-full block"
        style={{ height: "260px" }}
      />

      {/* Platform legend row */}
      <div className="flex items-center justify-around px-2 py-1.5 border-t border-border/10">
        {REACTOR_PLATFORMS.map(pl => (
          <div key={pl.key} className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: pl.color }} />
            <span className="text-[7.5px] font-mono font-bold" style={{ color: pl.color }}>
              {pl.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Depth Ladder — 25-level bid/ask heat bars ─────────────────────────────────
//
// Renders the top 25 bid levels (green bars, left side) and ask levels (red
// bars, right side). Bar width is proportional to dollar depth. CSS transitions
// animate the bars smoothly on every tick. Falls back to a simple two-bar
// aggregate if the server hasn't sent level data yet.

function DepthLadder({ imbalance }: { imbalance: ImbalanceSnap | undefined }) {
  if (!imbalance) return null;

  const bids = imbalance.topBids ?? [];
  const asks = imbalance.topAsks ?? [];

  // Fallback aggregate bars
  if (bids.length === 0 && asks.length === 0) {
    const total  = imbalance.bidDepthUsd + imbalance.askDepthUsd;
    const bidPct = total > 0 ? (imbalance.bidDepthUsd / total) * 100 : 50;
    const askPct = 100 - bidPct;
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1 text-[8px] font-mono text-muted-foreground/50">
          <span className="text-green-400/70">BID ${(imbalance.bidDepthUsd / 1_000).toFixed(0)}k</span>
          <span className="ml-auto text-red-400/70">ASK ${(imbalance.askDepthUsd / 1_000).toFixed(0)}k</span>
        </div>
        <div className="flex h-3 rounded overflow-hidden gap-0.5">
          <div className="bg-green-500/50 transition-all duration-150 rounded-l"
               style={{ width: `${bidPct}%` }} />
          <div className="bg-red-500/50 transition-all duration-150 rounded-r ml-auto"
               style={{ width: `${askPct}%` }} />
        </div>
      </div>
    );
  }

  const SHOW   = Math.min(15, Math.max(bids.length, asks.length));
  const maxUsd = Math.max(...bids.map(l => l.usd), ...asks.map(l => l.usd), 1);
  const MAX_PX = 90; // max bar width in px

  return (
    <div className="space-y-0.5">
      {/* Header */}
      <div className="flex justify-between text-[8px] font-mono mb-1">
        <span className="text-green-400/60">
          BID DEPTH ${(imbalance.bidDepthUsd / 1_000_000).toFixed(2)}M
        </span>
        <span className="text-[8px] font-mono font-bold tabular-nums" style={{
          color: imbalance.pressure === "buy" ? "#4ade80"
               : imbalance.pressure === "sell" ? "#f87171"
               : "#6b7280",
        }}>
          OBI {imbalance.combined >= 0 ? "+" : ""}{(imbalance.combined * 100).toFixed(0)}%
        </span>
        <span className="text-red-400/60">
          ASK DEPTH ${(imbalance.askDepthUsd / 1_000_000).toFixed(2)}M
        </span>
      </div>

      {/* Level rows — bid | price | ask */}
      {Array.from({ length: SHOW }).map((_, i) => {
        const bid = bids[i];
        const ask = asks[i];
        // Intensity: bright at top levels, fades deep
        const opacity = Math.max(0.18, 1 - (i / SHOW) * 0.75);
        return (
          <div key={i} className="flex items-center gap-1 h-3.5">
            {/* Bid bar (right-aligned within its column) */}
            <div className="flex-1 flex items-center justify-end">
              {bid ? (
                <div
                  className="h-2 rounded-l transition-all duration-100"
                  style={{
                    width:           `${(bid.usd / maxUsd) * MAX_PX}px`,
                    background:      `rgba(34,197,94,${opacity})`,
                    boxShadow:       i < 3 ? `0 0 4px rgba(34,197,94,0.4)` : "none",
                  }}
                />
              ) : <div className="flex-1" />}
            </div>

            {/* Spread centre */}
            <div className="w-14 text-center text-[7px] font-mono text-muted-foreground/30 tabular-nums shrink-0">
              {bid ? bid.price.toFixed(bid.price > 100 ? 1 : 4) : ""}
            </div>

            {/* Ask bar (left-aligned) */}
            <div className="flex-1 flex items-center">
              {ask ? (
                <div
                  className="h-2 rounded-r transition-all duration-100"
                  style={{
                    width:      `${(ask.usd / maxUsd) * MAX_PX}px`,
                    background: `rgba(239,68,68,${opacity})`,
                    boxShadow:  i < 3 ? `0 0 4px rgba(239,68,68,0.4)` : "none",
                  }}
                />
              ) : null}
            </div>
          </div>
        );
      })}

      {/* Spread info */}
      <div className="flex justify-center gap-2 text-[7px] font-mono text-muted-foreground/30 pt-0.5">
        <span>SPREAD {imbalance.spreadBps.toFixed(2)} bps</span>
        <span>·</span>
        <span>L1 {imbalance.imbalanceL1 >= 0 ? "+" : ""}{(imbalance.imbalanceL1 * 100).toFixed(0)}%</span>
        <span>·</span>
        <span>ΔF {imbalance.deltaFlow >= 0 ? "+" : ""}{(imbalance.deltaFlow * 100).toFixed(0)}%</span>
      </div>
    </div>
  );
}

// ── Oracle ticker row ─────────────────────────────────────────────────────────

function OracleTicker({ latest, bybitPrice, symbol }: {
  latest:     SpreadPoint | undefined;
  bybitPrice: number | undefined;
  symbol:     string;
}) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {/* Bybit price */}
      {bybitPrice && (
        <div className="flex items-center gap-1 px-2 py-1 rounded bg-yellow-500/8 border border-yellow-500/20 mr-1">
          <span className="text-[8px] font-mono text-yellow-400/60 uppercase">
            {symLabel(symbol)}
          </span>
          <span className="text-[11px] font-mono font-bold text-yellow-400 tabular-nums">
            ${bybitPrice >= 1_000
              ? bybitPrice.toLocaleString("en-US", { maximumFractionDigits: 0 })
              : bybitPrice.toFixed(4)}
          </span>
        </div>
      )}

      {/* Per-platform spread values */}
      {PLATFORM_LINES.map((pl) => {
        const val      = latest?.[pl.key];
        const isSignal = val != null && Math.abs(val) >= THRESHOLD_LOW && Math.abs(val) <= THRESHOLD_HIGH;
        const isOOB    = val != null && Math.abs(val) > THRESHOLD_HIGH;
        return (
          <div
            key={pl.key}
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-mono transition-all duration-150",
              isOOB    ? "border-red-500/50 bg-red-500/8"
              : isSignal ? "border-yellow-500/50 bg-yellow-500/8 animate-pulse"
              : "border-border/20 bg-transparent",
            )}
          >
            <span className="font-bold text-[9px]" style={{ color: pl.color }}>
              {pl.label}
            </span>
            <span className={cn(
              "font-bold tabular-nums",
              val == null     ? "text-muted-foreground/25"
              : isOOB         ? "text-red-400"
              : isSignal      ? "text-yellow-400"
              : val > 0       ? "text-green-400"
              : "text-red-400",
            )}>
              {val == null ? "—" : `${val >= 0 ? "+" : ""}${val.toFixed(3)}%`}
            </span>
            {isSignal && (
              <span className="text-[7px] text-yellow-400/70">EDGE</span>
            )}
            {isOOB && (
              <span className="text-[7px] text-red-400/70">OOB</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Signal tape (per-symbol) ───────────────────────────────────────────────────

function SignalTape({ signals, symbol }: { signals: LagSignal[]; symbol: string }) {
  const symSigs = signals.filter((s) => s.symbol === symbol);
  if (symSigs.length === 0) return null;
  return (
    <AnimatePresence mode="popLayout">
      {symSigs.map((sig, i) => {
        const isUp   = sig.direction === "bybit_ahead_up";
        const lagAbs = (Math.abs(sig.lagPct) * 100).toFixed(3);
        const inBand = Math.abs(sig.lagPct) * 100 >= THRESHOLD_LOW
                    && Math.abs(sig.lagPct) * 100 <= THRESHOLD_HIGH;
        return (
          <motion.div
            key={`${sig.platform}-${sig.symbol}-${i}`}
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0,   scale: 1 }}
            exit={{    opacity: 0,          scale: 0.94 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-[10px] font-mono",
              !inBand ? "border-red-500/40 bg-red-500/6 text-red-300"
              : isUp  ? "border-green-500/40 bg-green-500/6 text-green-300"
              :         "border-orange-500/40 bg-orange-500/6 text-orange-300",
            )}
          >
            <Zap className={cn("w-3 h-3 flex-shrink-0",
              !inBand ? "text-red-400" : isUp ? "text-green-400" : "text-orange-400"
            )} />
            <span className="font-bold">{sig.platform.toUpperCase()}</span>
            <span className="text-muted-foreground">lag</span>
            <span className="font-bold tabular-nums">
              {isUp ? "+" : "-"}{lagAbs}%
            </span>
            {!inBand && <span className="text-[8px] text-red-400 font-bold">OOB</span>}
            <span className="ml-auto text-muted-foreground">
              conf <span className="font-bold">{(sig.confidence * 100).toFixed(0)}%</span>
            </span>
            {isUp
              ? <TrendingUp  className="w-3 h-3 text-green-400" />
              : <TrendingDown className="w-3 h-3 text-red-400" />
            }
          </motion.div>
        );
      })}
    </AnimatePresence>
  );
}

// ── ChainBrief — the oscilloscope terminal ────────────────────────────────────

function ChainBrief({ tick, signals, connected, liveSymbols, symbol, onSymbolChange }: {
  tick:           WsTick | null;
  signals:        LagSignal[];
  connected:      boolean;
  liveSymbols:    string[];
  symbol:         string;
  onSymbolChange: (s: string) => void;
}) {

  const points     = useSpreadBuffer(tick, symbol);
  const latest     = points[points.length - 1];
  const bybitPrice = tick?.prices[symbol]?.bybit;
  const imbalance  = tick?.imbalances?.find((im) => im.symbol === symbol);

  const tabSymbols = useMemo(() => {
    const priority = PRIORITY_SYMS.filter((s) => liveSymbols.includes(s));
    const rest     = liveSymbols.filter((s) => !PRIORITY_SYMS.includes(s)).sort();
    return [...priority, ...rest];
  }, [liveSymbols]);

  // sync selected symbol with available list
  useEffect(() => {
    if (liveSymbols.length > 0 && !liveSymbols.includes(symbol)) {
      const first = PRIORITY_SYMS.find(s => liveSymbols.includes(s)) ?? liveSymbols[0];
      if (first) onSymbolChange(first);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSymbols.length]);

  // Canvas oscilloscope
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useOscilloscope(canvasRef, points, connected);

  return (
    <section className="space-y-2">

      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Signal className="w-3.5 h-3.5 text-primary" />
          <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
            ChainBrief · Oracle Correlation Feed
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-mono text-muted-foreground/40">
            {points.length}/{RING_SIZE} ticks · {liveSymbols.length} assets
          </span>
          <div className={cn(
            "flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-mono uppercase tracking-wider border",
            connected
              ? "border-green-500/40 text-green-400 bg-green-500/8"
              : "border-muted text-muted-foreground",
          )}>
            <Circle className={cn("w-1.5 h-1.5 fill-current", connected && "animate-pulse")} />
            {connected ? "LIVE" : "RECONNECTING"}
          </div>
        </div>
      </div>

      {/* ── Symbol tabs ── */}
      <div className="flex gap-1 overflow-x-auto pb-0.5 no-scrollbar">
        {tabSymbols.map((sym) => {
          const hasSignal = signals.some((s) => s.symbol === sym);
          return (
            <button
              key={sym}
              onClick={() => onSymbolChange(sym)}
              className={cn(
                "flex-shrink-0 px-2.5 py-1 rounded text-[10px] font-mono font-bold transition-colors relative",
                symbol === sym
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/30 text-muted-foreground hover:bg-muted/60",
              )}
            >
              {symLabel(sym)}
              {hasSignal && (
                <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse" />
              )}
            </button>
          );
        })}
        {tabSymbols.length === 0 && (
          <span className="text-[10px] font-mono text-muted-foreground/40 animate-pulse">
            Scanning markets…
          </span>
        )}
      </div>

      {/* ── Oracle ticker row ── */}
      <OracleTicker latest={latest} bybitPrice={bybitPrice} symbol={symbol} />

      {/* ── Canvas oscilloscope ── */}
      <div className="relative rounded-xl border border-border/30 overflow-hidden"
           style={{ background: "#030407" }}>
        <canvas
          ref={canvasRef}
          className="w-full"
          style={{ height: "220px", display: "block" }}
        />
        {/* Legend overlay */}
        <div className="absolute top-2 right-2 flex flex-col gap-0.5">
          {PLATFORM_LINES.map((pl) => (
            <div key={pl.key} className="flex items-center gap-1.5">
              <span className="w-5 h-0.5 rounded-full inline-block" style={{ background: pl.color }} />
              <span className="text-[8px] font-mono" style={{ color: pl.color }}>{pl.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Order book depth ladder ── */}
      <div className="rounded-xl border border-border/25 bg-card/10 p-2.5">
        <div className="text-[9px] font-mono text-muted-foreground/50 uppercase tracking-widest mb-2 flex items-center gap-1">
          <Activity className="w-2.5 h-2.5" />
          Order Book · 500-Level Full Depth · Top 15 Shown
        </div>
        <DepthLadder imbalance={imbalance} />
      </div>

      {/* ── Signal tape ── */}
      <SignalTape signals={signals} symbol={symbol} />

      {signals.filter((s) => s.symbol === symbol).length === 0 && connected && points.length > 10 && (
        <p className="text-[9px] font-mono text-muted-foreground/25 text-center">
          No lag on {symLabel(symbol)} — oracles aligned ✓
        </p>
      )}
    </section>
  );
}

// ── All-signals cross-symbol summary ─────────────────────────────────────────

function AllSignals({ signals }: { signals: LagSignal[] }) {
  if (signals.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-pulse flex-shrink-0" />
        All Active Signals — {signals.length} live
      </h2>
      {signals.map((sig, i) => {
        const isUp = sig.direction === "bybit_ahead_up";
        return (
          <motion.div
            key={`${sig.platform}-${sig.symbol}-all-${i}`}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            className={cn(
              "flex items-center gap-2 rounded border px-2.5 py-1.5 text-[10px] font-mono",
              isUp ? "border-green-500/25 bg-green-500/5" : "border-red-500/25 bg-red-500/5",
            )}
          >
            {isUp
              ? <TrendingUp  className="w-3 h-3 text-green-400 flex-shrink-0" />
              : <TrendingDown className="w-3 h-3 text-red-400 flex-shrink-0" />
            }
            <span className="font-bold">{symLabel(sig.symbol)}</span>
            <span className="text-muted-foreground">via</span>
            <span className="font-bold text-primary">{sig.platform.toUpperCase()}</span>
            <span className="ml-auto font-bold tabular-nums"
                  style={{ color: isUp ? "#4ade80" : "#f87171" }}>
              {isUp ? "+" : "-"}{(Math.abs(sig.lagPct) * 100).toFixed(3)}%
            </span>
          </motion.div>
        );
      })}
    </section>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Platforms() {
  const { toast }       = useToast();
  const queryClient     = useQueryClient();
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const { tick, connected, intel, liveSymbols } = useLiveStream();

  // ── Lifted symbol state — shared between SyncMatrix and ChainBrief ──
  const [symbol, setSymbol] = useState<string>("BTCUSDT");

  // Auto-select first priority symbol once the live list arrives
  useEffect(() => {
    if (liveSymbols.length > 0 && !liveSymbols.includes(symbol)) {
      const first = PRIORITY_SYMS.find(s => liveSymbols.includes(s)) ?? liveSymbols[0];
      if (first) setSymbol(first);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSymbols.length]);

  const { data: status, isLoading } = useQuery<PlatformStatus>({
    queryKey: ["platform-status"],
    queryFn:  () => apiGet<PlatformStatus>("/api/miniapp/platforms"),
    refetchInterval: 60_000,
  });

  const toggleMutation = useMutation({
    mutationFn: ({ platform, enabled }: { platform: string; enabled: boolean }) =>
      apiPost("/api/miniapp/platform-settings", { platform, enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform-status"] }),
    onError:   () => toast({ title: "Failed to update setting", variant: "destructive" }),
  });

  const copyAddress = useCallback((address: string) => {
    void navigator.clipboard.writeText(address).then(() => {
      setCopiedAddr(address);
      setTimeout(() => setCopiedAddr(null), 2_000);
    });
  }, []);

  const signals   = tick?.signals ?? status?.activeLagSignals ?? [];
  const totalUsdc = useMemo(
    () => (status?.chainWallets ?? []).reduce((s, w) => s + w.usdcBalance, 0),
    [status?.chainWallets],
  );

  return (
    <Layout>
      <div className="space-y-5 pb-4">

        {/* ── Page header ── */}
        <header className="flex items-center justify-between border-b border-border/40 pb-3">
          <div>
            <h1 className="text-2xl font-bold font-mono text-primary tracking-tight flex items-center gap-2">
              <Activity className="w-5 h-5" /> MARKETS
            </h1>
            <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest mt-0.5">
              Live Spread Feed · Oracle Lag · Intelligence
            </p>
          </div>
          {totalUsdc > 0 && (
            <span className="text-sm font-mono font-bold text-foreground">
              ${totalUsdc.toFixed(2)} USDC
            </span>
          )}
        </header>

        {/* ── DataFlowReactor — 7-platform live particle stream ── */}
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <Signal className="w-3 h-3 text-yellow-400" />
            <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
              Live Data Flow · 7 Platforms · Latency Arb Engine
            </h2>
          </div>
          <p className="text-[9px] font-mono text-muted-foreground/40 -mt-1">
            Each dot = a price tick. Bybit moves first — other oracle lanes lag visibly. Gold burst = arb signal detected.
          </p>
          <DataFlowReactor
            tick={tick}
            connected={connected}
            symbol={symbol}
            liveSymbols={liveSymbols}
            onSymbolChange={setSymbol}
          />
        </section>

        {/* ── Oracle Sync Matrix (detail view, kept for depth analysis) ── */}
        <section className="space-y-2">
          <h2 className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-widest flex items-center gap-2">
            <Signal className="w-3 h-3" />
            Oracle Lag Grid · {symbol} Detail
          </h2>
          <p className="text-[9px] font-mono text-muted-foreground/35 -mt-1">
            Lag % vs Bybit · Yellow = signal zone (0.20–0.50%) · Red = out-of-band
          </p>
          <SyncMatrix
            tick={tick}
            liveSymbols={liveSymbols}
            symbol={symbol}
            onSymbolChange={setSymbol}
          />
        </section>

        {/* ── ChainBrief oscilloscope terminal ── */}
        <ChainBrief
          tick={tick}
          signals={signals}
          connected={connected}
          liveSymbols={liveSymbols}
          symbol={symbol}
          onSymbolChange={setSymbol}
        />

        {/* ── Cross-symbol signal summary ── */}
        <AllSignals signals={signals} />

        {/* ── Platform auto-trade toggles ── */}
        <section className="space-y-2">
          <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
            Auto-Trade Platforms
          </h2>
          <p className="text-[9px] font-mono text-muted-foreground/50 -mt-1">
            Arm AJIKE to execute on-chain when she sees a real lag signal. Requires live mode.
          </p>
          <div className="space-y-1.5">
            {PLATFORM_TOGGLES.map(({ key, label, desc }) => {
              const enabled = key === "gmx"
                ? (status?.gmxEnabled ?? false)
                : key === "hyperliquid"
                ? (status?.hlEnabled ?? false)
                : (status?.kalshiEnabled ?? false);
              return (
                <Card key={key} className={cn(
                  "border overflow-hidden",
                  enabled ? "border-primary/30 bg-primary/5" : "border-border/30 bg-card/10",
                )}>
                  <CardContent className="p-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {enabled
                        ? <Wifi    className="w-3.5 h-3.5 text-primary" />
                        : <WifiOff className="w-3.5 h-3.5 text-muted-foreground" />
                      }
                      <div>
                        <p className="text-[11px] font-mono font-bold">{label}</p>
                        <p className="text-[9px] font-mono text-muted-foreground">{desc}</p>
                      </div>
                    </div>
                    <Switch
                      checked={enabled}
                      disabled={toggleMutation.isPending || isLoading}
                      onCheckedChange={(val) => toggleMutation.mutate({ platform: key, enabled: val })}
                      aria-label={`Toggle ${label}`}
                    />
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <p className="text-[9px] font-mono text-muted-foreground/40 pt-1">
            Demo mode shows real signals with virtual fills. Live mode executes on-chain.
          </p>
        </section>

        {/* ── EVM wallets ── */}
        <section className="space-y-2">
          <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
            EVM Wallets — one key, all chains
          </h2>
          {isLoading ? (
            <div className="space-y-1.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 rounded-lg bg-muted/20 animate-pulse" />
              ))}
            </div>
          ) : (status?.chainWallets ?? []).map((w) => {
            const meta     = CHAIN_META[w.chain] ?? { label: w.chain, color: "text-foreground", explorer: "" };
            const isCopied = copiedAddr === w.address;
            return (
              <Card key={w.chain} className="border-border/30 bg-card/20">
                <CardContent className="p-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={cn("text-[10px] font-mono font-bold uppercase tracking-wide", meta.color)}>
                        {meta.label}
                      </span>
                      {w.usdcBalance > 0 && (
                        <Badge variant="outline"
                               className="text-[9px] font-mono border-green-500/30 text-green-400 px-1.5 py-0">
                          ${w.usdcBalance.toFixed(2)}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {w.nativeBalance.toFixed(4)} {w.nativeSymbol}
                      </span>
                      {meta.explorer && (
                        <a href={`${meta.explorer}${w.address}`} target="_blank" rel="noreferrer"
                           className="text-muted-foreground hover:text-primary transition-colors">
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <code className="text-[9px] font-mono text-muted-foreground">
                      {w.address.slice(0, 10)}…{w.address.slice(-8)}
                    </code>
                    <button onClick={() => copyAddress(w.address)}
                            className="text-muted-foreground hover:text-primary transition-colors"
                            aria-label="Copy address">
                      {isCopied
                        ? <Check className="w-3 h-3 text-green-500" />
                        : <Copy  className="w-3 h-3" />
                      }
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </section>

        {/* ── Live intelligence feed ── */}
        <section className="space-y-2">
          <h2 className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <Radio className={cn("w-3 h-3",
              intel.length > 0 ? "text-primary animate-pulse" : "text-muted-foreground"
            )} />
            Intelligence Feed
            <span className="ml-auto text-[9px] text-muted-foreground/50 normal-case tracking-normal">
              {intel.length > 0 ? `${intel.length} items · live` : "waiting for signals…"}
            </span>
          </h2>
          <p className="text-[9px] font-mono text-muted-foreground/50 -mt-1">
            Real-time OSINT from HN · X · Telegram · Truth Social · Reddit · GDELT · 15 RSS wires
          </p>
          {intel.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/30 py-6 text-center space-y-1">
              <Globe className="w-4 h-4 text-muted-foreground/40 mx-auto" />
              <p className="text-[10px] font-mono text-muted-foreground/50">
                Scanning the net — first signals appear within 5 seconds
              </p>
            </div>
          ) : (
            <div className="space-y-1 max-h-[420px] overflow-y-auto pr-0.5">
              {intel.map((item, i) => {
                const meta = SOURCE_META[item.source];
                return (
                  <a key={`${item.ts}-${i}`}
                     href={item.url || "#"} target="_blank" rel="noreferrer"
                     className="group flex items-start gap-2 rounded-md border border-border/20 bg-card/10 hover:bg-card/30 p-2 transition-colors">
                    <span className={cn(
                      "flex-shrink-0 mt-0.5 rounded px-1 py-0.5 text-[8px] font-mono font-bold border",
                      meta.bg, meta.color,
                    )}>
                      {meta.label}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] font-mono text-foreground/90 leading-tight line-clamp-2 group-hover:text-primary transition-colors">
                        {item.title.replace(/^\[[^\]]+\]\s*/, "")}
                      </p>
                    </div>
                    <span className="flex-shrink-0 text-[8px] font-mono text-muted-foreground/40 mt-0.5 tabular-nums">
                      {timeAgo(item.ts)}
                    </span>
                  </a>
                );
              })}
            </div>
          )}
        </section>

      </div>
    </Layout>
  );
}
