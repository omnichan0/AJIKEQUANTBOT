/**
 * Tron wallet operations — address derivation via userWallet.ts.
 *
 * Tron uses the same secp256k1 curve as Ethereum. The private key is identical —
 * only the address encoding differs (base58check with 0x41 network prefix).
 * getUserMultiWallet() handles the unified derivation and encoding.
 *
 * For Tron swaps and DeFi interactions, the private key is available via
 * getUserMultiWallet(index).privateKeyHex — strip the "0x" prefix before passing
 * to TronWeb or SunSwap.
 */

import { getUserMultiWallet } from "./userWallet";
import { logger } from "../../lib/logger";

const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

export interface TronDeposit {
  address: string;
}

export interface TronWallet {
  address: string;
  /** secp256k1 private key WITHOUT "0x" prefix — what TronWeb/SunSwap expects */
  privateKeyRaw: string;
}

/**
 * Derive a user's Tron wallet.
 *
 * For display/deposit: only use `.address`.
 * For signing/swaps: use `.privateKeyRaw` — treat it as a secret, discard after use.
 */
export function deriveTronWallet(derivationIndex: number): TronWallet {
  const w = getUserMultiWallet(derivationIndex);
  return {
    address:       w.tron.address,
    privateKeyRaw: w.privateKeyHex.slice(2), // TronWeb wants raw hex without 0x
  };
}

/** Legacy alias — returns address only (safe for storage/display). */
export function deriveTronAddress(derivationIndex: number): TronDeposit {
  return { address: deriveTronWallet(derivationIndex).address };
}

// ── On-chain queries ──────────────────────────────────────────────────────────

interface Trc20Transfer {
  transaction_id: string;
  token_info: { address: string; decimals: number };
  from: string;
  to: string;
  value: string;
}

/** Incoming USDT-TRC20 deposits for a Tron address (no private key needed). */
export async function getIncomingUsdtTransfers(
  address: string,
): Promise<{ txHash: string; amount: number }[]> {
  const url = `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?limit=20&contract_address=${USDT_TRC20_CONTRACT}&only_to=true`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      logger.warn({ status: res.status }, "[Tron] TronGrid request failed");
      return [];
    }
    const data = (await res.json()) as { data?: Trc20Transfer[] };
    return (data.data ?? []).map((t) => ({
      txHash: t.transaction_id,
      amount: Number(t.value) / 10 ** (t.token_info?.decimals ?? 6),
    }));
  } catch (err) {
    logger.error({ err }, "[Tron] TronGrid fetch errored");
    return [];
  }
}

/**
 * Get the USDT-TRC20 balance for a Tron address.
 * Uses TronGrid public API — no private key needed.
 */
export async function getTronUsdtBalance(address: string): Promise<number> {
  const url = `https://api.trongrid.io/v1/accounts/${address}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return 0;
    const data = (await res.json()) as {
      data?: Array<{ trc20?: Array<Record<string, string>> }>;
    };
    const tokens = data.data?.[0]?.trc20 ?? [];
    for (const token of tokens) {
      const val = token[USDT_TRC20_CONTRACT];
      if (val !== undefined) return Number(val) / 1e6;
    }
    return 0;
  } catch {
    return 0;
  }
}
