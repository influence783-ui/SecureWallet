CREATE TABLE usdt_accounts (
  user_id INTEGER PRIMARY KEY,
  available_micro INTEGER NOT NULL DEFAULT 0,
  escrow_micro INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE payment_methods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  bank_name TEXT NOT NULL DEFAULT '',
  account_title TEXT NOT NULL,
  account_number TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE p2p_ads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  side TEXT NOT NULL,
  price_paisa INTEGER NOT NULL,
  total_micro INTEGER NOT NULL,
  remaining_micro INTEGER NOT NULL,
  min_paisa INTEGER NOT NULL,
  max_paisa INTEGER NOT NULL,
  payment_method_ids TEXT NOT NULL DEFAULT '[]',
  terms TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE p2p_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL,
  ad_id INTEGER NOT NULL,
  buyer_id INTEGER NOT NULL,
  seller_id INTEGER NOT NULL,
  amount_micro INTEGER NOT NULL,
  price_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL,
  payment_method TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending_payment',
  pay_reference TEXT NOT NULL DEFAULT '',
  dispute_reason TEXT NOT NULL DEFAULT '',
  buyer_rating INTEGER,
  seller_rating INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE p2p_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE usdt_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  amount_micro INTEGER NOT NULL,
  network TEXT NOT NULL,
  tx_hash TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT NOT NULL DEFAULT '',
  decided_by INTEGER,
  created_at INTEGER NOT NULL
);
