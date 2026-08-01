import { logger } from "../../lib/logger";

function baseUrl(): string {
  const env = process.env["OANDA_ENV"] === "live" ? "api-fxtrade.oanda.com" : "api-fxpractice.oanda.com";
  return `https://${env}`;
}

function headers(): Record<string, string> | null {
  const apiKey = process.env["OANDA_API_KEY"];
  if (!apiKey) return null;
  return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
}

export interface OandaPricing {
  instrument: string;
  bid: number;
  ask: number;
  spread: number;
}

export async function isOandaConfigured(): Promise<boolean> {
  return !!process.env["OANDA_API_KEY"] && !!process.env["OANDA_ACCOUNT_ID"];
}

export async function getOandaPricing(instruments: string[]): Promise<OandaPricing[]> {
  const h = headers();
  const accountId = process.env["OANDA_ACCOUNT_ID"];
  if (!h || !accountId) {
    logger.warn("OANDA_API_KEY/OANDA_ACCOUNT_ID not set, skipping live Oanda pricing");
    return [];
  }
  try {
    const res = await fetch(
      `${baseUrl()}/v3/accounts/${accountId}/pricing?instruments=${instruments.join(",")}`,
      { headers: h },
    );
    if (!res.ok) {
      logger.warn({ status: res.status }, "Oanda pricing request failed");
      return [];
    }
    const data = (await res.json()) as {
      prices?: { instrument: string; bids: { price: string }[]; asks: { price: string }[] }[];
    };
    return (data.prices ?? []).map((p) => {
      const bid = Number(p.bids[0]?.price ?? 0);
      const ask = Number(p.asks[0]?.price ?? 0);
      return { instrument: p.instrument, bid, ask, spread: ask - bid };
    });
  } catch (err) {
    logger.error({ err }, "Oanda pricing fetch errored");
    return [];
  }
}

export async function getOandaAccountSummary(): Promise<{ balance: number; nav: number; currency: string } | null> {
  const h = headers();
  const accountId = process.env["OANDA_ACCOUNT_ID"];
  if (!h || !accountId) return null;
  try {
    const res = await fetch(`${baseUrl()}/v3/accounts/${accountId}/summary`, { headers: h });
    if (!res.ok) {
      logger.warn({ status: res.status }, "Oanda account summary request failed");
      return null;
    }
    const data = (await res.json()) as {
      account?: { balance: string; NAV: string; currency: string };
    };
    if (!data.account) return null;
    return {
      balance: Number(data.account.balance),
      nav: Number(data.account.NAV),
      currency: data.account.currency,
    };
  } catch (err) {
    logger.error({ err }, "Oanda account summary fetch errored");
    return null;
  }
}
