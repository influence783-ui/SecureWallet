DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT NOT NULL, email TEXT NOT NULL, pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active', wallet_id TEXT NOT NULL, wallet_frozen INTEGER NOT NULL DEFAULT 0, freeze_reason TEXT, pin_hash TEXT, pin_salt TEXT, totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, recovery_hash TEXT NOT NULL, recovery_salt TEXT NOT NULL, failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, email_verified INTEGER NOT NULL DEFAULT 0, prefs TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL, last_login_at INTEGER);
--> statement-breakpoint
CREATE UNIQUE INDEX users_email_idx ON users(email);
--> statement-breakpoint
CREATE UNIQUE INDEX users_username_idx ON users(username);
--> statement-breakpoint
CREATE UNIQUE INDEX users_wallet_idx ON users(wallet_id);
--> statement-breakpoint
CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, tx_ref TEXT NOT NULL, account_key TEXT NOT NULL, user_id INTEGER, amount_paisa INTEGER NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, user_id INTEGER NOT NULL, counterparty_id INTEGER, counterparty_label TEXT NOT NULL DEFAULT '', type TEXT NOT NULL, asset TEXT NOT NULL DEFAULT 'PKR', network TEXT NOT NULL DEFAULT 'SecureWallet', amount_text TEXT NOT NULL DEFAULT '', amount_paisa INTEGER, fee_paisa INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'confirmed', note TEXT NOT NULL DEFAULT '', hash TEXT, idempotency_key TEXT, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX tx_ref_idx ON transactions(ref);
--> statement-breakpoint
CREATE UNIQUE INDEX tx_idem_idx ON transactions(idempotency_key);
--> statement-breakpoint
CREATE TABLE connected_wallets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, network_key TEXT NOT NULL, address TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE favorites (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_key TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'info', is_read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE security_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE money_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL, amount_paisa INTEGER NOT NULL, method TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', admin_note TEXT NOT NULL DEFAULT '', decided_by INTEGER, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE price_cache (coin_id TEXT PRIMARY KEY, price_usd REAL NOT NULL, change_24h REAL, market_cap REAL, as_of TEXT NOT NULL, fetched_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE chart_cache (id INTEGER PRIMARY KEY AUTOINCREMENT, coin_id TEXT NOT NULL, days INTEGER NOT NULL, points_json TEXT NOT NULL, fetched_at INTEGER NOT NULL);
