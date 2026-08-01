/**
 * Unified multi-chain user wallet — the single source of truth for all key derivation.
 *
 * Architecture:
 *   Master Mnemonic
 *     └─ m/44'/60'/0'/0/{userId}   ← ONE derivation per user (Ethereum coin-type BIP44)
 *           └─ secp256k1 private key  (32 bytes, held in memory only)
 *                 ├─ EVM       → same key works on all EVM chains (Arbitrum/Base/Optimism/Avalanche/Polygon)
 *                 ├─ Tron      → same secp256k1 key, Tron base58check address encoding
 *                 ├─ Bitcoin   → P2WPKH (native SegWit bc1...) from compressed pubkey
 *                 └─ Solana    → sha256(privKey) → ed25519 seed → base58 pubkey
 *
 * Why one derivation path?
 *   Each user has ONE identity key that spans all chains. Users can export their key and
 *   use it directly across wallets (MetaMask for EVM, TronLink for Tron, etc.) without
 *   needing separate backups per chain. The master mnemonic remains a single secret.
 *
 * SECURITY:
 *   - Private keys are derived on-demand, used for ONE signing operation, then dropped.
 *   - Never log, persist to DB, cache to disk, or transmit to any client.
 *   - The public address (only) is safe to store and display.
 */

import { HDNodeWallet, Mnemonic, Wallet } from "ethers";
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import * as btc from "@scure/btc-signer";
import { ed25519 } from "@noble/curves/ed25519.js";
import { createHash } from "node:crypto";
import { logger } from "../../lib/logger";

// ── Base58 encoder (for Tron and Solana addresses) ────────────────────────────

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex") || "00");
  const chars: string[] = [];
  while (n > 0n) { chars.unshift(B58[Number(n % 58n)]!); n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; chars.unshift("1"); }
  return chars.join("");
}

// ── Chain address converters ──────────────────────────────────────────────────

/**
 * Derive Tron T... address from an EVM 0x... address.
 * Tron and Ethereum share the same secp256k1 curve — only the address encoding differs.
 * Tron address = base58check( 0x41 ‖ ethAddrBytes ‖ sha256(sha256(…))[0:4] )
 */
function evmToTronAddress(evmAddress: string): string {
  const payload = Buffer.from("41" + evmAddress.toLowerCase().slice(2), "hex"); // 21 bytes
  const h1 = createHash("sha256").update(payload).digest();
  const h2 = createHash("sha256").update(h1).digest();
  return base58Encode(Buffer.concat([payload, h2.subarray(0, 4)]));
}

/**
 * Derive Solana address from the secp256k1 private key bytes.
 * sha256(privKey) → 32-byte ed25519 seed → compressed pubkey → base58 Solana address.
 * This is a deterministic derivation unique per user — no mnemonic re-expansion needed.
 */
function privKeyToSolanaAddress(privKeyBytes: Uint8Array): string {
  const seed = createHash("sha256").update(privKeyBytes).digest(); // 32 bytes
  const pubKey = ed25519.getPublicKey(seed);                       // 32 bytes
  return base58Encode(pubKey);
}

// ── Core types ────────────────────────────────────────────────────────────────

export interface UserMultiWallet {
  /** secp256k1 private key hex ("0x{64}") — NEVER log, persist, or send to client */
  privateKeyHex: string;
  derivationIndex: number;
  evm:     { address: string };  // 0x...  — valid on every EVM chain
  tron:    { address: string };  // T...
  bitcoin: { address: string };  // bc1... (native SegWit P2WPKH)
  solana:  { address: string };  // base58 compressed ed25519 pubkey
}

/** Just addresses — safe to store or display. No private key material. */
export interface UserAddressBook {
  derivationIndex: number;
  evm:     string;
  tron:    string;
  bitcoin: string;
  solana:  string;
}

// ── Derivation helpers ────────────────────────────────────────────────────────

function getMnemonic(): string {
  const m = process.env["MASTER_MNEMONIC"] ?? process.env["TRON_MASTER_MNEMONIC"];
  if (!m) throw new Error("MASTER_MNEMONIC env var is required for wallet derivation.");
  return m;
}

/** Derive the user's root private key (never cached — always derived fresh). */
export function deriveUserRootKey(derivationIndex: number): string {
  const path = `m/44'/60'/0'/0/${derivationIndex}`;
  const node = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(getMnemonic()), path);
  return node.privateKey; // "0x{64 hex chars}"
}

/**
 * Derive the full multi-chain wallet for a user.
 *
 * Call this function → sign → discard. Never hold the result in a long-lived variable.
 * The caller is responsible for zeroing references after the signing operation completes.
 */
export function getUserMultiWallet(derivationIndex: number): UserMultiWallet {
  try {
    const mnemonic   = getMnemonic();
    const path       = `m/44'/60'/0'/0/${derivationIndex}`;

    // Primary: ethers HDNodeWallet — fastest, gives us address + privKey directly
    const ethNode      = HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(mnemonic), path);
    const privateKeyHex = ethNode.privateKey;                   // "0x{64hex}"
    const privBytes     = Buffer.from(privateKeyHex.slice(2), "hex");

    // EVM: same private key works on every EVM chain — only the RPC differs
    const evmAddress = ethNode.address;

    // Tron: same secp256k1 key, Tron-specific address encoding
    const tronAddress = evmToTronAddress(evmAddress);

    // Bitcoin: use @scure/bip32 to get the compressed pubkey at the same path
    // (ethers node.publicKey is uncompressed 65 bytes; @scure gives 33-byte compressed)
    const seed    = mnemonicToSeedSync(mnemonic);
    const hdKey   = HDKey.fromMasterSeed(seed).derive(path);
    if (!hdKey.publicKey) throw new Error("Bitcoin pubkey derivation failed");
    const btcAddress = btc.p2wpkh(hdKey.publicKey, btc.NETWORK).address!;

    // Solana: deterministic ed25519 pubkey from sha256 of secp256k1 private key
    const solAddress = privKeyToSolanaAddress(privBytes);

    return {
      privateKeyHex,
      derivationIndex,
      evm:     { address: evmAddress },
      tron:    { address: tronAddress },
      bitcoin: { address: btcAddress },
      solana:  { address: solAddress },
    };
  } catch (err) {
    logger.error({ err, derivationIndex }, "[UserWallet] Derivation failed");
    throw err;
  }
}

/**
 * Derive only addresses (no private key) — safe to use in display/storage contexts.
 */
export function getUserAddressBook(derivationIndex: number): UserAddressBook {
  const w = getUserMultiWallet(derivationIndex);
  return {
    derivationIndex,
    evm:     w.evm.address,
    tron:    w.tron.address,
    bitcoin: w.bitcoin.address,
    solana:  w.solana.address,
  };
}

/**
 * Get an ethers Wallet signer from a derivation index — for EVM transaction signing.
 * Construct → sign → let this reference go out of scope.
 */
export function getUserEvmSigner(derivationIndex: number, provider?: ConstructorParameters<typeof Wallet>[1]): Wallet {
  const { privateKeyHex } = getUserMultiWallet(derivationIndex);
  return new Wallet(privateKeyHex, provider);
}
