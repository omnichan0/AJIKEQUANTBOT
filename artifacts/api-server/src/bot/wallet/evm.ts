/**
 * EVM wallet operations — all derivation goes through userWallet.ts.
 *
 * This file keeps Polygon-specific operations (USDC balance, USDC withdrawal)
 * that Polymarket uses. The address derivation itself is in getUserMultiWallet().
 */
import { JsonRpcProvider, Contract, Wallet, parseUnits, formatUnits } from "ethers";
import { getUserMultiWallet, type UserMultiWallet } from "./userWallet";


const POLYGON_RPC_URL = "https://polygon-rpc.com";
const USDC_POLYGON_ADDRESS = "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359";
const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
];

/** Re-export the unified wallet type for callers that only import from here */
export type EvmWallet = Pick<UserMultiWallet, "derivationIndex"> & { address: string; privateKey: string };

/**
 * Derive a user's EVM wallet — valid on Polygon (and every other EVM chain).
 * The derivation path and key material come from userWallet.ts.
 */
export function deriveUserPolygonWallet(derivationIndex: number): { address: string; privateKey: string } {
  const w = getUserMultiWallet(derivationIndex);
  return { address: w.evm.address, privateKey: w.privateKeyHex };
}

function getProvider(): JsonRpcProvider {
  return new JsonRpcProvider(POLYGON_RPC_URL);
}

/** USDC (Polygon) balance for a deposit address. No private key needed. */
export async function getUsdcBalance(address: string): Promise<number> {
  const provider = getProvider();
  const usdc = new Contract(USDC_POLYGON_ADDRESS, ERC20_ABI, provider);
  const [raw, decimals] = await Promise.all([
    usdc["balanceOf"]!(address) as Promise<bigint>,
    usdc["decimals"]!() as Promise<bigint>,
  ]);
  return Number(formatUnits(raw, decimals));
}

/**
 * Send USDC out of a user's derived Polygon wallet.
 * Key is derived fresh, used once for signing, then dropped.
 */
export async function withdrawUsdc(
  derivationIndex: number,
  toAddress: string,
  amount: number,
): Promise<{ txHash: string }> {
  if (amount <= 0) throw new Error("Withdrawal amount must be positive.");
  const { privateKey } = deriveUserPolygonWallet(derivationIndex);
  const provider = getProvider();
  const signer = new Wallet(privateKey, provider);
  try {
    const usdc = new Contract(USDC_POLYGON_ADDRESS, ERC20_ABI, signer);
    const decimals = (await usdc["decimals"]!()) as bigint;
    const tx = await usdc["transfer"]!(toAddress, parseUnits(amount.toFixed(6), decimals));
    const receipt = await tx.wait();
    return { txHash: receipt?.hash ?? tx.hash };
  } finally {
    // JS cannot zero a string from memory, but drop signer reference immediately.
  }
}
