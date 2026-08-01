/**
 * Bitcoin wallet operations — address derivation via userWallet.ts.
 *
 * getUserMultiWallet() derives the P2WPKH (native SegWit bc1...) address from
 * the user's root private key. This file provides Bitcoin-specific on-chain queries.
 */
import { getUserMultiWallet } from "./userWallet";
import { logger } from "../../lib/logger";

export interface BitcoinDeposit {
  address: string;
}

/** Derive a user's Bitcoin native SegWit address (bc1...). */
export function deriveBitcoinAddress(derivationIndex: number): BitcoinDeposit {
  const w = getUserMultiWallet(derivationIndex);
  return { address: w.bitcoin.address };
}

// ── On-chain queries ──────────────────────────────────────────────────────────

interface BlockstreamTx {
  txid: string;
  status: { confirmed: boolean };
  vout: { scriptpubkey_address?: string; value: number }[];
}

/** Incoming BTC transactions for a Bitcoin address. No private key needed. */
export async function getIncomingBtcTransfers(
  address: string,
): Promise<{ txHash: string; amountBtc: number; confirmed: boolean }[]> {
  const url = `https://blockstream.info/api/address/${address}/txs`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      logger.warn({ status: res.status }, "[Bitcoin] Blockstream request failed");
      return [];
    }
    const txs = (await res.json()) as BlockstreamTx[];
    const results: { txHash: string; amountBtc: number; confirmed: boolean }[] = [];
    for (const tx of txs) {
      const received = tx.vout
        .filter((v) => v.scriptpubkey_address === address)
        .reduce((sum, v) => sum + v.value, 0);
      if (received > 0) {
        results.push({ txHash: tx.txid, amountBtc: received / 1e8, confirmed: tx.status.confirmed });
      }
    }
    return results;
  } catch (err) {
    logger.error({ err }, "[Bitcoin] Blockstream fetch errored");
    return [];
  }
}

/** On-chain BTC balance for an address via Blockstream API. */
export async function getBitcoinBalance(address: string): Promise<number> {
  const url = `https://blockstream.info/api/address/${address}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return 0;
    const data = (await res.json()) as {
      chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
    };
    const funded = data.chain_stats?.funded_txo_sum ?? 0;
    const spent  = data.chain_stats?.spent_txo_sum  ?? 0;
    return (funded - spent) / 1e8; // satoshis → BTC
  } catch (err) {
    logger.warn({ err, address }, "[Bitcoin] Balance fetch failed");
    return 0;
  }
}

/** Current BTC/USD price from Yahoo Finance (no API key). */
export async function getBtcUsdPrice(): Promise<number | null> {
  try {
    const res = await fetch(
      "https://query1.finance.yahoo.com/v8/finance/chart/BTC-USD?range=1d&interval=1m",
      { headers: { "User-Agent": "Mozilla/5.0" } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      chart?: { result?: { meta?: { regularMarketPrice?: number } }[] };
    };
    return data.chart?.result?.[0]?.meta?.regularMarketPrice ?? null;
  } catch (err) {
    logger.warn({ err }, "[Bitcoin] BTC price fetch failed");
    return null;
  }
}
