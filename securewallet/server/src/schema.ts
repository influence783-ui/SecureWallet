import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) =>
  integer(name, { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date());

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  username: text("username").notNull(),
  email: text("email").notNull(),
  passHash: text("pass_hash").notNull(),
  passSalt: text("pass_salt").notNull(),
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
  walletId: text("wallet_id").notNull(),
  walletFrozen: integer("wallet_frozen").notNull().default(0),
  freezeReason: text("freeze_reason"),
  pinHash: text("pin_hash"),
  pinSalt: text("pin_salt"),
  totpSecret: text("totp_secret"),
  totpEnabled: integer("totp_enabled").notNull().default(0),
  recoveryHash: text("recovery_hash").notNull(),
  recoverySalt: text("recovery_salt").notNull(),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  emailVerified: integer("email_verified").notNull().default(0),
  country: text("country").notNull().default("PK"),
  phone: text("phone").notNull().default(""),
  prefs: text("prefs").notNull().default("{}"),
  createdAt: ts("created_at"),
  lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  device: text("device").notNull().default(""),
  createdAt: ts("created_at"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  revoked: integer("revoked").notNull().default(0),
});

// Double-entry ledger. amount_paisa is signed integer paisa (PKR x100).
// account_key: "user:<id>" | "treasury" | "fees". Every movement writes
// balanced entries summing to zero under one tx_ref.
export const ledger = sqliteTable("ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  txRef: text("tx_ref").notNull(),
  accountKey: text("account_key").notNull(),
  userId: integer("user_id"),
  amountPaisa: integer("amount_paisa").notNull(),
  kind: text("kind").notNull(),
  createdAt: ts("created_at"),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ref: text("ref").notNull(),
  userId: integer("user_id").notNull(),
  counterpartyId: integer("counterparty_id"),
  counterpartyLabel: text("counterparty_label").notNull().default(""),
  type: text("type").notNull(), // deposit|withdrawal|p2p_sent|p2p_received|qr_payment|crypto_sent|crypto_received|swap|buy|sell|admin_credit|admin_debit
  asset: text("asset").notNull().default("PKR"),
  network: text("network").notNull().default("SecureWallet"),
  amountText: text("amount_text").notNull().default(""),
  amountPaisa: integer("amount_paisa"),
  feePaisa: integer("fee_paisa").notNull().default(0),
  status: text("status").notNull().default("confirmed"), // initiated|awaiting_authorization|processing|pending_confirmation|confirmed|failed|rejected
  note: text("note").notNull().default(""),
  hash: text("hash"),
  idempotencyKey: text("idempotency_key"),
  createdAt: ts("created_at"),
});

export const connectedWallets = sqliteTable("connected_wallets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  networkKey: text("network_key").notNull(),
  address: text("address").notNull(),
  label: text("label").notNull().default(""),
  createdAt: ts("created_at"),
});

export const favorites = sqliteTable("favorites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  tokenKey: text("token_key").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  kind: text("kind").notNull().default("info"),
  isRead: integer("is_read").notNull().default(0),
  createdAt: ts("created_at"),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actorId: integer("actor_id"),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});

export const securityEvents = sqliteTable("security_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id"),
  kind: text("kind").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const moneyRequests = sqliteTable("money_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  kind: text("kind", { enum: ["deposit", "withdrawal"] }).notNull(),
  amountPaisa: integer("amount_paisa").notNull(),
  method: text("method").notNull().default(""),
  details: text("details").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] }).notNull().default("pending"),
  adminNote: text("admin_note").notNull().default(""),
  decidedBy: integer("decided_by"),
  createdAt: ts("created_at"),
});

// WebAuthn platform-authenticator enrollments (biometric unlock gate).
// Only the credential ID is stored — never biometric data, never a private key.
export const webauthnCredentials = sqliteTable("webauthn_credentials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  credentialId: text("credential_id").notNull(),
  label: text("label").notNull().default("This device"),
  createdAt: ts("created_at"),
});

export const priceCache = sqliteTable("price_cache", {
  coinId: text("coin_id").primaryKey(),
  priceUsd: real("price_usd").notNull(),
  change24h: real("change_24h"),
  marketCap: real("market_cap"),
  volume24h: real("volume_24h"),
  rank: integer("rank"),
  asOf: text("as_of").notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

export const chartCache = sqliteTable("chart_cache", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  coinId: text("coin_id").notNull(),
  days: integer("days").notNull(),
  pointsJson: text("points_json").notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
});

// Binance-style P2P trading (USDT <-> PKR). USDT amounts are integer
// micro-USDT (1 USDT = 1,000,000). Balances are credited only by
// admin-verified deposits or completed P2P orders — never from the client.
export const usdtAccounts = sqliteTable("usdt_accounts", {
  userId: integer("user_id").primaryKey(),
  availableMicro: integer("available_micro").notNull().default(0),
  escrowMicro: integer("escrow_micro").notNull().default(0),
  updatedAt: ts("updated_at"),
});

export const paymentMethods = sqliteTable("payment_methods", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  type: text("type").notNull(), // bank | jazzcash | easypaisa | wallet
  bankName: text("bank_name").notNull().default(""),
  bankKey: text("bank_key").notNull().default(""),
  accountTitle: text("account_title").notNull(),
  accountNumber: text("account_number").notNull(),
  createdAt: ts("created_at"),
});

export const p2pAds = sqliteTable("p2p_ads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  side: text("side").notNull(), // sell = maker sells USDT, buy = maker buys USDT
  pricePaisa: integer("price_paisa").notNull(),
  totalMicro: integer("total_micro").notNull(),
  remainingMicro: integer("remaining_micro").notNull(),
  minPaisa: integer("min_paisa").notNull(),
  maxPaisa: integer("max_paisa").notNull(),
  paymentMethodIds: text("payment_method_ids").notNull().default("[]"),
  terms: text("terms").notNull().default(""),
  status: text("status").notNull().default("active"), // active|paused|closed
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const p2pOrders = sqliteTable("p2p_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ref: text("ref").notNull(),
  adId: integer("ad_id").notNull(),
  buyerId: integer("buyer_id").notNull(),
  sellerId: integer("seller_id").notNull(),
  amountMicro: integer("amount_micro").notNull(),
  pricePaisa: integer("price_paisa").notNull(),
  totalPaisa: integer("total_paisa").notNull(),
  paymentMethod: text("payment_method").notNull().default("{}"),
  status: text("status").notNull().default("pending_payment"),
  // pending_payment | paid | completed | cancelled | disputed | refunded
  payReference: text("pay_reference").notNull().default(""),
  disputeReason: text("dispute_reason").notNull().default(""),
  buyerRating: integer("buyer_rating"),
  sellerRating: integer("seller_rating"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const p2pMessages = sqliteTable("p2p_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").notNull(),
  senderId: integer("sender_id").notNull(),
  body: text("body").notNull(),
  createdAt: ts("created_at"),
});

export const usdtRequests = sqliteTable("usdt_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  kind: text("kind").notNull(), // deposit | withdrawal
  amountMicro: integer("amount_micro").notNull(),
  network: text("network").notNull(),
  txHash: text("tx_hash").notNull().default(""),
  address: text("address").notNull().default(""),
  status: text("status").notNull().default("pending"), // pending|approved|rejected
  adminNote: text("admin_note").notNull().default(""),
  decidedBy: integer("decided_by"),
  createdAt: ts("created_at"),
});

// Provider API keys entered by the admin in Go-Live. Stored AES-GCM
// encrypted at rest; only last4 is ever returned to any frontend.
export const providerKeys = sqliteTable("provider_keys", {
  provider: text("provider").primaryKey(),
  ciphertext: text("ciphertext").notNull(),
  iv: text("iv").notNull(),
  last4: text("last4").notNull(),
  updatedBy: integer("updated_by"),
  updatedAt: ts("updated_at"),
});

export const emailOtps = sqliteTable("email_otps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  codeHash: text("code_hash").notNull(),
  codeSalt: text("code_salt").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  used: integer("used").notNull().default(0),
  createdAt: ts("created_at"),
});
