import { pgTable, text, serial, integer, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

// Admin-curated whale wallet watchlist — unlimited wallets, all assets
export const whaleWalletsTable = pgTable("whale_wallets", {
  id: serial("id").primaryKey(),
  address: text("address").notNull().unique(),
  label: text("label"),                             // e.g. "Binance Cold Wallet 3"
  chain: text("chain").notNull().default("evm"),    // evm | tron | bitcoin | solana
  tags: text("tags").array(),                        // ["whale","exchange","miner"]
  isActive: boolean("is_active").notNull().default(true),
  addedByUserId: integer("added_by_user_id").references(() => usersTable.id),
  lastMovementAt: timestamp("last_movement_at"),
  totalTrackedMovements: integer("total_tracked_movements").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const whaleMovementsTable = pgTable("whale_movements", {
  id: serial("id").primaryKey(),
  whaleId: integer("whale_id").notNull().references(() => whaleWalletsTable.id, { onDelete: "cascade" }),
  txHash: text("tx_hash").notNull().unique(),
  asset: text("asset").notNull(),                   // BTC, ETH, USDT, SOL — all assets
  amountUsd: numeric("amount_usd", { precision: 18, scale: 2 }).notNull(),
  direction: text("direction").notNull(),            // "in" | "out"
  fromAddress: text("from_address"),
  toAddress: text("to_address"),
  chain: text("chain").notNull(),
  detectedAt: timestamp("detected_at").notNull().defaultNow(),
});
