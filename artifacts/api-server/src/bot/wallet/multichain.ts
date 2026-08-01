/**
 * Multi-chain EVM wallet module — all derivation via userWallet.ts.
 *
 * The same private key (derived once per user) works on every EVM chain.
 * Only the RPC endpoint and USDC contract address change per chain.
 *
 * SECURITY: private keys are derived in-memory, used for a single signing
 * operation, and then dropped. Never log, persist, or send to any client.
 */

import { JsonRpcProvider, Contract, formatUnits } from "ethers";
import { getUserMultiWallet } from "./userWallet";
import { logger } from "../../lib/logger";

export type SupportedChain = "arbitrum" | "base" | "optimism" | "avalanche" | "polygon";

const CHAIN_RPC: Record<SupportedChain, string> = {
  arbitrum:  "https://arb1.arbitrum.io/rpc",
  base:      "https://mainnet.base.org",
  optimism:  "https://mainnet.optimism.io",
  avalanche: "https://api.avax.network/ext/bc/C/rpc",
  polygon:   "https://polygon-rpc.com",
};

export const USDC_ADDRESS: Record<SupportedChain, string> = {
  arbitrum:  "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
  base:      "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  optimism:  "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
  avalanche: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E",
  polygon:   "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
};

export const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function decimals() view returns (uint8)",
];

export interface ChainWallet {
  evm?: string;
  tron?: string;
  mnemonic?: string;
  subscriptions?: any[];
  address: string;
  privateKey: string;
  chain: SupportedChain;
}

export function getProvider(chain: SupportedChain): JsonRpcProvider {
  return new JsonRpcProvider(CHAIN_RPC[chain]);
}

/**
 * Derive an EVM wallet for a user on any supported chain.
 * The address is the same on all EVM chains — only `chain` contextualises which
 * network you intend to send transactions on.
 */
export function deriveWallet(derivationIndex: number, chain: SupportedChain = "arbitrum"): ChainWallet {
  try {
    const w = getUserMultiWallet(derivationIndex);
    return { address: w.evm.address, privateKey: w.privateKeyHex, chain };
  } catch (err) {
    logger.error({ err, derivationIndex, chain }, "[Multichain] Wallet derivation failed");
    throw err;
  }
}

/** USDC balance on any supported chain. No private key needed. */
export async function getUsdcBalance(address: string, chain: SupportedChain): Promise<number> {
  const provider = getProvider(chain);
  const usdc = new Contract(USDC_ADDRESS[chain], ERC20_ABI, provider);
  const [raw, decimals] = await Promise.all([
    usdc["balanceOf"]!(address) as Promise<bigint>,
    usdc["decimals"]!() as Promise<bigint>,
  ]);
  return Number(formatUnits(raw, decimals));
}

/** Native token balance (ETH / AVAX / POL). */
export async function getNativeBalance(address: string, chain: SupportedChain): Promise<number> {
  const provider = getProvider(chain);
  const raw = await provider.getBalance(address);
  return Number(formatUnits(raw, 18));
}
