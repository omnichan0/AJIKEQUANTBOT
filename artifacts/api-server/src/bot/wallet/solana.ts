/**
 * Solana balance queries via public mainnet RPC.
 * No private key needed here — the address is a base58 ed25519 public key.
 */
import { logger } from "../../lib/logger";

const SOLANA_RPC = "https://api.mainnet-beta.solana.com";

/** SOL balance in lamports from on-chain getBalance. */
export async function getSolanaBalance(address: string): Promise<number> {
  try {
    const res = await fetch(SOLANA_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [address] }),
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { result?: { value?: number } };
    const lamports = data.result?.value ?? 0;
    return lamports / 1e9; // lamports → SOL
  } catch (err) {
    logger.warn({ err, address }, "[Solana] getBalance failed");
    return 0;
  }
}

/** SOL/USD price via CoinGecko public API (no key). */
export async function getSolUsdPrice(): Promise<number | null> {
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
    if (!res.ok) return null;
    const data = (await res.json()) as { solana?: { usd?: number } };
    return data.solana?.usd ?? null;
  } catch {
    return null;
  }
}
