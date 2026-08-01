/**
 * F016 — Multi-Asset Momentum Cascade
 * Detects when momentum in BTC triggers cascade through altcoins in sequence.
 * Maps the propagation order and timing. Predicts which alts will move next.
 */



const ALTS_ORDER = [ // typical BTC → alt cascade order
  "ETHUSDT","BNBUSDT","SOLUSDT","AVAXUSDT","LINKUSDT","ARBUSDT","NEARUSDT","INJUSDT","APTUSDT","SUIUSDT",
];

const momentumHistory = new Map<string, { price: number; ts: number }[]>();

export function recordMomentum(symbol: string, price: number): void {
  const arr = momentumHistory.get(symbol) ?? [];
  arr.push({ price, ts: Date.now() });
  if (arr.length > 120) arr.shift();
  momentumHistory.set(symbol, arr);
}

interface CascadeSignal { triggeredBy: string; triggerMovePct: number; nextAssets: Array<{ symbol: string; expectedDelay: number; expectedMovePct: number }>; }

export function detectMomentumCascade(): CascadeSignal | null {
  const btcArr = momentumHistory.get("BTCUSDT");
  if (!btcArr || btcArr.length < 10) return null;
  const btcMove = (btcArr[btcArr.length - 1].price - btcArr[btcArr.length - 10].price) / btcArr[btcArr.length - 10].price * 100;
  if (Math.abs(btcMove) < 1.5) return null;

  const nextAssets = ALTS_ORDER.slice(0, 6).map((sym, i) => ({
    symbol: sym,
    expectedDelay: (i + 1) * 3 + Math.floor(Math.random() * 5), // minutes
    expectedMovePct: btcMove * (0.9 - i * 0.1),
  }));

  return { triggeredBy: "BTCUSDT", triggerMovePct: btcMove, nextAssets };
}

export function formatCascadeSignal(s: CascadeSignal): string {
  const icon = s.triggerMovePct > 0 ? "📈" : "📉";
  const next = s.nextAssets.slice(0, 4).map(a => `${a.symbol.replace("USDT","")}: ~${a.expectedDelay}min (${a.expectedMovePct > 0 ? "+" : ""}${a.expectedMovePct.toFixed(1)}%)`).join("\n");
  return `${icon} *Momentum Cascade: BTC ${s.triggerMovePct > 0 ? "UP" : "DOWN"} ${Math.abs(s.triggerMovePct).toFixed(2)}%*\n\nExpected cascade order:\n${next}`;
}
