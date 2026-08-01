/**
 * Thin wrapper around @polymarket/clob-client for placing lagging-market sweep orders
 * on behalf of a user's derived Polygon wallet.
 *
 * This module never executes anything on its own — every call here is gated by the
 * `polymarketArbitrageEnabled` admin kill switch (checked by the caller) because it can
 * move real user funds. Treat every export here as "dangerous, opt-in only".
 */
import { ClobClient } from "@polymarket/clob-client";
import { Wallet } from "ethers";
import { logger } from "../../lib/logger";

const POLYMARKET_HOST = "https://clob.polymarket.com";
const POLYGON_CHAIN_ID = 137;

export interface SweepOrderResult {
  orderId: string;
  status: string;
}

/**
 * Places a single limit/market sweep order for a user against a mispriced Polymarket
 * contract. `privateKey` must be held only in memory for the duration of this call —
 * callers must derive it fresh from the master mnemonic and never persist it.
 */
export async function placeSweepOrder(params: {
  privateKey: string;
  tokenId: string;
  side: "BUY" | "SELL";
  price: number;
  sizeUsdc: number;
}): Promise<SweepOrderResult> {
  const signer = new Wallet(params.privateKey);
  // @polymarket/clob-client's TS types target an older ethers/viem signer shape; the ethers v6
  // Wallet is functionally compatible (same signMessage/getAddress surface) but needs a cast.
  const client = new ClobClient(POLYMARKET_HOST, POLYGON_CHAIN_ID, signer as never);

  try {
    const order = await client.createOrder({
      tokenID: params.tokenId,
      price: params.price,
      side: params.side,
      size: params.sizeUsdc,
    } as never);
    const resp = await client.postOrder(order as never);
    return { orderId: (resp as { orderID?: string }).orderID ?? "unknown", status: "submitted" };
  } catch (err) {
    logger.error({ err, tokenId: params.tokenId }, "Polymarket sweep order failed");
    throw err;
  }
}

export function bidOnSignal(..._args: unknown[]): unknown { return null; }
