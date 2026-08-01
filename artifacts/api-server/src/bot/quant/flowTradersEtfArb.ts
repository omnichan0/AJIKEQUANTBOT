/**
 * FLOW TRADERS INTRADAY ETF ARB (Netherlands — Quant Hunt #23)
 * Flow Traders — world's largest ETP liquidity provider.
 * 
 * Core: Intraday ETF creation/redemption with liquidity mismatch exploitation.
 * Unlike Jane Street (who hold to NAV convergence), Flow Traders:
 * - Provide continuous two-sided quotes on ETFs across exchanges
 * - Hedge with underlying basket in real-time
 * - Capture spread between ETF quote and NAV continuously
 * - Exploit cross-listing arbitrage (same ETF on multiple exchanges)
 * 
 * Formula: profit_per_share = max(ask - NAV, NAV - bid) - hedge_cost - fee
 * Continuous quoting with dynamic spread based on NAV tracking error
 */
import { logger } from "../../lib/logger";

export interface FlowTradersSignal {
  etfSymbol: string;
  direction: "LONG" | "SHORT" | "FLAT";
  strength: number;
  bidQuote: number;
  askQuote: number;
  navEstimate: number;
  trackingError: number;
  crossListingSpread: number;
  hedgeCostBps: number;
  expectedCaptureBps: number;
  ts: number;
}

export function computeFlowTradersArb(
  etfSymbol: string,
  navEstimate: number,
  etfPrices: number[],     // ETF prices across multiple exchanges (sorted)
      // volume at each exchange
  hedgeCostBps: number = 8,
): FlowTradersSignal {
  if (etfPrices.length === 0 || navEstimate <= 0) {
    return { etfSymbol, direction: "FLAT", strength: 0, bidQuote: 0, askQuote: 0,
      navEstimate, trackingError: 0, crossListingSpread: 0, hedgeCostBps, expectedCaptureBps: 0, ts: Date.now() };
  }

  // Dynamic spread based on tracking error (higher error = wider spread)
  const trackingError = Math.max(...etfPrices.map(p => Math.abs(p - navEstimate) / navEstimate));
  const dynamicSpread = 2 + trackingError * 10000 * 2; // bps

  // Quote around NAV with dynamic spread
  const bidQuote = navEstimate * (1 - dynamicSpread / 2 / 10000);
  const askQuote = navEstimate * (1 + dynamicSpread / 2 / 10000);

  // Cross-listing arbitrage: buy cheapest exchange, sell most expensive
  const minPrice = Math.min(...etfPrices);
  const maxPrice = Math.max(...etfPrices);
  const crossListingSpread = maxPrice > 0 ? (maxPrice - minPrice) / maxPrice * 10000 : 0;

  // Expected capture: spread - hedge cost - fee
  const expectedCaptureBps = dynamicSpread / 2 - hedgeCostBps;

  // Direction: lean toward buying the cheaper listing
  const direction: "LONG" | "SHORT" | "FLAT" =
    crossListingSpread > 15 ? "LONG" : "FLAT";
  const strength = Math.min(1, Math.max(crossListingSpread, expectedCaptureBps) / 50);

  logger.debug({ etfSymbol, navEstimate, trackingError, crossListingSpread, expectedCaptureBps }, "[flowTraders] signal");
  return {
    etfSymbol, direction, strength, bidQuote, askQuote,
    navEstimate, trackingError, crossListingSpread, hedgeCostBps,
    expectedCaptureBps, ts: Date.now(),
  };
}
