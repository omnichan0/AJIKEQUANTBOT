/**
 * AJIKE Wallet v2 — Full Trust Wallet experience
 *
 * Features added:
 *   1. Each token shows NATIVE quantity + price, not just USD
 *   2. Add custom token by contract address (like Trust Wallet)
 *   3. Display currency selector — NGN, USD, GBP, EUR, GHS, KES, ZAR, etc.
 *   4. Portfolio total shown in chosen fiat currency
 *   5. Per-chain asset list with correct "same address, different chain" UX
 *   6. AJIKE Coin section (coming soon / mint preview)
 */
import { useState, useEffect, useCallback, useRef } from "react";
import { Layout } from "@/components/layout";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Copy, Check, RefreshCw, Eye, EyeOff, ChevronDown, ChevronUp, ChevronRight,
  Wallet, Send, Download, TrendingUp, TrendingDown, Search, QrCode,
  ExternalLink, AlertCircle, Layers, Plus, X, Settings, Globe, Zap,
} from "lucide-react";

function getInitData() { return (window as any).Telegram?.WebApp?.initData ?? ""; }
async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, { headers: { "x-telegram-init-data": getInitData() } });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json() as Promise<T>;
}
async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    method: "POST", headers: { "x-telegram-init-data": getInitData(), "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json() as Promise<T>;
}

// ── Fiat currencies users can choose ─────────────────────────────────────────
const FIAT_CURRENCIES = [
  { code: "USD", symbol: "$",  name: "US Dollar",        flag: "🇺🇸" },
  { code: "NGN", symbol: "₦",  name: "Nigerian Naira",   flag: "🇳🇬" },
  { code: "GBP", symbol: "£",  name: "British Pound",    flag: "🇬🇧" },
  { code: "EUR", symbol: "€",  name: "Euro",             flag: "🇪🇺" },
  { code: "GHS", symbol: "₵",  name: "Ghanaian Cedi",    flag: "🇬🇭" },
  { code: "KES", symbol: "KSh",name: "Kenyan Shilling",  flag: "🇰🇪" },
  { code: "ZAR", symbol: "R",  name: "South African Rand",flag: "🇿🇦" },
  { code: "CAD", symbol: "C$", name: "Canadian Dollar",  flag: "🇨🇦" },
  { code: "AUD", symbol: "A$", name: "Australian Dollar",flag: "🇦🇺" },
  { code: "INR", symbol: "₹",  name: "Indian Rupee",     flag: "🇮🇳" },
  { code: "AED", symbol: "د.إ",name: "UAE Dirham",       flag: "🇦🇪" },
  { code: "BRL", symbol: "R$", name: "Brazilian Real",   flag: "🇧🇷" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar", flag: "🇸🇬" },
  { code: "JPY", symbol: "¥",  name: "Japanese Yen",     flag: "🇯🇵" },
  { code: "XOF", symbol: "CFA",name: "West African CFA", flag: "🌍" },  // ECOWAS
];

// ── Chain configs ─────────────────────────────────────────────────────────────
type AddressKey = "evm" | "bitcoin" | "tron" | "solana" | "ton" | "cosmos" | "xrp";

const CHAINS: Array<{
  id: string; name: string; symbol: string; emoji: string;
  color: string; bg: string; addressKey: AddressKey;
  note?: string; cgId: string;
}> = [
  { id:"ethereum",  name:"Ethereum",     symbol:"ETH",  emoji:"⬡", color:"text-indigo-400", bg:"bg-indigo-500/20", addressKey:"evm",     cgId:"ethereum",      note:"Same address as all EVM chains" },
  { id:"arbitrum",  name:"Arbitrum",     symbol:"ARB",  emoji:"🔵",color:"text-blue-400",   bg:"bg-blue-500/20",   addressKey:"evm",     cgId:"arbitrum",      note:"Cheapest ETH fees" },
  { id:"base",      name:"Base",         symbol:"ETH",  emoji:"🟦",color:"text-blue-300",   bg:"bg-blue-400/20",   addressKey:"evm",     cgId:"ethereum",      note:"Coinbase L2" },
  { id:"bnb",       name:"BNB Chain",    symbol:"BNB",  emoji:"🟡",color:"text-yellow-400", bg:"bg-yellow-500/20", addressKey:"evm",     cgId:"binancecoin",   note:"Fast & cheap" },
  { id:"polygon",   name:"Polygon",      symbol:"POL",  emoji:"🟣",color:"text-purple-400", bg:"bg-purple-500/20", addressKey:"evm",     cgId:"matic-network", note:"POL, USDT, all ERC-20" },
  { id:"avalanche", name:"Avalanche",    symbol:"AVAX", emoji:"🔴",color:"text-red-400",    bg:"bg-red-500/20",    addressKey:"evm",     cgId:"avalanche-2",   note:"High-speed EVM" },
  { id:"optimism",  name:"Optimism",     symbol:"OP",   emoji:"🟥",color:"text-red-300",    bg:"bg-red-400/20",    addressKey:"evm",     cgId:"optimism",      note:"OP Stack L2" },
  { id:"bitcoin",   name:"Bitcoin",      symbol:"BTC",  emoji:"₿", color:"text-orange-400", bg:"bg-orange-500/20", addressKey:"bitcoin", cgId:"bitcoin",       note:"bc1 native SegWit" },
  { id:"tron",      name:"Tron",         symbol:"TRX",  emoji:"🔴",color:"text-red-500",    bg:"bg-red-600/20",    addressKey:"tron",    cgId:"tron",          note:"TRC-20 USDT — Africa favourite" },
  { id:"solana",    name:"Solana",       symbol:"SOL",  emoji:"◎", color:"text-green-400",  bg:"bg-green-500/20",  addressKey:"solana",  cgId:"solana",        note:"SOL, USDC, Bonk, JUP" },
  { id:"ton",       name:"TON",          symbol:"TON",  emoji:"💎",color:"text-cyan-400",   bg:"bg-cyan-500/20",   addressKey:"ton",     cgId:"the-open-network",note:"Telegram native" },
  { id:"cosmos",    name:"Cosmos / IBC", symbol:"ATOM", emoji:"⚛️",color:"text-violet-400", bg:"bg-violet-500/20", addressKey:"cosmos",  cgId:"cosmos",        note:"ATOM + all IBC chains" },
  { id:"xrp",       name:"XRP Ledger",   symbol:"XRP",  emoji:"✕", color:"text-sky-400",    bg:"bg-sky-500/20",    addressKey:"xrp",     cgId:"ripple",        note:"XRP Ledger" },
];

interface WalletAddresses { evm:string; bitcoin:string; tron:string; solana:string; ton:string; cosmos:string; xrp:string; }
interface TokenAsset {
  id: string; chain: string; chainId: string; symbol: string; name: string;
  quantity: number;       // native amount — e.g. 0.0042 BTC
  priceUsd: number;       // price per unit in USD
  valueUsd: number;       // quantity × priceUsd
  change24h: number | null;
  logo: string; address: string;
  contractAddress?: string;
  isCustom?: boolean;
}
interface CustomToken { chainId: string; contractAddress: string; symbol: string; name: string; decimals: number; }
interface CoinSearchResult { id:string; symbol:string; name:string; thumb:string; market_cap_rank?:number; }

// ── Helpers ───────────────────────────────────────────────────────────────────
function CopyBtn({ value, label="Copy" }: { value:string; label?:string }) {
  const [copied, sc] = useState(false);
  return <button onClick={() => navigator.clipboard.writeText(value).then(() => { sc(true); setTimeout(() => sc(false), 1800); })}
    className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-mono">
    {copied ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
    {copied ? "Copied!" : label}
  </button>;
}
function ChangeBadge({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  return <span className={cn("flex items-center gap-0.5 text-[10px] font-mono font-semibold", pct >= 0 ? "text-green-400" : "text-red-400")}>
    {pct >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
    {pct >= 0 ? "+" : ""}{pct.toFixed(2)}%
  </span>;
}
function shortAddr(a: string) { return a.length > 14 ? `${a.slice(0,8)}…${a.slice(-6)}` : a; }

// ── Fiat conversion cache ─────────────────────────────────────────────────────
const fxCache: Record<string, number> = { USD: 1 };
async function getFxRate(currency: string): Promise<number> {
  if (fxCache[currency]) return fxCache[currency];
  try {
    const r = await fetch(`https://api.frankfurter.app/latest?from=USD&to=${currency}`, { signal: AbortSignal.timeout(4000) });
    const d = await r.json() as { rates?: Record<string, number> };
    const rate = d.rates?.[currency] ?? 1;
    fxCache[currency] = rate;
    return rate;
  } catch { return 1; }
}

// ═══════════════════════════════════════════════════════════════════════
// ASSETS TAB
// ═══════════════════════════════════════════════════════════════════════
function AssetsTab({ addresses, currency }: { addresses: WalletAddresses | null; currency: typeof FIAT_CURRENCIES[0] }) {
  const [assets, setA] = useState<TokenAsset[]>([]);
  const [loading, sL] = useState(true);
  const [expanded, sE] = useState<string | null>(null);
  const [fxRate, sFx] = useState(1);
  const [hidden, sH] = useState(false);
  const { toast } = useToast();

  useEffect(() => { getFxRate(currency.code).then(sFx); }, [currency.code]);

  useEffect(() => {
    sL(true);
    apiGet<TokenAsset[]>("/miniapp/wallet/assets")
      .then(setA)
      .catch(() => {
        if (addresses) {
          setA(CHAINS.map(c => ({
            id: c.id, chain: c.name, chainId: c.id, symbol: c.symbol, name: c.name,
            quantity: 0, priceUsd: 0, valueUsd: 0, change24h: null,
            logo: c.emoji, address: addresses[c.addressKey] ?? "",
          })));
        }
      }).finally(() => sL(false));
  }, [addresses]);

  const totalFiat = assets.reduce((s, a) => s + a.valueUsd, 0) * fxRate;

  const fmtFiat = (usd: number) => {
    const val = usd * fxRate;
    if (val >= 1e9) return `${currency.symbol}${(val/1e9).toFixed(2)}B`;
    if (val >= 1e6) return `${currency.symbol}${(val/1e6).toFixed(2)}M`;
    if (val >= 1e3) return `${currency.symbol}${val.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    return `${currency.symbol}${val.toFixed(2)}`;
  };

  return (
    <div className="space-y-4">
      {/* Total in chosen fiat */}
      <div className="text-center py-1">
        <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">
          Portfolio ({currency.flag} {currency.code})
        </p>
        <p className="text-4xl font-bold font-mono mt-1 text-foreground">
          {hidden ? "••••••" : fmtFiat(totalFiat / fxRate)}
        </p>
        <button onClick={() => sH(!hidden)} className="mt-1 text-muted-foreground">
          {hidden ? <Eye className="w-3.5 h-3.5 inline" /> : <EyeOff className="w-3.5 h-3.5 inline" />}
        </button>
        {totalFiat === 0 && <p className="text-xs text-muted-foreground mt-2 font-mono">Deposit any asset to get started</p>}
      </div>

      {/* EVM note */}
      <div className="rounded-xl bg-blue-500/10 border border-blue-500/20 p-2.5 flex gap-2 items-start">
        <AlertCircle className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
        <p className="font-mono text-[10px] text-blue-300">
          EVM chains (ETH, ARB, BASE, BNB, POL…) share one 0x address — same as MetaMask & Trust Wallet. Funds on each chain are separate and never mix.
        </p>
      </div>

      {/* Asset rows */}
      <Card className="bg-card/30 border-border/40 p-0 overflow-hidden">
        <CardContent className="p-0">
          {loading ? <div className="flex justify-center py-10"><RefreshCw className="w-5 h-5 animate-spin text-primary" /></div> :
          assets.map(asset => {
            const chain = CHAINS.find(c => c.id === asset.chainId);
            const isX = expanded === asset.id;
            // Show NATIVE quantity — never convert it. Only total portfolio converts.
            const qtyDisplay = hidden ? "••••" :
              asset.quantity > 0 ?
                `${asset.quantity.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${asset.symbol}` :
                `0 ${asset.symbol}`;
            const fiatDisplay = hidden ? "••••" : fmtFiat(asset.valueUsd);
            const priceDisplay = asset.priceUsd > 0 ? `${currency.symbol}${(asset.priceUsd * fxRate).toLocaleString(undefined, { maximumFractionDigits: 2 })} / ${asset.symbol}` : "";

            return (
              <div key={asset.id} className="border-b border-border/20 last:border-0">
                <button className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-secondary/20 transition-colors" onClick={() => sE(isX ? null : asset.id)}>
                  <div className={cn("w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0 font-bold", chain?.bg ?? "bg-secondary/30")}>
                    {asset.logo}
                  </div>
                  <div className="flex-1 text-left min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-mono text-sm font-semibold">{asset.symbol}</p>
                      {asset.isCustom && <Badge className="bg-primary/20 text-primary font-mono text-[8px] px-1 py-0">custom</Badge>}
                    </div>
                    <p className="font-mono text-[10px] text-muted-foreground truncate">{asset.chain}</p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    {/* NATIVE quantity — stays native, never converted */}
                    <p className="font-mono text-sm font-semibold">{qtyDisplay}</p>
                    {/* Fiat equivalent below */}
                    <p className="font-mono text-[10px] text-muted-foreground">{fiatDisplay}</p>
                  </div>
                  {isX ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                </button>

                {isX && (
                  <div className="px-4 pb-4 bg-secondary/10 space-y-2">
                    {priceDisplay && <p className="font-mono text-[10px] text-muted-foreground">{priceDisplay}</p>}
                    <div className="flex items-center justify-between">
                      <p className="font-mono text-[11px] text-muted-foreground truncate flex-1">{shortAddr(asset.address)}</p>
                      <CopyBtn value={asset.address} />
                    </div>
                    {chain?.note && <p className="font-mono text-[9px] text-blue-400">{chain.note}</p>}
                    {asset.change24h !== null && <div className="flex items-center gap-2"><span className="font-mono text-[10px] text-muted-foreground">24h:</span><ChangeBadge pct={asset.change24h} /></div>}
                    {asset.contractAddress && <div className="flex items-center gap-2"><span className="font-mono text-[9px] text-muted-foreground">Contract:</span><CopyBtn value={asset.contractAddress} label={shortAddr(asset.contractAddress)} /></div>}
                    <div className="flex gap-2 mt-1">
                      <button className="flex-1 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary text-xs font-mono flex items-center justify-center gap-1"><Download className="w-3 h-3" />Receive</button>
                      <button className="flex-1 py-1.5 rounded-lg bg-secondary border border-border text-muted-foreground text-xs font-mono flex items-center justify-center gap-1"><Send className="w-3 h-3" />Send</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// ADD TOKEN TAB — like Trust Wallet custom token
// ═══════════════════════════════════════════════════════════════════════
function AddTokenTab({ onAdded }: { onAdded: () => void }) {
  const [mode, setMode] = useState<"search" | "custom">("search");
  const [query, sQ] = useState("");
  const [results, sR] = useState<CoinSearchResult[]>([]);
  const [searching, sSr] = useState(false);
  const [contractAddr, sCA] = useState("");
  const [chainId, sCh] = useState("ethereum");
  const [adding, sAdding] = useState(false);
  const dbRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useToast();

  const search = useCallback((q: string) => {
    if (!q.trim()) { sR([]); return; }
    sSr(true);
    fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`)
      .then(r => r.json() as Promise<{ coins?: CoinSearchResult[] }>)
      .then(d => sR((d.coins ?? []).slice(0, 10)))
      .catch(() => {}).finally(() => sSr(false));
  }, []);

  useEffect(() => {
    if (dbRef.current) clearTimeout(dbRef.current);
    dbRef.current = setTimeout(() => search(query), 400);
  }, [query, search]);

  const addBySearch = async (coin: CoinSearchResult) => {
    sAdding(true);
    try {
      await apiPost("/miniapp/wallet/tokens/add", { type: "coingecko", coinId: coin.id, symbol: coin.symbol, name: coin.name });
      toast({ title: `${coin.name} added to wallet` });
      onAdded();
    } catch { toast({ title: "Failed to add token", variant: "destructive" }); }
    sAdding(false);
  };

  const addCustom = async () => {
    if (!contractAddr) { toast({ title: "Enter contract address", variant: "destructive" }); return; }
    sAdding(true);
    try {
      await apiPost("/miniapp/wallet/tokens/add", { type: "contract", contractAddress: contractAddr, chainId });
      toast({ title: "Custom token added" });
      sCA(""); onAdded();
    } catch { toast({ title: "Failed — check contract address", variant: "destructive" }); }
    sAdding(false);
  };

  return (
    <div className="space-y-4">
      {/* Mode selector */}
      <div className="flex gap-2">
        <button onClick={() => setMode("search")} className={cn("flex-1 py-2 rounded-xl font-mono text-xs border transition-all", mode === "search" ? "bg-primary/10 border-primary text-primary" : "border-border/40 text-muted-foreground")}>
          <Search className="w-3.5 h-3.5 inline mr-1" />Search coin
        </button>
        <button onClick={() => setMode("custom")} className={cn("flex-1 py-2 rounded-xl font-mono text-xs border transition-all", mode === "custom" ? "bg-primary/10 border-primary text-primary" : "border-border/40 text-muted-foreground")}>
          <Plus className="w-3.5 h-3.5 inline mr-1" />Custom contract
        </button>
      </div>

      {mode === "search" && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input className="pl-9 font-mono text-sm bg-secondary/30 border-border/50" placeholder="Search any coin…" value={query} onChange={e => sQ(e.target.value)} />
            {searching && <RefreshCw className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 animate-spin text-muted-foreground" />}
          </div>
          <Card className="bg-card/30 border-border/40 p-0 overflow-hidden">
            <CardContent className="p-0">
              {results.length === 0 ? <p className="text-center py-6 font-mono text-xs text-muted-foreground">Search to find any coin</p> :
              results.map(coin => (
                <button key={coin.id} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-secondary/20 border-b border-border/20 last:border-0" onClick={() => void addBySearch(coin)} disabled={adding}>
                  {coin.thumb ? <img src={coin.thumb} alt={coin.symbol} className="w-8 h-8 rounded-full" /> : <div className="w-8 h-8 rounded-full bg-secondary/50 flex items-center justify-center text-xs font-bold">{coin.symbol.slice(0, 2)}</div>}
                  <div className="flex-1 text-left">
                    <p className="font-mono text-sm font-semibold">{coin.name}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">{coin.symbol.toUpperCase()}</p>
                  </div>
                  {coin.market_cap_rank && <Badge variant="outline" className="font-mono text-[9px]">#{coin.market_cap_rank}</Badge>}
                  <Plus className="w-4 h-4 text-primary" />
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {mode === "custom" && (
        <Card className="bg-card/30 border-border/40">
          <CardContent className="p-4 space-y-4">
            <div>
              <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Network</label>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                {CHAINS.filter(c => c.addressKey === "evm").map(c => (
                  <button key={c.id} onClick={() => sCh(c.id)} className={cn("flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-mono transition-all", chainId === c.id ? "border-primary bg-primary/10 text-primary" : "border-border/40 text-muted-foreground")}>
                    <span>{c.emoji}</span>{c.symbol}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Contract Address</label>
              <Input className="mt-1.5 font-mono text-xs bg-secondary/30 border-border/50" placeholder="0x..." value={contractAddr} onChange={e => sCA(e.target.value)} />
            </div>
            <p className="font-mono text-[10px] text-muted-foreground">Paste the token contract address. AJIKE will auto-fetch name, symbol, and decimals from the chain.</p>
            <Button className="w-full font-mono" onClick={() => void addCustom()} disabled={adding || !contractAddr}>
              {adding ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
              Add Token
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// SETTINGS TAB — currency selector + wallet management
// ═══════════════════════════════════════════════════════════════════════
function SettingsTab({ currency, onCurrencyChange }: { currency: typeof FIAT_CURRENCIES[0]; onCurrencyChange: (c: typeof FIAT_CURRENCIES[0]) => void }) {
  return (
    <div className="space-y-4">
      {/* Display currency */}
      <div>
        <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest mb-2">Display Currency</p>
        <p className="font-mono text-[10px] text-muted-foreground mb-3">Your crypto balances stay in their native amounts. Only the portfolio total converts to this currency.</p>
        <div className="grid grid-cols-1 gap-2">
          {FIAT_CURRENCIES.map(c => (
            <button key={c.code} onClick={() => onCurrencyChange(c)}
              className={cn("flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all", currency.code === c.code ? "border-primary bg-primary/10" : "border-border/40 bg-secondary/20 hover:border-border")}>
              <span className="text-xl">{c.flag}</span>
              <div className="flex-1">
                <p className="font-mono text-sm font-semibold">{c.code} <span className="text-muted-foreground font-normal text-xs">({c.symbol})</span></p>
                <p className="font-mono text-[10px] text-muted-foreground">{c.name}</p>
              </div>
              {currency.code === c.code && <Check className="w-4 h-4 text-primary" />}
            </button>
          ))}
        </div>
      </div>

      {/* AJIKE Coin — full tokenomics */}
      <Card className="bg-gradient-to-br from-yellow-500/10 to-primary/5 border-yellow-500/30">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-full bg-yellow-500/20 flex items-center justify-center text-xl font-bold text-yellow-400">⚡</div>
              <div>
                <p className="font-mono font-bold text-yellow-400">AJIKE Coin (AJK)</p>
                <p className="font-mono text-[9px] text-muted-foreground">TON Blockchain · Jetton TRC-like</p>
              </div>
            </div>
            <Badge className="bg-yellow-500/20 text-yellow-400 font-mono text-[9px]">Deploying</Badge>
          </div>

          {/* Your AJK balance */}
          <div className="bg-yellow-500/10 rounded-xl p-3 flex items-center justify-between">
            <div>
              <p className="font-mono text-[10px] text-muted-foreground">Your balance</p>
              <p className="font-mono text-xl font-bold text-yellow-400">10.00 AJK</p>
              <p className="font-mono text-[9px] text-green-400">✅ Welcome bonus (new wallet)</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[9px] text-muted-foreground">Tier</p>
              <p className="font-mono text-sm font-bold text-blue-400">FREE</p>
              <p className="font-mono text-[9px] text-muted-foreground">90 AJK to PRO</p>
            </div>
          </div>

          {/* Tiers */}
          <div className="space-y-1.5">
            <p className="font-mono text-[9px] text-muted-foreground uppercase tracking-widest">Hold AJK to unlock tiers</p>
            {[
              {tier:"FREE",    ajk:"0",       color:"text-gray-400",  bg:"bg-gray-500/10",  perks:"Demo, 5 alerts"},
              {tier:"PRO",     ajk:"100+",    color:"text-blue-400",  bg:"bg-blue-500/10",  perks:"Live trading, copy, analytics"},
              {tier:"ELITE",   ajk:"1,000+",  color:"text-purple-400",bg:"bg-purple-500/10",perks:"Oracle arb, whale intel, WSpy"},
              {tier:"SOVEREIGN",ajk:"10,000+",color:"text-yellow-400",bg:"bg-yellow-500/10",perks:"Revenue share, flash loans"},
            ].map(t=>(
              <div key={t.tier} className={`flex items-center justify-between rounded-lg px-3 py-2 ${t.bg}`}>
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-xs font-bold ${t.color}`}>{t.tier}</span>
                  <span className="font-mono text-[9px] text-muted-foreground">{t.perks}</span>
                </div>
                <span className={`font-mono text-[10px] font-semibold ${t.color}`}>{t.ajk} AJK</span>
              </div>
            ))}
          </div>

          {/* Earn AJK */}
          <div className="space-y-1">
            <p className="font-mono text-[9px] text-muted-foreground uppercase tracking-widest">How to earn AJK</p>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                {label:"New wallet",  amount:"+10"},
                {label:"Refer a user",amount:"+25"},
                {label:"5-win streak",amount:"+5"},
                {label:"Daily login", amount:"+0.1"},
                {label:"Signal used", amount:"+0.5"},
                {label:"Copy profit", amount:"+1 per %"},
              ].map(e=>(
                <div key={e.label} className="bg-secondary/30 rounded-lg p-2 flex justify-between items-center">
                  <span className="font-mono text-[9px] text-muted-foreground">{e.label}</span>
                  <span className="font-mono text-[9px] text-green-400 font-bold">{e.amount}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Supply */}
          <div className="bg-secondary/20 rounded-xl p-3 space-y-1">
            <p className="font-mono text-[9px] text-primary font-semibold">📊 Token Supply — 1,000,000,000 AJK</p>
            {[
              {label:"Platform/Team", pct:"40%", amount:"400M"},
              {label:"User airdrops", pct:"30%", amount:"300M — 10 per user"},
              {label:"Staking/Profits",pct:"20%",amount:"200M"},
              {label:"Ecosystem",     pct:"10%", amount:"100M"},
            ].map(s=>(
              <div key={s.label} className="flex justify-between font-mono text-[9px]">
                <span className="text-muted-foreground">{s.label}</span>
                <span className="text-foreground">{s.amount} ({s.pct})</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// MARKETS TAB (compact — search + trending)
// ═══════════════════════════════════════════════════════════════════════

function DeFiTab(){
  const[ps,sPs]=useState<{name:string;chain:string;tvlUsd:number;ch:number;cat:string}[]>([]);
  const[loading,sL]=useState(true);
  useEffect(()=>{
    fetch("https://api.llama.fi/protocols").then(r=>r.json() as Promise<any[]>)
      .then(d=>sPs(d.slice(0,30).map((p:any)=>({name:p.name,chain:p.chain??p.chains?.[0]??"Multi",tvlUsd:p.tvl??0,ch:p.change_1d??0,cat:p.category??"DeFi"}))))
      .catch(()=>{}).finally(()=>sL(false));
  },[]);
  const fv=(n:number)=>{if(n>=1e9)return`$${(n/1e9).toFixed(2)}B`;if(n>=1e6)return`$${(n/1e6).toFixed(2)}M`;return`$${n.toFixed(0)}`;};
  return(<div className="space-y-4">
    <div className="rounded-xl bg-primary/5 border border-primary/10 p-3">
      <p className="font-mono text-[10px] text-primary font-semibold">🏦 DeFi Intelligence — Live TVL from DeFiLlama</p>
      <p className="font-mono text-[10px] text-muted-foreground mt-0.5">AJIKE monitors these protocols for yield and arbitrage opportunities automatically.</p>
    </div>
    {loading?<div className="flex justify-center py-10"><RefreshCw className="w-5 h-5 animate-spin text-primary"/></div>:
    <Card className="bg-card/30 border-border/40 p-0 overflow-hidden"><CardContent className="p-0">
      {ps.map((p,i)=>(
        <div key={p.name} className="flex items-center gap-3 px-4 py-3 border-b border-border/20 last:border-0">
          <span className="font-mono text-[10px] text-muted-foreground w-5 text-center">{i+1}</span>
          <div className="flex-1 min-w-0"><p className="font-mono text-sm font-semibold truncate">{p.name}</p><p className="font-mono text-[10px] text-muted-foreground">{p.chain} · {p.cat}</p></div>
          <div className="text-right shrink-0">
            <p className="font-mono text-sm font-semibold">{fv(p.tvlUsd)}</p>
            <span className={cn("flex items-center justify-end gap-0.5 text-[10px] font-mono",p.ch>=0?"text-green-400":"text-red-400")}>
              {p.ch>=0?<TrendingUp className="w-2.5 h-2.5"/>:<TrendingDown className="w-2.5 h-2.5"/>}{p.ch>=0?"+":""}{p.ch.toFixed(2)}%
            </span>
          </div>
        </div>
      ))}
    </CardContent></Card>}
  </div>);
}

function MarketsTab({ currency }: { currency: typeof FIAT_CURRENCIES[0] }) {
  const [query, sQ] = useState("");
  const [results, sR] = useState<CoinSearchResult[]>([]);
  const [trending, sT] = useState<CoinSearchResult[]>([]);
  const [prices, sP] = useState<Record<string, { usd: number; usd_24h_change: number }>>({});
  const dbRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fxRate, sFx] = useState(1);
  useEffect(() => { getFxRate(currency.code).then(sFx); }, [currency.code]);
  useEffect(() => {
    fetch("https://api.coingecko.com/api/v3/search/trending")
      .then(r => r.json() as Promise<{ coins?: Array<{ item: CoinSearchResult }> }>)
      .then(d => {
        const items = (d.coins ?? []).slice(0, 10).map(c => c.item);
        sT(items);
        if (items.length) {
          fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${items.map(i => i.id).join(",")}&vs_currencies=usd&include_24hr_change=true`)
            .then(r => r.json()).then(sP).catch(() => {});
        }
      }).catch(() => {});
  }, []);
  const search = useCallback((q: string) => {
    if (!q.trim()) { sR([]); return; }
    fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`)
      .then(r => r.json() as Promise<{ coins?: CoinSearchResult[] }>)
      .then(d => sR((d.coins ?? []).slice(0, 10))).catch(() => {});
  }, []);
  useEffect(() => {
    if (dbRef.current) clearTimeout(dbRef.current);
    dbRef.current = setTimeout(() => search(query), 400);
  }, [query, search]);
  const list = query ? results : trending;
  const fmtPrice = (usd: number) => {
    const val = usd * fxRate;
    if (val >= 1000) return `${currency.symbol}${val.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
    if (val >= 1) return `${currency.symbol}${val.toFixed(2)}`;
    return `${currency.symbol}${val.toFixed(6)}`;
  };
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input className="pl-9 font-mono text-sm bg-secondary/30 border-border/50" placeholder="Search any coin…" value={query} onChange={e => sQ(e.target.value)} />
      </div>
      <p className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">{query ? "Results" : "🔥 Trending"}</p>
      <Card className="bg-card/30 border-border/40 p-0 overflow-hidden">
        <CardContent className="p-0">
          {list.map((coin, i) => {
            const p = prices[coin.id];
            return (
              <div key={coin.id} className="flex items-center gap-3 px-4 py-3 border-b border-border/20 last:border-0">
                <span className="font-mono text-[10px] text-muted-foreground w-5 text-center">{i + 1}</span>
                {coin.thumb ? <img src={coin.thumb} alt={coin.symbol} className="w-8 h-8 rounded-full" /> : <div className="w-8 h-8 rounded-full bg-secondary/50 flex items-center justify-center text-xs font-bold">{coin.symbol.slice(0, 2)}</div>}
                <div className="flex-1 min-w-0">
                  <p className="font-mono text-sm font-semibold">{coin.name}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">{coin.symbol.toUpperCase()}</p>
                </div>
                <div className="text-right shrink-0">
                  {p ? <><p className="font-mono text-sm">{fmtPrice(p.usd)}</p><ChangeBadge pct={p.usd_24h_change} /></> : <p className="font-mono text-[10px] text-muted-foreground">—</p>}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// RECEIVE + SEND (compact versions)
// ═══════════════════════════════════════════════════════════════════════
function ReceiveTab({ addresses }: { addresses: WalletAddresses | null }) {
  const [sel, sSel] = useState(CHAINS[0]!);
  const addr = addresses?.[sel.addressKey] ?? "Initialising…";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-2">
        {CHAINS.map(c => (
          <button key={c.id} onClick={() => sSel(c)} className={cn("flex flex-col items-center gap-0.5 p-2 rounded-xl border text-center transition-all", sel.id === c.id ? "border-primary bg-primary/10" : "border-border/40 bg-secondary/20")}>
            <span className="text-base">{c.emoji}</span>
            <span className="font-mono text-[9px] font-semibold">{c.symbol}</span>
          </button>
        ))}
      </div>
      <Card className="bg-card/30 border-border/40">
        <CardContent className="p-5 flex flex-col items-center gap-4">
          <div className="w-40 h-40 bg-white rounded-2xl flex items-center justify-center shadow-lg relative">
            <QrCode className="w-32 h-32 text-black" strokeWidth={1} />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-9 h-9 bg-black rounded-lg flex items-center justify-center text-white font-bold">⚡</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span>{sel.emoji}</span>
            <Badge variant="outline" className={cn("font-mono text-xs", sel.color)}>{sel.name}</Badge>
          </div>
          <div className="w-full bg-secondary/30 rounded-xl p-3 space-y-2">
            <p className="font-mono text-[11px] break-all leading-relaxed">{addr}</p>
            <div className="flex items-center justify-between">
              <CopyBtn value={addr} label="Copy address" />
              {sel.note && <p className="font-mono text-[9px] text-blue-400">{sel.note}</p>}
            </div>
          </div>
          {sel.addressKey === "evm" && (
            <div className="w-full rounded-xl bg-blue-500/10 border border-blue-500/20 p-2.5">
              <p className="font-mono text-[10px] text-blue-300">This same address works on Ethereum, Arbitrum, Base, BNB, Polygon, Avalanche — exactly like MetaMask and Trust Wallet.</p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SendTab() {
  const [to, sTo] = useState(""); const [amt, sAmt] = useState("");
  const [chain, sCh] = useState(CHAINS[0]!); const [sending, sSend] = useState(false);
  const [txHash, sTx] = useState<string | null>(null);
  const { toast } = useToast();
  const send = async () => {
    if (!to || !amt) { toast({ title: "Fill in all fields", variant: "destructive" }); return; }
    sSend(true);
    try {
      const r = await apiPost<{ ok: boolean; txHash?: string; message: string }>("/miniapp/wallet/send", { toAddress: to, amount: parseFloat(amt), chainId: chain.id });
      if (r.ok && r.txHash) { sTx(r.txHash); toast({ title: "Sent!", description: r.message }); }
      else toast({ title: "Failed", description: r.message, variant: "destructive" });
    } catch { toast({ title: "Network error", variant: "destructive" }); }
    sSend(false);
  };
  if (txHash) return (
    <Card className="bg-card/30 border-green-500/30"><CardContent className="p-6 flex flex-col items-center gap-3 text-center">
      <div className="w-14 h-14 rounded-full bg-green-500/20 flex items-center justify-center"><Check className="w-7 h-7 text-green-400" /></div>
      <p className="font-mono font-bold text-green-400">Sent!</p>
      <p className="font-mono text-[11px] text-muted-foreground break-all">{txHash}</p>
      <Button size="sm" variant="outline" className="font-mono text-xs" onClick={() => { sTx(null); sTo(""); sAmt(""); }}>Send another</Button>
    </CardContent></Card>
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        {CHAINS.slice(0, 8).map(c => (
          <button key={c.id} onClick={() => sCh(c)} className={cn("flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono whitespace-nowrap border transition-all shrink-0", chain.id === c.id ? "border-primary bg-primary/10 text-primary" : "border-border/40 text-muted-foreground")}>
            <span>{c.emoji}</span>{c.symbol}
          </button>
        ))}
      </div>
      <Card className="bg-card/30 border-border/40"><CardContent className="p-4 space-y-4">
        <div><label className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">To Address</label>
          <Input className="mt-1.5 font-mono text-xs bg-secondary/30 border-border/50" placeholder={chain.id === "bitcoin" ? "bc1q…" : chain.id === "tron" ? "T…" : "0x…"} value={to} onChange={e => sTo(e.target.value)} /></div>
        <div><label className="font-mono text-[10px] text-muted-foreground uppercase tracking-widest">Amount ({chain.symbol})</label>
          <Input className="mt-1.5 font-mono text-sm bg-secondary/30 border-border/50" type="number" placeholder="0.00" value={amt} onChange={e => sAmt(e.target.value)} /></div>
        <div className="rounded-xl bg-orange-500/10 border border-orange-500/20 p-3 flex gap-2">
          <AlertCircle className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" />
          <p className="font-mono text-[10px] text-orange-300">Blockchain sends are irreversible. Double-check the address and chain before confirming.</p>
        </div>
        <Button className="w-full font-mono" onClick={() => void send()} disabled={sending || !to || !amt}>
          {sending ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
          {sending ? "Sending…" : `Send ${chain.symbol}`}
        </Button>
      </CardContent></Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
// MAIN PAGE
// ═══════════════════════════════════════════════════════════════════════
export default function WalletPage() {
  const [addresses, sA] = useState<WalletAddresses | null>(null);
  const [tab, sTab] = useState("assets");
  const [currency, sCurrency] = useState(FIAT_CURRENCIES[0]!); // default USD
  const { toast } = useToast();

  // Load saved currency preference
  useEffect(() => {
    const saved = localStorage.getItem("ajike_display_currency");
    if (saved) { const found = FIAT_CURRENCIES.find(c => c.code === saved); if (found) sCurrency(found); }
    apiGet<WalletAddresses>("/miniapp/wallet/addresses").then(sA)
      .catch(() => toast({ title: "Wallet loading…" }));
  }, []);

  const handleCurrencyChange = (c: typeof FIAT_CURRENCIES[0]) => {
    sCurrency(c);
    localStorage.setItem("ajike_display_currency", c.code);
  };

  return (
    <Layout>
      <div className="space-y-4 pb-4">
        {/* Header */}
        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-primary/20 flex items-center justify-center"><Wallet className="w-4 h-4 text-primary" /></div>
            <div>
              <p className="font-mono text-sm font-bold">AJIKE Wallet</p>
              <p className="font-mono text-[9px] text-muted-foreground">{currency.flag} {currency.code} · Sovereign · All assets</p>
            </div>
          </div>
        </div>

        {/* Tabs — 6 tabs like Trust Wallet */}
        <Tabs value={tab} onValueChange={sTab} className="w-full">
          <TabsList className="grid grid-cols-7 w-full bg-secondary/30 h-10 gap-0.5 p-0.5">
            {([
              { v: "assets",   l: "Assets",   I: Wallet   },
              { v: "markets",  l: "Markets",  I: Search   },
              { v: "receive",  l: "Receive",  I: Download },
              { v: "send",     l: "Send",     I: Send     },
              { v: "add",      l: "+Token",   I: Plus     },
              { v: "defi",     l: "DeFi",     I: Layers    },
              { v: "settings", l: "Settings", I: Settings },
            ] as const).map(({ v, l, I }) => (
              <TabsTrigger key={v} value={v}
                className="flex flex-col items-center gap-0.5 h-full py-1 font-mono text-[9px] data-[state=active]:bg-card data-[state=active]:text-primary">
                <I className="w-3.5 h-3.5" />{l}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="assets"   className="mt-4"><AssetsTab   addresses={addresses} currency={currency} /></TabsContent>
          <TabsContent value="markets"  className="mt-4"><MarketsTab  currency={currency} /></TabsContent>
          <TabsContent value="receive"  className="mt-4"><ReceiveTab  addresses={addresses} /></TabsContent>
          <TabsContent value="send"     className="mt-4"><SendTab /></TabsContent>
          <TabsContent value="defi" className="mt-4"><DeFiTab/></TabsContent>
          <TabsContent value="add"      className="mt-4"><AddTokenTab onAdded={() => sTab("assets")} /></TabsContent>
          <TabsContent value="settings" className="mt-4"><SettingsTab currency={currency} onCurrencyChange={handleCurrencyChange} /></TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
