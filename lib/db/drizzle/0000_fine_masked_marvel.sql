CREATE TYPE "public"."target_box_status" AS ENUM('active', 'completed', 'breaker_locked', 'trailing_locked', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('tron_usdt', 'bitcoin');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('pending', 'active', 'expired');--> statement-breakpoint
CREATE TYPE "public"."subscription_tier" AS ENUM('scout', 'operator', 'syndicate');--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"telegram_id" bigint NOT NULL,
	"username" text,
	"first_name" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"exchange_name" text DEFAULT 'bybit' NOT NULL,
	"bybit_api_key_enc" text,
	"bybit_api_secret_enc" text,
	"bybit_testnet" boolean DEFAULT true NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"locked_until" timestamp,
	"last_seen_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"eleven_labs_voice_id" text,
	"voice_replies_enabled" boolean DEFAULT false NOT NULL,
	"referral_code" text,
	"referred_by_user_id" integer,
	"referral_reward_granted" boolean DEFAULT false NOT NULL,
	"demo_mode" boolean DEFAULT true NOT NULL,
	"polymarket_auto_trade" boolean DEFAULT false NOT NULL,
	"demo_balance" numeric(18, 2) DEFAULT '10000' NOT NULL,
	"demo_exhausted_at" timestamp,
	"gmx_auto_trade" boolean DEFAULT false NOT NULL,
	"hyperliquid_auto_trade" boolean DEFAULT false NOT NULL,
	"kalshi_auto_trade" boolean DEFAULT false NOT NULL,
	"kalshi_email_enc" text,
	"kalshi_password_enc" text,
	"whatsapp_phone" text,
	"whatsapp_linked_at" timestamp,
	"wa_link_code" text,
	CONSTRAINT "users_telegram_id_unique" UNIQUE("telegram_id"),
	CONSTRAINT "users_referral_code_unique" UNIQUE("referral_code"),
	CONSTRAINT "users_wa_link_code_unique" UNIQUE("wa_link_code")
);
--> statement-breakpoint
CREATE TABLE "target_boxes" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"capital" numeric(18, 2) NOT NULL,
	"target_goal" numeric(18, 2) NOT NULL,
	"purpose" text NOT NULL,
	"deadline" timestamp NOT NULL,
	"symbol" text DEFAULT 'BTCUSDT' NOT NULL,
	"leverage_cap" integer DEFAULT 3 NOT NULL,
	"status" "target_box_status" DEFAULT 'active' NOT NULL,
	"realized_pnl" numeric(18, 2) DEFAULT '0' NOT NULL,
	"start_balance" numeric(18, 2),
	"day_start_balance" numeric(18, 2),
	"day_started_at" timestamp DEFAULT now(),
	"is_locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "trades" (
	"id" serial PRIMARY KEY NOT NULL,
	"target_box_id" integer NOT NULL,
	"symbol" text NOT NULL,
	"side" text NOT NULL,
	"qty" numeric(18, 8) NOT NULL,
	"leverage" integer NOT NULL,
	"entry_price" numeric(18, 8),
	"exit_price" numeric(18, 8),
	"pnl" numeric(18, 2),
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"closed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "risk_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"target_box_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"details" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"tron_address" text NOT NULL,
	"derivation_index" integer NOT NULL,
	"bitcoin_address" text,
	"preferred_method" "payment_method" DEFAULT 'tron_usdt' NOT NULL,
	"tier" "subscription_tier" DEFAULT 'operator' NOT NULL,
	"status" "subscription_status" DEFAULT 'pending' NOT NULL,
	"plan_price_usdt" numeric(18, 2) DEFAULT '15.00' NOT NULL,
	"last_tx_hash" text,
	"last_btc_tx_hash" text,
	"amount_paid_usdt" numeric(18, 2) DEFAULT '0' NOT NULL,
	"activated_at" timestamp,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "bot_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"custom_directives" text DEFAULT '' NOT NULL,
	"max_daily_drawdown_pct" numeric(5, 4) DEFAULT '0.10' NOT NULL,
	"base_max_leverage" integer DEFAULT 5 NOT NULL,
	"plan_price_usdt" numeric(18, 2) DEFAULT '15.00' NOT NULL,
	"subscription_days" integer DEFAULT 30 NOT NULL,
	"scout_price_usdt" numeric(18, 2) DEFAULT '9.00' NOT NULL,
	"scout_days" integer DEFAULT 30 NOT NULL,
	"scout_max_boxes" integer DEFAULT 1 NOT NULL,
	"operator_price_usdt" numeric(18, 2) DEFAULT '15.00' NOT NULL,
	"operator_days" integer DEFAULT 30 NOT NULL,
	"operator_max_boxes" integer DEFAULT 3 NOT NULL,
	"syndicate_price_usdt" numeric(18, 2) DEFAULT '39.00' NOT NULL,
	"syndicate_days" integer DEFAULT 30 NOT NULL,
	"syndicate_max_boxes" integer DEFAULT 10 NOT NULL,
	"last_spy_headline" text,
	"last_spy_alert_at" timestamp,
	"last_spy_message_hash" text,
	"last_alpha_report" text,
	"referral_reward_days" integer DEFAULT 7 NOT NULL,
	"autonomous_trading_enabled" boolean DEFAULT true NOT NULL,
	"polymarket_arbitrage_enabled" boolean DEFAULT false NOT NULL,
	"gmx_trading_enabled" boolean DEFAULT false NOT NULL,
	"hyperliquid_trading_enabled" boolean DEFAULT false NOT NULL,
	"kalshi_trading_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tool_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"summary" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_telegram_id" bigint NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"responded_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "autonomous_decisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"target_box_id" integer,
	"symbol" text NOT NULL,
	"action" text NOT NULL,
	"reason" text NOT NULL,
	"price" text,
	"qty" text,
	"outcome" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conversation_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ajike_memory" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"content" text NOT NULL,
	"memory_type" text DEFAULT 'fact' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "polymarket_wallets" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"derivation_index" integer NOT NULL,
	"address" text NOT NULL,
	"last_known_usdc_balance" numeric(18, 2),
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "polymarket_wallets_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "polymarket_wallets_derivation_index_unique" UNIQUE("derivation_index"),
	CONSTRAINT "polymarket_wallets_address_unique" UNIQUE("address")
);
--> statement-breakpoint
CREATE TABLE "demo_positions" (
	"id" serial PRIMARY KEY NOT NULL,
	"target_box_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"symbol" text NOT NULL,
	"side" text NOT NULL,
	"qty" numeric(18, 6) NOT NULL,
	"entry_price" numeric(18, 8) NOT NULL,
	"leverage" integer NOT NULL,
	"opened_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "demo_positions_target_box_id_unique" UNIQUE("target_box_id")
);
--> statement-breakpoint
CREATE TABLE "ai_code_proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"proposed_files" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_notes" text,
	"requested_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"reviewed_at" timestamp,
	"applied_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "price_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"symbol" text NOT NULL,
	"condition" text NOT NULL,
	"target" numeric(18, 8) NOT NULL,
	"triggered" boolean DEFAULT false NOT NULL,
	"channel" text DEFAULT 'telegram' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"triggered_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "copy_followers" (
	"id" serial PRIMARY KEY NOT NULL,
	"follower_id" integer NOT NULL,
	"leader_id" integer NOT NULL,
	"size_pct" numeric(5, 2) DEFAULT '100' NOT NULL,
	"max_loss_usdt" numeric(18, 2),
	"is_active" boolean DEFAULT true NOT NULL,
	"total_profit" numeric(18, 2) DEFAULT '0',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copy_leaders" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"display_name" text,
	"roi_pct" numeric(10, 4) DEFAULT '0',
	"win_rate" numeric(10, 4) DEFAULT '0',
	"followers_count" integer DEFAULT 0 NOT NULL,
	"total_trades" integer DEFAULT 0 NOT NULL,
	"cut_pct" numeric(5, 2) DEFAULT '10' NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strategies" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"conditions" jsonb NOT NULL,
	"action" text DEFAULT 'long' NOT NULL,
	"symbol" text NOT NULL,
	"leverage_cap" integer DEFAULT 3 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_triggered_at" timestamp,
	"total_triggers" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dca_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"symbol" text NOT NULL,
	"amount_usdc" numeric(18, 2) NOT NULL,
	"frequency" text NOT NULL,
	"next_run_at" timestamp NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"total_executions" integer DEFAULT 0 NOT NULL,
	"total_spent_usdc" numeric(18, 2) DEFAULT '0',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trade_journal" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"trade_id" integer,
	"notes" text,
	"emotion_rating" integer,
	"mistake_flag" text,
	"lesson_learned" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"title" text NOT NULL,
	"target_usdt" numeric(18, 2) NOT NULL,
	"current_usdt" numeric(18, 2) DEFAULT '0',
	"linked_box_id" integer,
	"emoji" text DEFAULT '🎯',
	"deadline" timestamp,
	"is_completed" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"label" text,
	"billing_cycle" text DEFAULT 'monthly' NOT NULL,
	"price_usdt" numeric(18, 2) DEFAULT '26.70' NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"expires_at" timestamp,
	"last_used_at" timestamp,
	"request_count" integer DEFAULT 0 NOT NULL,
	"rate_limit" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "whale_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"whale_id" integer NOT NULL,
	"tx_hash" text NOT NULL,
	"asset" text NOT NULL,
	"amount_usd" numeric(18, 2) NOT NULL,
	"direction" text NOT NULL,
	"from_address" text,
	"to_address" text,
	"chain" text NOT NULL,
	"detected_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "whale_movements_tx_hash_unique" UNIQUE("tx_hash")
);
--> statement-breakpoint
CREATE TABLE "whale_wallets" (
	"id" serial PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"label" text,
	"chain" text DEFAULT 'evm' NOT NULL,
	"tags" text[],
	"is_active" boolean DEFAULT true NOT NULL,
	"added_by_user_id" integer,
	"last_movement_at" timestamp,
	"total_tracked_movements" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "whale_wallets_address_unique" UNIQUE("address")
);
--> statement-breakpoint
CREATE TABLE "skill_proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_id" text NOT NULL,
	"name" text NOT NULL,
	"command" text NOT NULL,
	"domain" text NOT NULL,
	"description" text NOT NULL,
	"learned_from" text NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"admin_note" text,
	"approved_at" timestamp,
	"rejected_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "skill_proposals_proposal_id_unique" UNIQUE("proposal_id")
);
--> statement-breakpoint
CREATE TABLE "bot_error_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"command" text,
	"error_msg" text NOT NULL,
	"category" text,
	"resolved" text DEFAULT 'false',
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imessage_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"phone" text,
	"link_code" text,
	"linked_at" timestamp,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "imessage_links_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "imessage_links_link_code_unique" UNIQUE("link_code")
);
--> statement-breakpoint
CREATE TABLE "ajike_project_edits" (
	"id" serial PRIMARY KEY NOT NULL,
	"project_id" integer NOT NULL,
	"edited_by" text DEFAULT 'ajike' NOT NULL,
	"instruction" text,
	"file_path" text,
	"change_summary" text,
	"before_content" text,
	"after_content" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ajike_projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"category" text DEFAULT 'custom' NOT NULL,
	"type" text DEFAULT 'text' NOT NULL,
	"content" text,
	"files" jsonb,
	"tags" text,
	"starred" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "target_boxes" ADD CONSTRAINT "target_boxes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_target_box_id_target_boxes_id_fk" FOREIGN KEY ("target_box_id") REFERENCES "public"."target_boxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_events" ADD CONSTRAINT "risk_events_target_box_id_target_boxes_id_fk" FOREIGN KEY ("target_box_id") REFERENCES "public"."target_boxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_notes" ADD CONSTRAINT "saved_notes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autonomous_decisions" ADD CONSTRAINT "autonomous_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_history" ADD CONSTRAINT "conversation_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajike_memory" ADD CONSTRAINT "ajike_memory_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "polymarket_wallets" ADD CONSTRAINT "polymarket_wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_positions" ADD CONSTRAINT "demo_positions_target_box_id_target_boxes_id_fk" FOREIGN KEY ("target_box_id") REFERENCES "public"."target_boxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demo_positions" ADD CONSTRAINT "demo_positions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_alerts" ADD CONSTRAINT "price_alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_followers" ADD CONSTRAINT "copy_followers_follower_id_users_id_fk" FOREIGN KEY ("follower_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_followers" ADD CONSTRAINT "copy_followers_leader_id_copy_leaders_id_fk" FOREIGN KEY ("leader_id") REFERENCES "public"."copy_leaders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copy_leaders" ADD CONSTRAINT "copy_leaders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strategies" ADD CONSTRAINT "strategies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dca_orders" ADD CONSTRAINT "dca_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_journal" ADD CONSTRAINT "trade_journal_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_journal" ADD CONSTRAINT "trade_journal_trade_id_trades_id_fk" FOREIGN KEY ("trade_id") REFERENCES "public"."trades"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whale_movements" ADD CONSTRAINT "whale_movements_whale_id_whale_wallets_id_fk" FOREIGN KEY ("whale_id") REFERENCES "public"."whale_wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whale_wallets" ADD CONSTRAINT "whale_wallets_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bot_error_log" ADD CONSTRAINT "bot_error_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajike_project_edits" ADD CONSTRAINT "ajike_project_edits_project_id_ajike_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."ajike_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ajike_projects" ADD CONSTRAINT "ajike_projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;