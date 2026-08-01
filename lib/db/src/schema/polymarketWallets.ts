import { pgTable, serial, integer, text, timestamp, numeric } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * One deterministic Polygon wallet per user, derived on demand from the master mnemonic
 * at `m/44'/60'/0'/0/{derivationIndex}`. The private key is NEVER stored — only the
 * derivation index and resulting public address are persisted here.
 */
export const polymarketWalletsTable = pgTable("polymarket_wallets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" })
    .unique(),
  derivationIndex: integer("derivation_index").notNull().unique(),
  address: text("address").notNull().unique(),
  // Cached ledger snapshot — the source of truth is always the on-chain/CLOB balance;
  // this is only a display cache refreshed by the sweep job.
  lastKnownUsdcBalance: numeric("last_known_usdc_balance", { precision: 18, scale: 2 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type PolymarketWallet = typeof polymarketWalletsTable.$inferSelect;
