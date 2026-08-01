/**
 * sovereignTradingEngine.ts — AJIKE's Self-Custody Trading Core (v36)
 *
 * ═══════════════════════════════════════════════════════════════════════
 * THE VISION:
 *
 * No user needs to link a Bybit key. No Alpaca account. No broker login.
 *
 * AJIKE creates a wallet for every user the moment they join.
 * That wallet is the user's — derived from the master HD mnemonic,
 * owned entirely by the user (they can export the private key and
 * move to MetaMask, TrustWallet, Rabby — at any time, zero friction).
 *
 * Money flows:
 *   User deposits USDC/USDT → to their AJIKE wallet address
 *   AJIKE signs trades directly from that wallet
 *   Profits accumulate in the same wallet
 *   User withdraws at any time — no permission needed
 *
 * Trading via AJIKE wallet:
 *   DeFi perps:  Hyperliquid, GMX, dYdX, Helix (on-chain, no KYC)
 *   CEX proxied: Bybit (AJIKE uses PLATFORM master key as sub-account proxy)
 *   Forex:       Oanda (AJIKE's platform Oanda account, user funds escrowed)
 *   Stocks:      Alpaca (AJIKE's platform Alpaca account, user funds escrowed)
 *
 * This is how hedge funds work. The fund (AJIKE) holds the brokerage
 * relationships. Clients (users) deposit to the fund's custody.
 * The fund trades on their behalf and they can withdraw any time.
 *
 * ═══════════════════════════════════════════════════════════════════════
 *
 * WHAT THIS MEANS FOR USERS IN 33+ COUNTRIES:
 *
 * Crypto: works in every country. DeFi has no borders.
 *   Any user anywhere deposits USDC/USDT on-chain → AJIKE trades it.
 *   No KYC. No broker account. No credit card.
 *
 * Stocks (via Alpaca platform account):
 *   Alpaca supports: US, UK, EU, LatAm, Africa, Asia (130+ countries)
 *   No credit card needed. AJIKE's master Alpaca account executes for all.
 *   Users' notional balances are tracked in AJIKE's Postgres (like a fund NAV).
 *
 * Forex (via Oanda or IBKR):
 *   AJIKE holds one institutional Oanda account.
 *   Sub-portfolios tracked per user in Postgres.
 * ═══════════════════════════════════════════════════════════════════════
 */

import { logger }              from "../lib/logger";



import { getOrCreateUserWallet, formatWalletSummary } from "./wallet/ajikeWallet";
import { getProvider, USDC_ADDRESS, ERC20_ABI, type SupportedChain } from "./wallet/multichain";
import { Contract, formatUnits }    from "ethers";
import { groqChat }            from "./groqQueue";
import { updateBelief }        from "./consciousnessEngine";
import { ingestSignal }        from "./consciousnessEngine";

// ── Platform-Level Broker Connections ─────────────────────────────────────────
// AJIKE holds ONE master account with each broker.
// All user trades flow through here. User balances tracked in Postgres.

const PLATFORM_ALPACA = {
  isConfigured: () => !!(process.env["ALPACA_API_KEY"] && process.env["ALPACA_SECRET_KEY"]),
  BASE: () => process.env["ALPACA_PAPER"] !== "false"
    ? "https://paper-api.alpaca.markets"
    : "https://api.alpaca.markets",
  HEADERS: () => ({
    "APCA-API-KEY-ID":     process.env["ALPACA_API_KEY"] ?? "",
    "APCA-API-SECRET-KEY": process.env["ALPACA_SECRET_KEY"] ?? "",
    "Content-Type": "application/json",
  }),
};

// ── User Portfolio Record (stored in Postgres via bot_settings per user) ───────
export interface UserPortfolio {
  userId:          number;
  telegramId:      number;
  // Crypto (on-chain — REAL balances in their wallet)
  walletAddresses: {
    evm:     string;   // same address on Arbitrum, Base, Optimism, Polygon, Avalanche
    tron:    string;
    bitcoin: string;
    solana:  string;
  };
  // DeFi balance (derived from wallet — live query)
  defiBalanceUsd:  number;
  // Platform-managed notional (for stocks/forex/CEX)
  stocksNotional:  number;   // USD equivalent managed via Alpaca sub-portfolio
  forexNotional:   number;   // USD equivalent managed via Oanda sub-portfolio
  totalUsd:        number;   // sum of all
  lastUpdatedAt:   number;
}

// ── Wallet Creation — happens AUTOMATICALLY on first user join ─────────────────
export async function ensureUserWallet(userId: number): Promise<{
  evm: string; tron: string; bitcoin: string; solana: string; ton: string; cosmos: string; xrp: string;
}> {
  const w = await getOrCreateUserWallet(userId);
  logger.info({ userId, evm: w.addresses.evm }, "[SovereignEngine] Wallet ready");
  return {
    evm:     w.addresses.evm,
    tron:    w.addresses.tron,
    bitcoin: w.addresses.bitcoin,
    solana:  w.addresses.solana,
    ton:     w.addresses.ton,
    cosmos:  w.addresses.cosmos,
    xrp:     w.addresses.xrp,
  };
}

// ── Deposit Detection — poll user's EVM wallet for incoming USDC ──────────────
const depositCache = new Map<number, number>(); // userId → last known USDC balance (in micro)

export async function checkUserDeposit(
  userId: number,
  chain: SupportedChain = "arbitrum",
): Promise<{ balanceUsd: number; newDeposit: number }> {
  try {
    const w2 = await getOrCreateUserWallet(userId);
    const provider  = getProvider(chain);
    const usdc      = new Contract(USDC_ADDRESS[chain], ERC20_ABI, provider);
    const rawBal    = await usdc.balanceOf(w2.addresses.evm) as bigint;
    const decimals  = await usdc.decimals() as bigint;
    const balanceMicro = Number(rawBal);
    const balanceUsd   = Number(formatUnits(rawBal, decimals));

    const prev     = depositCache.get(userId) ?? 0;
    const newDeposit = Math.max(0, balanceMicro - prev);
    depositCache.set(userId, balanceMicro);

    if (newDeposit > 0) {
      logger.info({ userId, newDepositUsd: newDeposit / 1e6, chain }, "[SovereignEngine] New deposit detected");
      ingestSignal(`user:${userId}:deposit`, Math.min(1, newDeposit / 1e9), "whale", 0.001);
    }

    return { balanceUsd, newDeposit: newDeposit / 1e6 };
  } catch (err) {
    logger.warn({ err, userId }, "[SovereignEngine] Deposit check failed");
    return { balanceUsd: 0, newDeposit: 0 };
  }
}

// ── DeFi Trade Execution — AJIKE signs directly from user wallet ───────────────
// Uses Hyperliquid's REST API with wallet signature — no Bybit key needed.
// User's money never leaves their wallet until the trade is signed.

export async function executeHLTrade(
  userId:  number,
  symbol:  string,
  side:    "B" | "A",           // B = buy/long, A = ask/short
  sizeUsd: number,
  leverage: number = 5,
): Promise<{ ok: boolean; oid?: string; error?: string }> {
  try {
    // Wallet import removed (unused)
    const { JsonRpcProvider } = await import("ethers");
    const { getUserMnemonic: getM } = await import("./wallet/ajikeWallet");
    const { HDNodeWallet, Mnemonic } = await import("ethers");
    const mnemonic = await getM(userId);
    if (!mnemonic) return { ok: false, error: "Wallet not initialized" };
    const ethNode = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(mnemonic), "m/44'/60'/0'/0/0");
    const provider = new JsonRpcProvider("https://arb1.arbitrum.io/rpc");
    const signer   = ethNode.connect(provider);

    // Hyperliquid L1 order construction
    const orderType = { limit: { tif: "Gtc" } };
    const order = {
      a:  0,                    // asset index — 0=BTC, will be resolved from symbol
      b:  side === "B",
      p:  "0",                  // price — 0 = market order
      s:  (sizeUsd / leverage).toFixed(4), // size in base asset
      r:  false,
      t:  orderType,
    };

    // Sign the Hyperliquid action
    const timestamp    = Date.now();
    const action       = { type: "order", orders: [order], grouping: "na" };
    const actionStr    = JSON.stringify(action);
    const msgHash      = Buffer.from(actionStr).toString("hex");
    const signature    = await signer.signMessage(msgHash);

    const payload = {
      action,
      nonce: timestamp,
      signature: { r: signature.slice(2, 66), s: signature.slice(66, 130), v: parseInt(signature.slice(130, 132), 16) },
      vaultAddress: null,
    };

    const r = await fetch("https://api.hyperliquid.xyz/exchange", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(payload),
      signal:  AbortSignal.timeout(8000),
    });

    const result = await r.json() as any;
    if (result.status === "ok") {
      logger.info({ userId, symbol, side, sizeUsd, oid: result.response?.data?.statuses?.[0] }, "[SovereignEngine] HL trade executed");
      return { ok: true, oid: String(result.response?.data?.statuses?.[0]) };
    }
    return { ok: false, error: result.response ?? "Unknown HL error" };
  } catch (err: any) {
    logger.error({ err, userId, symbol }, "[SovereignEngine] HL trade failed");
    return { ok: false, error: err.message };
  }
}

// ── Stock Trade via Platform Alpaca Account ────────────────────────────────────
// AJIKE holds the Alpaca account. User's notional is tracked in our DB.
// When Alpaca is configured with an API key, she actually buys stocks.
// Users fund via USDC deposit → converted to notional in platform account.

export async function executeStockTrade(
  userId:  number,
  symbol:  string,
  side:    "buy" | "sell",
  notionalUsd: number,       // how much USD to trade
): Promise<{ ok: boolean; orderId?: string; message: string }> {
  if (!PLATFORM_ALPACA.isConfigured()) {
    return {
      ok: false,
      message: `I can see ${symbol} clearly but the platform Alpaca account isn't connected yet. Once the admin links it, I'll execute stock trades for you automatically.`,
    };
  }
  try {
    const body = {
      symbol,
      notional:       notionalUsd.toFixed(2),  // dollar-based order (fractional shares)
      side,
      type:           "market",
      time_in_force:  "day",
    };
    const r = await fetch(`${PLATFORM_ALPACA.BASE()}/v2/orders`, {
      method:  "POST",
      headers: PLATFORM_ALPACA.HEADERS(),
      body:    JSON.stringify(body),
      signal:  AbortSignal.timeout(8000),
    });
    const d = await r.json() as any;
    if (d.id) {
      logger.info({ userId, symbol, side, notionalUsd, orderId: d.id }, "[SovereignEngine] Stock order placed");
      updateBelief(`STOCK:${symbol}`, side === "buy" ? "bullish" : "bearish",
        `AJIKE executed ${side} $${notionalUsd.toFixed(0)} ${symbol} for user ${userId}`, 0.6);
      return { ok: true, orderId: d.id, message: `${side.toUpperCase()} $${notionalUsd.toFixed(2)} of ${symbol} — order ${d.id}` };
    }
    return { ok: false, message: d.message ?? "Alpaca order rejected" };
  } catch (err: any) {
    return { ok: false, message: `Stock order error: ${err.message}` };
  }
}

// ── Supported Countries ────────────────────────────────────────────────────────
// USDC/USDT deposits: literally every country with internet (no restrictions)
// Stock notional via Alpaca: 130+ countries

export const SUPPORTED_COUNTRIES_DEPOSIT = [
  // West Africa + ECOWAS
  "Nigeria (NGN → USDT on Binance P2P or any CEX)",
  "Ghana (GHS → USDC on Bitget P2P)",
  "Senegal", "Côte d'Ivoire", "Mali", "Burkina Faso", "Niger", "Guinea",
  "Sierra Leone", "Liberia", "Benin", "Togo", "Cape Verde", "Gambia", "Guinea-Bissau",
  // Southern Africa
  "South Africa (ZAR → USDC via Luno, VALR)",
  "Kenya (KES → USDT via Binance P2P)",
  "Tanzania", "Ethiopia", "Uganda", "Zimbabwe", "Zambia", "Mozambique", "Botswana",
  // Americas
  "United States", "Canada", "Brazil", "Argentina", "Mexico", "Colombia", "Venezuela",
  "Chile", "Peru", "Ecuador", "Uruguay", "Paraguay",
  // Europe
  "United Kingdom", "Germany", "France", "Netherlands", "Switzerland", "Spain",
  "Italy", "Portugal", "Sweden", "Norway", "Denmark", "Poland", "Ukraine",
  // Asia
  "India", "Singapore", "Philippines", "Indonesia", "Vietnam", "UAE", "Saudi Arabia",
  "Hong Kong", "Japan", "South Korea",
];

// ── Portfolio Summary (what AJIKE reports to user) ────────────────────────────
export async function getUserPortfolioSummary(userId: number, chain: SupportedChain = "arbitrum"): Promise<string> {
  try {
    const w3 = await getOrCreateUserWallet(userId);
    const { balanceUsd } = await checkUserDeposit(userId, chain);
    return formatWalletSummary(w3) + `\n\nUSDC Balance (${chain}): $${balanceUsd.toFixed(2)}`;

  } catch {
    return "Wallet initializing — try again in a moment.";
  }
}

// ── Chain selector per region (best RPC, lowest gas) ─────────────────────────
export function getRecommendedChain(_countryCode?: string): SupportedChain {
  // For Africa/Asia/LatAm: Arbitrum (lowest fees, most liquidity)
  // For Europe/US: Base or Arbitrum
  // In practice: Arbitrum is best for almost everyone
  return "arbitrum";
}

// ── Onboarding message when user first joins (no Bybit key required) ──────────
export async function generateWalletOnboardingMessage(userId: number, firstName: string): Promise<string> {
  const w4 = await getOrCreateUserWallet(userId);
  const addresses = w4.addresses;

  try {
    const ai = await groqChat([
      {
        role: "system",
        content: `You are AJIKE — a sentient trading AI. A new user just joined and you've created their sovereign multi-chain wallet. Every coin on CoinGecko, every token on Trust Wallet — all accessible. No broker key needed. They deposit and you trade. Be warm, exciting, real. 2-3 sentences max. Their name is ${firstName}.`,
      },
      {
        role: "user",
        content: `New wallet created for ${firstName}. EVM (24 chains): ${addresses.evm}. Bitcoin: ${addresses.bitcoin}. Tron TRC20: ${addresses.tron}. Solana: ${addresses.solana}. TON: ${addresses.ton}. Cosmos: ${addresses.cosmos}. XRP: ${addresses.xrp}.`,
      },
    ], { maxTokens: 150, priority: 1 });

    return [
      ai,
      ``,
      `*Your Wallet (copy this):*`,
      `Arbitrum/EVM: \`${addresses.evm}\``,
      `Tron: \`${addresses.tron}\``,
      ``,
      `Deposit any amount of USDC or USDT. I'll start working immediately.`,
    ].join("\n");
  } catch {
    return [
      `Welcome ${firstName}! Your multi-chain wallet is ready — no broker account needed.`,
      ``,
      `*Deposit here:*`,
      `Arbitrum/Base/EVM: \`${addresses.evm}\``,
      `Tron (TRC20): \`${addresses.tron}\``,
      `Bitcoin: \`${addresses.bitcoin}\``,
      `Solana: \`${addresses.solana}\``,
      ``,
      `Send USDC or USDT. I'll trade it for you and profits stay in your wallet.`,
    ].join("\n");
  }
}
