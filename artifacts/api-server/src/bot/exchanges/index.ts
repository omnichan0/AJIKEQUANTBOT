import { bybitExchangeClient } from "./bybit";
import { makeCcxtExchangeClient } from "./ccxtAdapter";
import { SUPPORTED_EXCHANGES, isSupportedExchange, type ExchangeClient } from "./types";

export { SUPPORTED_EXCHANGES, isSupportedExchange };
export type { ExchangeClient, ExchangeCreds, PublicCandle, OpenPosition, SupportedExchange } from "./types";

const ccxtClients = new Map<string, ExchangeClient>();

/** Returns the exchange client for a given exchange name, defaulting to Bybit. */
export function getExchangeClient(exchangeName: string | null | undefined): ExchangeClient {
  const name = (exchangeName || "bybit").toLowerCase();
  if (name === "bybit") return bybitExchangeClient;

  if (!isSupportedExchange(name)) {
    throw new Error(`Unsupported exchange "${name}". Supported: ${SUPPORTED_EXCHANGES.join(", ")}`);
  }

  let client = ccxtClients.get(name);
  if (!client) {
    client = makeCcxtExchangeClient(name);
    ccxtClients.set(name, client);
  }
  return client;
}
