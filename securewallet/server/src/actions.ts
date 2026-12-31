// SecureWallet server actions. Real system only: no demo/sample data.
// Auth (PBKDF2 + hashed sessions + lockout + TOTP), PKR double-entry ledger
// (integer paisa), P2P transfers, live CoinGecko prices, real mainnet
// balance/tx verification via public RPCs, admin RBAC enforced server-side.
import { defineAction, z, type ActionsModule, type Ctx, type SpaceDb } from "@hatch/space-sdk";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";
import { COIN_IDS, NETWORKS, TOKENS, networkByKey, tokenByKey } from "./catalog";
import { COUNTRIES, bankByKey, countryByCode, legacyBankKey } from "./banks";
import {
  normalizeProviderKey, plainProviderError, providerKeyFormatError,
} from "./provider-keys";

const S = z.string(), N = z.number(), B = z.boolean();
const NS = z.string().nullable(), NN = z.number().nullable();
const tokenArg = { token: S.min(10).max(200) };

type Db = SpaceDb<typeof schema>;
type UserRow = typeof schema.users.$inferSelect;

// ---------- crypto helpers (WebCrypto, no plaintext secrets) ----------
const enc = new TextEncoder();
function hex(buf: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function unhex(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function randHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return hex(a);
}
async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
async function pbkdf2(secret: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: unhex(saltHex) as never, iterations: 120_000 },
    key, 256,
  );
  return hex(bits);
}
function timingSafeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Encode(bytes: Uint8Array): string {
  let bits = 0, val = 0, out = "";
  for (const b of bytes) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function base32Decode(s: string): Uint8Array {
  let bits = 0, val = 0; const out: number[] = [];
  for (const c of s.replace(/=+$/, "").toUpperCase()) {
    const idx = B32.indexOf(c);
    if (idx < 0) continue;
    val = (val << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
async function totpCode(secretB32: string, atMs: number): Promise<string> {
  const counter = Math.floor(atMs / 30000);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey("raw", base32Decode(secretB32) as never,
    { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg as never));
  const off = (sig[sig.length - 1] ?? 0) & 15;
  const code = (((sig[off] ?? 0) & 127) << 24) | ((sig[off + 1] ?? 0) << 16) |
    ((sig[off + 2] ?? 0) << 8) | (sig[off + 3] ?? 0);
  return String(code % 1_000_000).padStart(6, "0");
}
async function verifyTotp(secretB32: string, code: string): Promise<boolean> {
  // Authenticator apps show codes as "123 456" — accept spaces/dashes.
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 6) return false;
  const now = Date.now();
  for (const drift of [-30000, 0, 30000]) {
    if (timingSafeEq(await totpCode(secretB32, now + drift), digits)) return true;
  }
  return false;
}

// ---------- shared helpers ----------
function ref(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${randHex(4).toUpperCase()}`;
}
async function audit(db: Db, actorId: number | null, action: string, detail: string) {
  await db.insert(schema.auditLogs).values({ actorId, action, detail });
}
async function secEvent(db: Db, userId: number | null, kind: string, detail: string) {
  await db.insert(schema.securityEvents).values({ userId, kind, detail });
}
async function notify(db: Db, userId: number, title: string, body: string, kind = "info") {
  await db.insert(schema.notifications).values({ userId, title, body, kind });
}
async function getSetting(db: Db, key: string, fallback: string): Promise<string> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return row?.value ?? fallback;
}
async function balancePaisa(db: Db, userId: number): Promise<number> {
  const [row] = await db.select({
    total: sql<number>`coalesce(sum(${schema.ledger.amountPaisa}),0)`,
  }).from(schema.ledger).where(eq(schema.ledger.accountKey, `user:${userId}`));
  return row?.total ?? 0;
}
async function requireUser(ctx: Ctx, token: string): Promise<UserRow> {
  const db = ctx.db<typeof schema>();
  const hash = await sha256(token);
  const [sess] = await db.select().from(schema.sessions)
    .where(and(eq(schema.sessions.tokenHash, hash), eq(schema.sessions.revoked, 0)));
  if (!sess || sess.expiresAt.getTime() < Date.now()) throw new Error("Session expired. Please log in again.");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, sess.userId));
  if (!user) throw new Error("Account not found.");
  if (user.status === "suspended") throw new Error("This account is suspended. Contact the administrator.");
  return user;
}
async function requireAdmin(ctx: Ctx, token: string): Promise<UserRow> {
  const user = await requireUser(ctx, token);
  if (user.role !== "admin") throw new Error("Admin access required.");
  return user;
}
function publicUser(u: UserRow) {
  let prefs: Record<string, unknown> = {};
  try { prefs = JSON.parse(u.prefs) as Record<string, unknown>; } catch { prefs = {}; }
  return {
    id: u.id, name: u.name, username: u.username, email: u.email, role: u.role,
    status: u.status, walletId: u.walletId, walletFrozen: u.walletFrozen === 1,
    freezeReason: u.freezeReason, hasPin: !!u.pinHash, totpEnabled: u.totpEnabled === 1,
    emailVerified: u.emailVerified === 1,
    country: u.country || "PK", phone: u.phone || "",
    createdAt: u.createdAt.toISOString(),
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    prefs: JSON.stringify(prefs),
  };
}
const userShape = z.object({
  id: N, name: S, username: S, email: S, role: S, status: S, walletId: S,
  walletFrozen: B, freezeReason: NS, hasPin: B, totpEnabled: B, emailVerified: B,
  country: S, phone: S,
  createdAt: S, lastLoginAt: NS, prefs: S,
});
async function newSession(db: Db, userId: number, device: string): Promise<string> {
  const token = randHex(32);
  await db.insert(schema.sessions).values({
    userId, tokenHash: await sha256(token), device: device.slice(0, 120),
    expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
  });
  return token;
}
/**
 * Shared credential check for user login and the separate admin sign-in.
 * Same lockout + TOTP rules for both; the admin variant additionally
 * requires the admin role before any session is issued.
 */
async function authenticate(
  db: Db,
  args: { identifier: string; password: string; totp: string; device: string },
  requireAdminRole: boolean,
): Promise<{ token: string; user: ReturnType<typeof publicUser> }> {
  const idf = args.identifier.trim().toLowerCase();
  const [user] = await db.select().from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${idf} or lower(${schema.users.username}) = ${idf}`);
  if (!user) {
    throw new Error("Email/username or password is wrong. Check the spelling, Caps Lock, and extra spaces — passwords are case-sensitive. Your account is not deleted.");
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    const mins = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
    throw new Error(`Account locked after repeated failed logins. Wait ${mins} minute${mins === 1 ? "" : "s"}, then log in again. Your account and money are safe.`);
  }
  const ok = timingSafeEq(await pbkdf2(args.password, user.passSalt), user.passHash);
  if (!ok) {
    // A served lockout starts the counter fresh — one typo after the
    // lock expires must not instantly re-lock the account.
    const base = user.lockedUntil && user.lockedUntil.getTime() <= Date.now()
      ? 0 : user.failedLogins;
    const fails = base + 1;
    const lock = fails >= 5 ? new Date(Date.now() + 15 * 60_000) : null;
    await db.update(schema.users).set({ failedLogins: fails, lockedUntil: lock })
      .where(eq(schema.users.id, user.id));
    await secEvent(db, user.id, "failed_login", `Failed login attempt ${fails}${lock ? " — account locked 15 minutes" : ""}`);
    throw new Error(lock
      ? "Too many failed attempts. Account locked for 15 minutes. Your account and money are safe."
      : `Email/username or password is wrong. ${5 - fails} attempt${5 - fails === 1 ? "" : "s"} left before a 15-minute lock. Check Caps Lock and extra spaces — passwords are case-sensitive, and your transaction PIN is not your password.`);
  }
  if (user.status === "suspended") throw new Error("This account is suspended. Contact the administrator.");
  if (requireAdminRole && user.role !== "admin") {
    await secEvent(db, user.id, "admin_login_denied",
      "Non-admin account tried the separate admin sign-in");
    throw new Error("This account is not an administrator. The admin console only opens for the admin account — sign in to the wallet with the normal Log in instead.");
  }
  if (user.totpEnabled === 1 && user.totpSecret) {
    if (!args.totp) {
      throw new Error("TOTP_REQUIRED: Password is correct. 2FA is on for this account — now enter the current 6-digit code from your authenticator app and tap Log in again.");
    }
    if (!(await verifyTotp(user.totpSecret, args.totp))) {
      await secEvent(db, user.id, "failed_totp", "Wrong authenticator code at login");
      throw new Error("Wrong authenticator code. Enter the current 6-digit code from the SecureWallet entry in your authenticator app — it changes every 30 seconds.");
    }
  }
  await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(schema.users.id, user.id));
  const token = await newSession(db, user.id,
    requireAdminRole ? `Admin console · ${args.device}`.slice(0, 120) : args.device);
  await secEvent(db, user.id, requireAdminRole ? "admin_login" : "login",
    `${requireAdminRole ? "Admin console sign-in" : "Login"} from ${args.device || "unknown device"}`);
  if (requireAdminRole) {
    await audit(db, user.id, "admin_login", "Administrator signed in to the admin console");
  }
  return { token, user: publicUser({ ...user, lastLoginAt: new Date() }) };
}
function pkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ---------- live market data (CoinGecko, cached, honest staleness) ----------
interface PriceRow { coinId: string; priceUsd: number; change24h: number | null; marketCap: number | null; volume24h: number | null; rank: number | null; asOf: string }
interface GlobalStats { totalMarketCapUsd: number | null; totalVolumeUsd: number | null; btcDominance: number | null; ethDominance: number | null; change24h: number | null }
const EMPTY_GLOBAL: GlobalStats = { totalMarketCapUsd: null, totalVolumeUsd: null, btcDominance: null, ethDominance: null, change24h: null };
async function cachedGlobal(db: Db): Promise<GlobalStats> {
  const raw = await getSetting(db, "market_global", "");
  try { return raw ? { ...EMPTY_GLOBAL, ...(JSON.parse(raw) as GlobalStats) } : EMPTY_GLOBAL; }
  catch { return EMPTY_GLOBAL; }
}
async function fetchMarket(db: Db, force: boolean): Promise<{ prices: PriceRow[]; pkrPerUsd: number | null; fetchedAt: string | null; error: string | null; global: GlobalStats }> {
  const cached = await db.select().from(schema.priceCache);
  const newest = cached.reduce((m, r) => Math.max(m, r.fetchedAt.getTime()), 0);
  // Live feed: server cache is only a 30-second rate-limit shield, shared
  // across viewers; the client auto-refreshes on the same cadence.
  const fresh = newest > 0 && Date.now() - newest < 30_000;
  if (fresh && !force && cached.length >= COIN_IDS.length - 2) {
    const rate = await getSetting(db, "pkr_per_usd", "");
    return {
      prices: cached.map((r) => ({ coinId: r.coinId, priceUsd: r.priceUsd, change24h: r.change24h, marketCap: r.marketCap, volume24h: r.volume24h, rank: r.rank, asOf: r.asOf })),
      pkrPerUsd: rate ? Number(rate) : null,
      fetchedAt: new Date(newest).toISOString(), error: null, global: await cachedGlobal(db),
    };
  }
  try {
    // All three provider calls run in parallel with short timeouts.
    // Sequential 15s+12s+12s fetches could block bootstrap (and compete
    // with login) for ~39s on a slow connection — the "Connection
    // error" the user saw. Prices must never hold auth hostage.
    const url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${COIN_IDS.join(",")}&price_change_percentage=24h`;
    const cgKey = await getProviderKey(db, "coingecko").catch(() => null);
    const cgHeaders: Record<string, string> = { accept: "application/json" };
    if (cgKey) cgHeaders["x-cg-demo-api-key"] = cgKey;
    const [res, r2, r3] = await Promise.all([
      fetch(url, { signal: AbortSignal.timeout(6000), headers: cgHeaders }),
      fetch("https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=usd,pkr",
        { signal: AbortSignal.timeout(6000), headers: cgHeaders }).catch(() => null),
      fetch("https://api.coingecko.com/api/v3/global",
        { signal: AbortSignal.timeout(6000), headers: cgHeaders }).catch(() => null),
    ]);
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
    const data = (await res.json()) as Array<Record<string, unknown>>;
    const now = new Date();
    const rows: PriceRow[] = [];
    const writes: BatchItem<"sqlite">[] = [];
    for (const c of data) {
      const row: PriceRow = {
        coinId: String(c.id), priceUsd: Number(c.current_price),
        change24h: c.price_change_percentage_24h == null ? null : Number(c.price_change_percentage_24h),
        marketCap: c.market_cap == null ? null : Number(c.market_cap),
        volume24h: c.total_volume == null ? null : Number(c.total_volume),
        rank: c.market_cap_rank == null ? null : Number(c.market_cap_rank),
        asOf: String(c.last_updated ?? now.toISOString()),
      };
      if (!Number.isFinite(row.priceUsd)) continue;
      rows.push(row);
      writes.push(db.insert(schema.priceCache).values({ ...row, fetchedAt: now })
        .onConflictDoUpdate({ target: schema.priceCache.coinId, set: { ...row, fetchedAt: now } }));
    }
    // Live PKR rate from Tether's PKR/USD quotes on the same provider.
    let pkrPerUsd: number | null = null;
    try {
      if (r2?.ok) {
        const j = (await r2.json()) as { tether?: { usd?: number; pkr?: number } };
        if (j.tether?.usd && j.tether?.pkr) pkrPerUsd = j.tether.pkr / j.tether.usd;
      }
    } catch { /* rate stays null, UI hides PKR equivalents */ }
    // Global market stats (total cap, volume, dominance) from the same provider.
    let global = await cachedGlobal(db);
    try {
      if (r3?.ok) {
        const g = (await r3.json()) as { data?: {
          total_market_cap?: { usd?: number }; total_volume?: { usd?: number };
          market_cap_percentage?: { btc?: number; eth?: number };
          market_cap_change_percentage_24h_usd?: number;
        } };
        const d = g.data;
        if (d) {
          global = {
            totalMarketCapUsd: d.total_market_cap?.usd ?? null,
            totalVolumeUsd: d.total_volume?.usd ?? null,
            btcDominance: d.market_cap_percentage?.btc ?? null,
            ethDominance: d.market_cap_percentage?.eth ?? null,
            change24h: d.market_cap_change_percentage_24h_usd ?? null,
          };
          writes.push(db.insert(schema.settings).values({ key: "market_global", value: JSON.stringify(global) })
            .onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(global) } }));
        }
      }
    } catch { /* keep last cached global stats */ }
    if (pkrPerUsd) {
      writes.push(db.insert(schema.settings).values({ key: "pkr_per_usd", value: String(pkrPerUsd) })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: String(pkrPerUsd) } }));
    }
    const [first, ...rest] = writes;
    if (first) await db.batch([first, ...rest]);
    return { prices: rows, pkrPerUsd, fetchedAt: now.toISOString(), error: null, global };
  } catch (e) {
    const rate = await getSetting(db, "pkr_per_usd", "");
    return {
      prices: cached.map((r) => ({ coinId: r.coinId, priceUsd: r.priceUsd, change24h: r.change24h, marketCap: r.marketCap, volume24h: r.volume24h, rank: r.rank, asOf: r.asOf })),
      pkrPerUsd: rate ? Number(rate) : null,
      fetchedAt: newest ? new Date(newest).toISOString() : null,
      error: `Live prices unavailable right now (${e instanceof Error ? e.message : "network error"}). Showing last fetched values.`,
      global: await cachedGlobal(db),
    };
  }
}

// ---------- on-chain reads (real mainnets, chain-ID verified) ----------
function unitsToDecimal(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""}`;
}
export function validAddress(family: string, address: string): boolean {
  const a = address.trim();
  switch (family) {
    case "evm": return /^0x[0-9a-fA-F]{40}$/.test(a);
    case "bitcoin": return /^(bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/.test(a);
    case "solana": return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
    case "tron": return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a);
    case "xrp": return /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(a);
    default: return a.length >= 8 && a.length <= 120;
  }
}
interface ChainBalance { amount: string; amountNum: number; symbol: string; tokenKey: string }
// Server-side reads use GET APIs only (POST RPC egress is unavailable in this
// runtime; the browser reads other mainnets directly via public RPCs).
// Routescan covers Ethereum/Avalanche/Mantle with real explorer data.
const ROUTESCAN_CHAINS: Record<string, number> = { ethereum: 1, avalanche: 43114, mantle: 5000, optimism: 10, sonic: 146 };
async function routescan(networkKey: string, params: Record<string, string>): Promise<unknown> {
  const chainId = ROUTESCAN_CHAINS[networkKey];
  if (!chainId) throw new Error("No server-side explorer API for this network; balance is read in your browser from the mainnet RPC.");
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(
    `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan/api?${qs}`,
    { signal: AbortSignal.timeout(15000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Routescan HTTP ${res.status}`);
  const j = (await res.json()) as { status?: string; result?: unknown; message?: string };
  if (j.status !== "1") throw new Error(`Routescan: ${j.message ?? "request failed"}`);
  return j.result;
}
async function chainBalances(networkKey: string, address: string): Promise<ChainBalance[]> {
  const net = networkByKey(networkKey);
  if (!net) throw new Error("Unknown network.");
  if (!net.configured) throw new Error(`${net.name} production integration is not configured yet.`);
  if (!validAddress(net.family, address)) throw new Error(`That is not a valid ${net.name} address.`);
  if (net.family === "evm") {
    const wei = BigInt(String(await routescan(networkKey,
      { module: "account", action: "balance", address, tag: "latest" })));
    const native = TOKENS.find((t) => t.networkKey === networkKey && !t.contract);
    const out: ChainBalance[] = [{
      amount: unitsToDecimal(wei, 18), amountNum: Number(wei) / 1e18,
      symbol: net.native, tokenKey: native?.key ?? `${networkKey}:${net.native}`,
    }];
    for (const t of TOKENS.filter((x) => x.networkKey === networkKey && x.contract)) {
      try {
        const raw = BigInt(String(await routescan(networkKey, {
          module: "account", action: "tokenbalance",
          contractaddress: t.contract as string, address, tag: "latest",
        })));
        out.push({ amount: unitsToDecimal(raw, t.decimals),
          amountNum: Number(raw) / 10 ** t.decimals, symbol: t.symbol, tokenKey: t.key });
      } catch { /* token read failed; native still shown */ }
    }
    return out;
  }
  if (net.family === "bitcoin") {
    const res = await fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}`,
      { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Blockstream HTTP ${res.status}`);
    const j = (await res.json()) as { chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number } };
    const sats = (j.chain_stats?.funded_txo_sum ?? 0) - (j.chain_stats?.spent_txo_sum ?? 0);
    return [{ amount: unitsToDecimal(BigInt(sats), 8), amountNum: sats / 1e8, symbol: "BTC", tokenKey: "bitcoin:BTC" }];
  }
  if (net.family === "tron") {
    const res = await fetch(`https://api.trongrid.io/v1/accounts/${encodeURIComponent(address)}`,
      { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
    const j = (await res.json()) as { data?: { balance?: number }[] };
    const sun = j.data?.[0]?.balance ?? 0;
    return [{ amount: unitsToDecimal(BigInt(sun), 6), amountNum: sun / 1e6, symbol: "TRX", tokenKey: "tron:TRX" }];
  }
  if (net.family === "xrp") {
    const res = await fetch(`https://api.xrpscan.com/api/v1/account/${encodeURIComponent(address)}`,
      { signal: AbortSignal.timeout(15000) });
    if (res.status === 404) return [{ amount: "0", amountNum: 0, symbol: "XRP", tokenKey: "xrp:XRP" }];
    if (!res.ok) throw new Error(`XRPScan HTTP ${res.status}`);
    const j = (await res.json()) as { xrpBalance?: string };
    const bal = Number(j.xrpBalance ?? 0);
    return [{ amount: String(bal), amountNum: bal, symbol: "XRP", tokenKey: "xrp:XRP" }];
  }
  throw new Error(`${net.name} balance is read in your browser from the mainnet RPC (Connected Wallets page).`);
}
async function verifyOnChain(networkKey: string, hash: string): Promise<{ status: string; detail: string }> {
  const net = networkByKey(networkKey);
  if (!net) throw new Error("Unknown network.");
  if (net.family === "evm" && ROUTESCAN_CHAINS[networkKey]) {
    const chainId = ROUTESCAN_CHAINS[networkKey];
    const res = await fetch(
      `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan/api?module=proxy&action=eth_getTransactionReceipt&txhash=${encodeURIComponent(hash)}`,
      { signal: AbortSignal.timeout(15000) });
    const j = (await res.json()) as { result?: { status?: string; blockNumber?: string } | null };
    if (!j.result) return { status: "pending_confirmation", detail: "Not yet mined on-chain (checked via Routescan)." };
    return j.result.status === "0x1"
      ? { status: "confirmed", detail: `Confirmed in block ${parseInt(j.result.blockNumber ?? "0x0", 16)} (Routescan).` }
      : { status: "failed", detail: "Transaction reverted on-chain (Routescan)." };
  }
  if (net.family === "bitcoin") {
    const res = await fetch(`https://blockstream.info/api/tx/${encodeURIComponent(hash)}/status`,
      { signal: AbortSignal.timeout(15000) });
    if (res.status === 404) return { status: "pending_confirmation", detail: "Not seen by Blockstream yet." };
    const j = (await res.json()) as { confirmed?: boolean; block_height?: number };
    return j.confirmed
      ? { status: "confirmed", detail: `Confirmed at block height ${j.block_height}.` }
      : { status: "pending_confirmation", detail: "In mempool, awaiting confirmation." };
  }
  return { status: "pending_confirmation", detail: `Server-side verification for ${net.name} uses the explorer link; status stays pending until confirmed there.` };
}

const txShape = z.object({
  id: N, ref: S, type: S, asset: S, network: S, amountText: S,
  amountPaisa: NN, feePaisa: N, status: S, note: S, hash: NS,
  counterpartyLabel: S, createdAt: S,
});
function publicTx(t: typeof schema.transactions.$inferSelect) {
  return {
    id: t.id, ref: t.ref, type: t.type, asset: t.asset, network: t.network,
    amountText: t.amountText, amountPaisa: t.amountPaisa, feePaisa: t.feePaisa,
    status: t.status, note: t.note, hash: t.hash,
    counterpartyLabel: t.counterpartyLabel, createdAt: t.createdAt.toISOString(),
  };
}
const priceShape = z.object({ coinId: S, priceUsd: N, change24h: NN, marketCap: NN, volume24h: NN, rank: NN, asOf: S });
const globalShape = z.object({ totalMarketCapUsd: NN, totalVolumeUsd: NN, btcDominance: NN, ethDominance: NN, change24h: NN });

// ---------- latest crypto news (real RSS, cached, honest staleness) ----------
// Sources tested live 2026-12-31: Cointelegraph RSS (30 items) and
// Decrypt RSS (33 items) both return real headlines with links/dates.
// CoinDesk RSS is bot-walled and CoinGecko /news is PRO-only, so neither
// is used. Headlines are never invented: on failure the last cached
// headlines are served labeled with their fetch time, or an honest error.
interface NewsItem { title: string; link: string; source: string; publishedAt: string }
const NEWS_FEEDS = [
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss", host: "cointelegraph.com" },
  { source: "Decrypt", url: "https://decrypt.co/feed", host: "decrypt.co" },
];
function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}
function rssTag(item: string, tag: string): string {
  const m = item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return m?.[1] ? decodeEntities(m[1]).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
}
async function fetchFeed(feed: (typeof NEWS_FEEDS)[number]): Promise<NewsItem[]> {
  const res = await fetch(feed.url, {
    signal: AbortSignal.timeout(7000),
    headers: { accept: "application/rss+xml, application/xml, text/xml" },
  });
  if (!res.ok) throw new Error(`${feed.source} HTTP ${res.status}`);
  const xml = await res.text();
  const items: NewsItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const raw = m[1] ?? "";
    const title = rssTag(raw, "title").slice(0, 220);
    const link = rssTag(raw, "link").split(/\s/)[0] ?? "";
    const pub = rssTag(raw, "pubDate");
    const when = pub ? new Date(pub) : null;
    if (!title || !link || !when || Number.isNaN(when.getTime())) continue;
    // Only ever link out to the feed's own real domain.
    let host = "";
    try { host = new URL(link).hostname.replace(/^www\./, ""); } catch { continue; }
    if (host !== feed.host) continue;
    items.push({ title, link, source: feed.source, publishedAt: when.toISOString() });
    if (items.length >= 12) break;
  }
  if (items.length === 0) throw new Error(`${feed.source} returned no headlines`);
  return items;
}
async function fetchCryptoNews(db: Db, force: boolean):
  Promise<{ items: NewsItem[]; fetchedAt: string | null; error: string | null }> {
  let cached: { fetchedAt: string; items: NewsItem[] } | null = null;
  try {
    const raw = await getSetting(db, "crypto_news_v1", "");
    if (raw) cached = JSON.parse(raw) as { fetchedAt: string; items: NewsItem[] };
  } catch { cached = null; }
  if (!force && cached && Date.now() - new Date(cached.fetchedAt).getTime() < 10 * 60_000) {
    return { items: cached.items, fetchedAt: cached.fetchedAt, error: null };
  }
  const settled = await Promise.allSettled(NEWS_FEEDS.map((f) => fetchFeed(f)));
  const fresh = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (fresh.length > 0) {
    const seen = new Set<string>();
    const items = fresh
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      .filter((i) => (seen.has(i.link) ? false : (seen.add(i.link), true)))
      .slice(0, 10);
    const fetchedAt = new Date().toISOString();
    await db.insert(schema.settings)
      .values({ key: "crypto_news_v1", value: JSON.stringify({ fetchedAt, items }) })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify({ fetchedAt, items }) } })
      .catch(() => undefined);
    const failed = settled.filter((r) => r.status === "rejected").length;
    return {
      items, fetchedAt,
      error: failed > 0 ? "One news source is unreachable right now — showing the other source's latest headlines." : null,
    };
  }
  if (cached && cached.items.length > 0) {
    return {
      items: cached.items, fetchedAt: cached.fetchedAt,
      error: "News sources are unreachable right now — showing the last fetched headlines.",
    };
  }
  return { items: [], fetchedAt: null, error: "Latest crypto news is unavailable right now. Tap refresh to try again." };
}


// ---------- PIN verification with attempt limits ----------
async function verifyPin(db: Db, user: UserRow, pin: string, context: string): Promise<void> {
  if (!user.pinHash || !user.pinSalt) {
    throw new Error("Set your transaction PIN first — use the Set PIN button in this screen, it takes a few seconds.");
  }
  const since = new Date(Date.now() - 15 * 60_000);
  const fails = await db.select().from(schema.securityEvents).where(and(
    eq(schema.securityEvents.userId, user.id),
    eq(schema.securityEvents.kind, "failed_pin"),
    gte(schema.securityEvents.createdAt, since)));
  if (fails.length >= 5) {
    throw new Error("Too many wrong PIN attempts. PIN entry is locked for 15 minutes for your security. Try again later.");
  }
  if (!timingSafeEq(await pbkdf2(pin, user.pinSalt), user.pinHash)) {
    await secEvent(db, user.id, "failed_pin", `Wrong PIN on ${context}`);
    const left = 5 - (fails.length + 1);
    throw new Error(left > 0
      ? `Wrong PIN. ${left} attempt${left === 1 ? "" : "s"} left before a 15-minute lock.`
      : "Wrong PIN. PIN entry is now locked for 15 minutes for your security.");
  }
}
function weakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const seq = "0123456789", rev = "9876543210";
  return seq.includes(pin) || rev.includes(pin) || pin === "1234" || pin === "4321";
}

// ---------- P2P trading (USDT <-> PKR, escrow) ----------
type AdRow = typeof schema.p2pAds.$inferSelect;
type OrderRow = typeof schema.p2pOrders.$inferSelect;
type PmRow = typeof schema.paymentMethods.$inferSelect;

async function usdtBalance(db: Db, userId: number): Promise<{ availableMicro: number; escrowMicro: number }> {
  const [row] = await db.select().from(schema.usdtAccounts)
    .where(eq(schema.usdtAccounts.userId, userId));
  return { availableMicro: row?.availableMicro ?? 0, escrowMicro: row?.escrowMicro ?? 0 };
}
async function adjustUsdt(db: Db, userId: number, dAvailable: number, dEscrow: number): Promise<void> {
  const cur = await usdtBalance(db, userId);
  const availableMicro = cur.availableMicro + dAvailable;
  const escrowMicro = cur.escrowMicro + dEscrow;
  if (availableMicro < 0 || escrowMicro < 0) throw new Error("Insufficient USDT balance for this operation.");
  await db.insert(schema.usdtAccounts)
    .values({ userId, availableMicro, escrowMicro, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.usdtAccounts.userId,
      set: { availableMicro, escrowMicro, updatedAt: new Date() },
    });
}
function usdtText(micro: number): string {
  return `${(micro / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 })} USDT`;
}
function maskAccount(n: string): string {
  const clean = n.replace(/\s/g, "");
  return clean.length <= 4 ? "••••" : `••••${clean.slice(-4)}`;
}
async function expireP2pOrders(db: Db): Promise<void> {
  const stale = await db.select().from(schema.p2pOrders).where(sql`
    ${schema.p2pOrders.status} = 'pending_payment' and ${schema.p2pOrders.expiresAt} < ${Date.now()}`);
  for (const o of stale) {
    await adjustUsdt(db, o.sellerId, o.amountMicro, -o.amountMicro);
    const [ad] = await db.select().from(schema.p2pAds).where(eq(schema.p2pAds.id, o.adId));
    if (ad) {
      await db.update(schema.p2pAds)
        .set({ remainingMicro: ad.remainingMicro + o.amountMicro, updatedAt: new Date() })
        .where(eq(schema.p2pAds.id, ad.id));
    }
    await db.update(schema.p2pOrders)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(eq(schema.p2pOrders.id, o.id));
    await notify(db, o.buyerId, "P2P order expired",
      `Order ${o.ref} expired because payment was not marked in time. No money moved.`, "money");
    await notify(db, o.sellerId, "P2P order expired",
      `Order ${o.ref} expired; ${usdtText(o.amountMicro)} returned from escrow to your available balance.`, "money");
  }
}
async function traderStats(db: Db, userId: number): Promise<{
  completedOrders: number; completionRate: number | null; avgRating: number | null;
}> {
  const rows = await db.select().from(schema.p2pOrders).where(sql`
    ${schema.p2pOrders.buyerId} = ${userId} or ${schema.p2pOrders.sellerId} = ${userId}`);
  const completed = rows.filter((r) => r.status === "completed").length;
  const finished = rows.filter((r) => ["completed", "cancelled", "refunded"].includes(r.status)).length;
  const ratings: number[] = [];
  for (const r of rows) {
    if (r.sellerId === userId && r.buyerRating != null) ratings.push(r.buyerRating);
    if (r.buyerId === userId && r.sellerRating != null) ratings.push(r.sellerRating);
  }
  return {
    completedOrders: completed,
    completionRate: finished > 0 ? Math.round((completed / finished) * 100) : null,
    avgRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
  };
}
const maskedPmShape = z.object({ id: N, type: S, bankName: S, bankKey: S, masked: S });
const fullPmShape = z.object({
  id: N, type: S, bankName: S, bankKey: S, accountTitle: S, accountNumber: S,
});
const adShape = z.object({
  id: N, side: S, pricePaisa: N, totalMicro: N, remainingMicro: N,
  minPaisa: N, maxPaisa: N, terms: S, status: S, isMine: B,
  makerName: S, makerUsername: S, createdAt: S,
  paymentMethods: z.array(maskedPmShape),
  completedOrders: N, completionRate: NN, avgRating: NN,
});
const orderShape = z.object({
  id: N, ref: S, adId: N, isBuyer: B, buyerName: S, sellerName: S,
  amountMicro: N, pricePaisa: N, totalPaisa: N, status: S,
  payReference: S, disputeReason: S, expiresAt: S, createdAt: S,
  paymentMethod: fullPmShape, buyerRating: NN, sellerRating: NN,
});
async function publicAd(db: Db, ad: AdRow, meId: number, users: UserRow[], methods: PmRow[]) {
  const maker = users.find((u) => u.id === ad.userId);
  let ids: number[] = [];
  try { ids = JSON.parse(ad.paymentMethodIds) as number[]; } catch { ids = []; }
  const stats = await traderStats(db, ad.userId);
  return {
    id: ad.id, side: ad.side, pricePaisa: ad.pricePaisa, totalMicro: ad.totalMicro,
    remainingMicro: ad.remainingMicro, minPaisa: ad.minPaisa, maxPaisa: ad.maxPaisa,
    terms: ad.terms, status: ad.status, isMine: ad.userId === meId,
    makerName: maker?.name ?? "SecureWallet user", makerUsername: maker?.username ?? "",
    createdAt: ad.createdAt.toISOString(),
    paymentMethods: methods.filter((m) => ids.includes(m.id)).map((m) => ({
      id: m.id, type: m.type, bankName: m.bankName,
      bankKey: m.bankKey || legacyBankKey(m.type, m.bankName),
      masked: maskAccount(m.accountNumber),
    })),
    ...stats,
  };
}
function publicOrder(o: OrderRow, meId: number, users: UserRow[]) {
  let pm = { id: 0, type: "bank", bankName: "", bankKey: "", accountTitle: "", accountNumber: "" };
  try { pm = { ...pm, ...(JSON.parse(o.paymentMethod) as typeof pm) }; } catch { /* keep default */ }
  const buyer = users.find((u) => u.id === o.buyerId);
  const seller = users.find((u) => u.id === o.sellerId);
  return {
    id: o.id, ref: o.ref, adId: o.adId, isBuyer: o.buyerId === meId,
    buyerName: buyer?.name ?? "Buyer", sellerName: seller?.name ?? "Seller",
    amountMicro: o.amountMicro, pricePaisa: o.pricePaisa, totalPaisa: o.totalPaisa,
    status: o.status, payReference: o.payReference, disputeReason: o.disputeReason,
    expiresAt: o.expiresAt.toISOString(), createdAt: o.createdAt.toISOString(),
    paymentMethod: pm, buyerRating: o.buyerRating, sellerRating: o.sellerRating,
  };
}
async function releaseEscrowToBuyer(db: Db, o: OrderRow, note: string): Promise<void> {
  await adjustUsdt(db, o.sellerId, 0, -o.amountMicro);
  await adjustUsdt(db, o.buyerId, o.amountMicro, 0);
  await db.update(schema.p2pOrders)
    .set({ status: "completed", updatedAt: new Date() })
    .where(eq(schema.p2pOrders.id, o.id));
  const [buyer] = await db.select().from(schema.users).where(eq(schema.users.id, o.buyerId));
  const [seller] = await db.select().from(schema.users).where(eq(schema.users.id, o.sellerId));
  await db.insert(schema.transactions).values([
    {
      ref: o.ref, userId: o.buyerId, counterpartyId: o.sellerId,
      counterpartyLabel: seller ? `${seller.name} (${seller.walletId})` : "P2P seller",
      type: "buy", asset: "USDT", network: "SecureWallet P2P",
      amountText: usdtText(o.amountMicro), amountPaisa: null, status: "confirmed",
      note: `P2P buy for ${pkr(o.totalPaisa)}. ${note}`,
    },
    {
      ref: `${o.ref}-S`, userId: o.sellerId, counterpartyId: o.buyerId,
      counterpartyLabel: buyer ? `${buyer.name} (${buyer.walletId})` : "P2P buyer",
      type: "sell", asset: "USDT", network: "SecureWallet P2P",
      amountText: usdtText(o.amountMicro), amountPaisa: null, status: "confirmed",
      note: `P2P sell for ${pkr(o.totalPaisa)} received outside the app. ${note}`,
    },
  ]);
  await notify(db, o.buyerId, "USDT released to you",
    `${usdtText(o.amountMicro)} from order ${o.ref} is now in your SecureWallet USDT balance.`, "money");
  await notify(db, o.sellerId, "P2P order completed",
    `Order ${o.ref} completed. ${usdtText(o.amountMicro)} released from escrow to the buyer.`, "money");
}
async function refundEscrowToSeller(db: Db, o: OrderRow, status: string): Promise<void> {
  await adjustUsdt(db, o.sellerId, o.amountMicro, -o.amountMicro);
  const [ad] = await db.select().from(schema.p2pAds).where(eq(schema.p2pAds.id, o.adId));
  if (ad && ad.status !== "closed") {
    await db.update(schema.p2pAds)
      .set({ remainingMicro: ad.remainingMicro + o.amountMicro, updatedAt: new Date() })
      .where(eq(schema.p2pAds.id, ad.id));
  }
  await db.update(schema.p2pOrders)
    .set({ status, updatedAt: new Date() })
    .where(eq(schema.p2pOrders.id, o.id));
}


// ---------- Provider API keys (admin-entered, encrypted at rest) ----------
const PROVIDERS = [
  "alchemy", "moralis", "opensea", "resend", "sendgrid", "email_from",
  "safepay", "safepay_secret", "payfast", "payfast_secret",
  "moonpay", "moonpay_secret", "moonpay_webhook",
  "transak", "transak_secret", "transak_webhook",
  "oneinch", "zerox", "jupiter", "reown", "coingecko",
] as const;
type ProviderName = typeof PROVIDERS[number];

async function providerMasterKey(db: Db): Promise<CryptoKey> {
  let material = await getSetting(db, "provider_master_key", "");
  if (!material) {
    material = randHex(32);
    await db.insert(schema.settings)
      .values({ key: "provider_master_key", value: material })
      .onConflictDoNothing();
    material = await getSetting(db, "provider_master_key", material);
  }
  return crypto.subtle.importKey(
    "raw", unhex(material) as never, { name: "AES-GCM" }, false,
    ["encrypt", "decrypt"]);
}
async function encryptSecret(db: Db, plain: string): Promise<{ ciphertext: string; iv: string }> {
  const key = await providerMasterKey(db);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as never }, key, enc.encode(plain));
  return { ciphertext: hex(ct), iv: hex(iv) };
}
async function getProviderKey(db: Db, provider: ProviderName): Promise<string | null> {
  const [row] = await db.select().from(schema.providerKeys)
    .where(eq(schema.providerKeys.provider, provider));
  if (!row) return null;
  try {
    const key = await providerMasterKey(db);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unhex(row.iv) as never }, key,
      unhex(row.ciphertext) as never);
    // Normalize on read too, so a key saved earlier as a full endpoint URL
    // (which Alchemy answers with 401 "Must be authenticated!") starts
    // working without the admin having to re-enter it.
    return normalizeProviderKey(provider, new TextDecoder().decode(pt)).value;
  } catch {
    return null;
  }
}
function ipfsToHttp(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice(7)}`;
  return url.startsWith("http") ? url : null;
}
const PROVIDER_LABELS: Record<ProviderName, string> = {
  alchemy: "Alchemy", moralis: "Moralis", opensea: "OpenSea",
  resend: "Resend", sendgrid: "SendGrid", email_from: "Email From address",
  safepay: "Safepay", safepay_secret: "Safepay secret",
  payfast: "PayFast", payfast_secret: "PayFast secret",
  moonpay: "MoonPay", moonpay_secret: "MoonPay secret",
  moonpay_webhook: "MoonPay webhook secret",
  transak: "Transak", transak_secret: "Transak secret",
  transak_webhook: "Transak webhook secret",
  oneinch: "1inch", zerox: "0x", jupiter: "Jupiter",
  reown: "Reown", coingecko: "CoinGecko",
};

async function testProvider(
  provider: ProviderName, key: string,
): Promise<{ ok: boolean; message: string }> {
  const label = PROVIDER_LABELS[provider];
  const done = async (res: Response, okMsg: string) => {
    const body = (await res.text()).slice(0, 220);
    // JSON-RPC providers can answer HTTP 200 with an error object.
    let rpcError = "";
    try {
      const j = JSON.parse(body) as { error?: { message?: string } };
      if (j.error?.message) rpcError = j.error.message;
    } catch { /* not JSON */ }
    if (res.ok && !rpcError) return { ok: true, message: okMsg };
    return {
      ok: false,
      message: plainProviderError(label, res.ok ? 401 : res.status, body || res.statusText),
    };
  };
  try {
    switch (provider) {
      case "alchemy": {
        const rpc = await fetch(`https://eth-mainnet.g.alchemy.com/v2/${key}`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
          signal: AbortSignal.timeout(15000),
        });
        const rpcResult = await done(rpc, "");
        if (!rpcResult.ok) {
          return {
            ok: false,
            message: "Alchemy rejected this key (401 “Must be authenticated!”). "
              + "The saved value is not a current Alchemy API key for an app with Ethereum Mainnet enabled. Fix it like this: "
              + "dashboard.alchemy.com → Apps → open your app (or Create new app and enable Ethereum Mainnet + NFT API) → copy the API Key shown top-right (new keys start with alch_) → paste it here → Save. "
              + "Pasting the full HTTPS endpoint URL from the Endpoints tab also works — only the key part is saved. "
              + "If you regenerated the key in Alchemy, paste the new one; the old copy no longer works. Keys from Etherscan or other sites do not work here.",
          };
        }
        // RPC works — now prove the NFT API itself, so "NFT gallery ready"
        // is never claimed for an app where the NFT service is not enabled.
        const nft = await fetch(
          `https://eth-mainnet.g.alchemy.com/nft/v3/${key}/getNFTsForOwner`
          + "?owner=0x0000000000000000000000000000000000000000&pageSize=1",
          { signal: AbortSignal.timeout(15000) });
        if (!nft.ok) {
          const body = (await nft.text()).slice(0, 220);
          return {
            ok: false,
            message: `Alchemy key is valid for Ethereum RPC, but the NFT API answered HTTP ${nft.status}, so the NFT gallery cannot scan yet. `
              + "In dashboard.alchemy.com open this app and make sure Ethereum Mainnet and the NFT API service are enabled for it, then test again."
              + (body ? ` Provider said: ${body}` : ""),
          };
        }
        return {
          ok: true,
          message: "Alchemy key works — Ethereum mainnet RPC and NFT API both answered. The NFT gallery will scan connected addresses.",
        };
      }
      case "moralis": {
        const res = await fetch(
          "https://deep-index.moralis.io/api/v2.2/block/latest?chain=eth",
          { headers: { "X-API-Key": key, accept: "application/json" } });
        return done(res, "Moralis key works — NFT scanning ready.");
      }
      case "opensea": {
        const res = await fetch("https://api.opensea.io/api/v2/chain/ethereum", {
          headers: { "x-api-key": key, accept: "application/json" },
        });
        return done(res, "OpenSea key works — NFT scanning ready.");
      }
      case "resend": {
        const res = await fetch("https://api.resend.com/domains", {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(res, "Resend key works. Also save the From address (verified domain) so OTP emails can send.");
      }
      case "sendgrid": {
        const res = await fetch("https://api.sendgrid.com/v3/user/profile", {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(res, "SendGrid key works. Also save the From address (verified sender) so OTP emails can send.");
      }
      case "coingecko": {
        const res = await fetch("https://api.coingecko.com/api/v3/ping", {
          headers: { "x-cg-demo-api-key": key },
        });
        return done(res, "CoinGecko key works — market data now uses your key's higher limits.");
      }
      case "oneinch": {
        const res = await fetch("https://api.1inch.dev/swap/v6.0/1/healthcheck", {
          headers: { Authorization: `Bearer ${key}` },
        });
        return done(res, "1inch key works — Exchange can fetch real quotes and build swap transactions for your wallet to sign.");
      }
      case "zerox": {
        const res = await fetch(
          "https://api.0x.org/swap/permit2/price?chainId=1"
          + "&sellToken=0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"
          + "&buyToken=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48&sellAmount=100000000000000000",
          { headers: { "0x-api-key": key, "0x-version": "v2" } });
        return done(res, "0x key works — Exchange can fetch real quotes.");
      }
      case "jupiter": {
        const res = await fetch(
          "https://api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112"
          + "&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=100000000",
          { headers: { "x-api-key": key } });
        return done(res, "Jupiter key works — Solana swap quotes ready.");
      }
      case "reown": {
        const res = await fetch(
          `https://rpc.walletconnect.org/v1/?chainId=eip155:1&projectId=${encodeURIComponent(key)}`,
          {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
          });
        return done(res, "Reown Project ID works — WalletConnect sessions can start from Discover.");
      }
      case "moonpay": {
        const res = await fetch(
          `https://api.moonpay.com/v3/currencies?apiKey=${encodeURIComponent(key)}`);
        return done(res, "MoonPay publishable key works. Save the secret key too so checkout URLs can be signed server-side.");
      }
      case "transak": {
        const res = await fetch(
          "https://api.transak.com/api/v2/currencies/crypto-currencies");
        const base = await done(res, "Transak API reachable.");
        return base.ok
          ? { ok: true, message: "Transak API reachable. Full activation also needs your partner API secret + webhook secret saved below (partner approval/KYC at transak.com)." }
          : base;
      }
      case "safepay": case "safepay_secret": case "payfast": case "payfast_secret":
      case "moonpay_secret": case "moonpay_webhook":
      case "transak_secret": case "transak_webhook": case "email_from":
        return {
          ok: true,
          message: "Saved securely. This value is a secret/partner credential — it is verified when the first real checkout/session is created, and money is credited only on a verified provider webhook or admin confirmation. Partner account approval is also required (see steps).",
        };
      default:
        return { ok: false, message: "Unknown provider." };
    }
  } catch (e) {
    return {
      ok: false,
      message: `Could not reach the provider: ${e instanceof Error ? e.message : "network error"}. Check the key and try again.`,
    };
  }
}

export const Actions = {
  getBootstrap: defineAction({
    description: "Returns whether any account exists yet (first account becomes admin) and live market prices.",
    request: z.object({}),
    response: z.object({
      userCount: N, prices: z.array(priceShape), pkrPerUsd: NN,
      fetchedAt: NS, marketError: NS, global: globalShape,
      disabledNetworks: z.array(S), disabledTokens: z.array(S),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select({ c: sql<number>`count(*)` }).from(schema.users);
      const market = await fetchMarket(db, false);
      const dn = await getSetting(db, "disabled_networks", "[]");
      const dt = await getSetting(db, "disabled_tokens", "[]");
      return {
        userCount: row?.c ?? 0, prices: market.prices, pkrPerUsd: market.pkrPerUsd,
        fetchedAt: market.fetchedAt, marketError: market.error, global: market.global,
        disabledNetworks: JSON.parse(dn) as string[],
        disabledTokens: JSON.parse(dt) as string[],
      };
    },
  }),

  refreshMarket: defineAction({
    description: "Force-refreshes live crypto prices from CoinGecko and returns them with fetch time.",
    request: z.object({}),
    response: z.object({ prices: z.array(priceShape), pkrPerUsd: NN, fetchedAt: NS, marketError: NS, global: globalShape }),
    async handler(ctx) {
      const m = await fetchMarket(ctx.db<typeof schema>(), true);
      return { prices: m.prices, pkrPerUsd: m.pkrPerUsd, fetchedAt: m.fetchedAt, marketError: m.error, global: m.global };
    },
  }),

  getCryptoNews: defineAction({
    description: "Returns the latest real crypto news headlines from Cointelegraph and Decrypt RSS feeds, cached for 10 minutes with fetch time.",
    request: z.object({ force: B }),
    response: z.object({
      items: z.array(z.object({ title: S, link: S, source: S, publishedAt: S })),
      fetchedAt: NS, error: NS,
    }),
    async handler(ctx, args) {
      return fetchCryptoNews(ctx.db<typeof schema>(), args.force);
    },
  }),

  getPriceHistory: defineAction({
    description: "Returns real CoinGecko price history points for one coin and range (1, 7, 30 or 365 days).",
    request: z.object({ coinId: S.min(2).max(60), days: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)]) }),
    response: z.object({
      points: z.array(z.object({ t: N, price: N })), fetchedAt: NS, error: NS,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (!COIN_IDS.includes(args.coinId)) throw new Error("Unknown coin.");
      const [cached] = await db.select().from(schema.chartCache)
        .where(and(eq(schema.chartCache.coinId, args.coinId), eq(schema.chartCache.days, args.days)))
        .orderBy(desc(schema.chartCache.id)).limit(1);
      // Live charts: 24H refreshes every minute, 7D every 5 minutes,
      // longer ranges every 30 minutes. Cache only shields rate limits.
      const staleMs = args.days === 1 ? 60_000
        : args.days === 7 ? 5 * 60_000 : 30 * 60_000;
      if (cached && Date.now() - cached.fetchedAt.getTime() < staleMs) {
        return { points: JSON.parse(cached.pointsJson) as { t: number; price: number }[],
          fetchedAt: cached.fetchedAt.toISOString(), error: null };
      }
      try {
        const cgKey = await getProviderKey(db, "coingecko").catch(() => null);
        const res = await fetch(
          `https://api.coingecko.com/api/v3/coins/${args.coinId}/market_chart?vs_currency=usd&days=${args.days}`,
          {
            signal: AbortSignal.timeout(15000),
            headers: cgKey ? { "x-cg-demo-api-key": cgKey } : {},
          });
        if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
        const j = (await res.json()) as { prices?: [number, number][] };
        let points = (j.prices ?? []).map(([t, price]) => ({ t, price }));
        if (points.length > 220) {
          const step = Math.ceil(points.length / 220);
          points = points.filter((_, i) => i % step === 0);
        }
        await db.insert(schema.chartCache).values({
          coinId: args.coinId, days: args.days, pointsJson: JSON.stringify(points), fetchedAt: new Date(),
        });
        return { points, fetchedAt: new Date().toISOString(), error: null };
      } catch (e) {
        if (cached) {
          return { points: JSON.parse(cached.pointsJson) as { t: number; price: number }[],
            fetchedAt: cached.fetchedAt.toISOString(),
            error: `Chart refresh failed (${e instanceof Error ? e.message : "network"}); showing last fetched chart.` };
        }
        return { points: [], fetchedAt: null,
          error: `Price history unavailable right now (${e instanceof Error ? e.message : "network error"}).` };
      }
    },
  }),

  register: defineAction({
    description: "Creates a real SecureWallet account with hashed password; the first account becomes admin. Returns session token and one-time recovery code.",
    request: z.object({
      name: S.trim().min(2).max(80),
      username: S.trim().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, "Username: letters, numbers, underscore only."),
      email: S.trim().email().max(120),
      password: S.min(8).max(128),
      country: S.trim().length(2).default("PK"),
      phone: S.trim().max(24).default(""),
      device: S.max(120).default(""),
    }),
    response: z.object({ token: S, user: userShape, recoveryCode: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const email = args.email.toLowerCase();
      const username = args.username.toLowerCase();
      const existing = await db.select().from(schema.users)
        .where(sql`lower(${schema.users.email}) = ${email} or lower(${schema.users.username}) = ${username}`);
      if (existing.length) throw new Error("An account with this email or username already exists.");
      const country = COUNTRIES.find((c) => c.code === args.country.toUpperCase());
      if (!country) throw new Error("Select your country from the list.");
      const phone = args.phone.replace(/[\s()-]/g, "");
      if (phone && !/^\+?\d{7,15}$/.test(phone)) {
        throw new Error("Phone number looks wrong. Use digits with country code, e.g. +923001234567 — or leave it empty, it is optional.");
      }
      const [countRow] = await db.select({ c: sql<number>`count(*)` }).from(schema.users);
      const isFirst = (countRow?.c ?? 0) === 0;
      const passSalt = randHex(16);
      const recoveryCode = `SW-${randHex(4).toUpperCase()}-${randHex(4).toUpperCase()}-${randHex(4).toUpperCase()}`;
      const recoverySalt = randHex(16);
      let walletId = "";
      for (let i = 0; i < 10; i++) {
        walletId = `SW${String(Math.floor(10000000 + (parseInt(randHex(4), 16) % 90000000)))}`;
        const [dupe] = await db.select().from(schema.users).where(eq(schema.users.walletId, walletId));
        if (!dupe) break;
      }
      const [user] = await db.insert(schema.users).values({
        name: args.name, username, email, country: country.code, phone,
        passHash: await pbkdf2(args.password, passSalt), passSalt,
        role: isFirst ? "admin" : "user", walletId,
        recoveryHash: await pbkdf2(recoveryCode, recoverySalt), recoverySalt,
        lastLoginAt: new Date(),
      }).returning();
      if (!user) throw new Error("Registration failed.");
      const token = await newSession(db, user.id, args.device);
      await audit(db, user.id, "register", `${email} registered${isFirst ? " as first account (admin)" : ""}`);
      await notify(db, user.id, "Welcome to SecureWallet",
        `Your wallet ID is ${walletId}. Set a transaction PIN in Security before sending money.`, "security");
      ctx.invalidateQueries();
      return { token, user: publicUser(user), recoveryCode };
    },
  }),

  login: defineAction({
    description: "Logs in with email/username + password (and TOTP code if 2FA is on). Locks the account after repeated failures.",
    request: z.object({
      identifier: S.trim().min(3).max(120), password: S.min(1).max(128),
      totp: S.max(10).default(""), device: S.max(120).default(""),
    }),
    response: z.object({ token: S, user: userShape }),
    async handler(ctx, args) {
      return authenticate(ctx.db<typeof schema>(), args, false);
    },
  }),

  adminLogin: defineAction({
    description: "Separate admin-console sign-in: same credential, lockout and TOTP checks as login, but only an admin-role account gets a session. Normal user accounts are refused and the attempt is logged.",
    request: z.object({
      identifier: S.trim().min(3).max(120), password: S.min(1).max(128),
      totp: S.max(10).default(""), device: S.max(120).default(""),
    }),
    response: z.object({ token: S, user: userShape }),
    async handler(ctx, args) {
      return authenticate(ctx.db<typeof schema>(), args, true);
    },
  }),

  resetPassword: defineAction({
    description: "Resets the password using the one-time recovery code issued at signup; revokes all sessions.",
    request: z.object({
      email: S.trim().email().max(120), recoveryCode: S.trim().min(8).max(60),
      newPassword: S.min(8).max(128),
    }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [user] = await db.select().from(schema.users)
        .where(sql`lower(${schema.users.email}) = ${args.email.toLowerCase()}`);
      if (!user) throw new Error("No account with that email.");
      const ok = timingSafeEq(
        await pbkdf2(args.recoveryCode.toUpperCase(), user.recoverySalt), user.recoveryHash);
      if (!ok) {
        await secEvent(db, user.id, "failed_recovery", "Wrong recovery code used for password reset");
        throw new Error("Wrong recovery code.");
      }
      const passSalt = randHex(16);
      const recoverySalt = randHex(16);
      const newRecovery = `SW-${randHex(4).toUpperCase()}-${randHex(4).toUpperCase()}-${randHex(4).toUpperCase()}`;
      await db.batch([
        db.update(schema.users).set({
          passHash: await pbkdf2(args.newPassword, passSalt), passSalt,
          recoveryHash: await pbkdf2(newRecovery, recoverySalt), recoverySalt,
          failedLogins: 0, lockedUntil: null,
        }).where(eq(schema.users.id, user.id)),
        db.update(schema.sessions).set({ revoked: 1 }).where(eq(schema.sessions.userId, user.id)),
      ]);
      await secEvent(db, user.id, "password_reset", "Password reset with recovery code; all sessions revoked");
      await notify(db, user.id, "Password changed", "Your password was reset with your recovery code.", "security");
      return { ok: true, message: `Password reset. Your NEW recovery code is ${newRecovery} — save it now, the old one no longer works.` };
    },
  }),

  me: defineAction({
    description: "Returns the signed-in user's profile, PKR balance, totals, unread notification count and favorites.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      user: userShape, balancePaisa: N, totalReceivedPaisa: N, totalSentPaisa: N,
      unread: N, favorites: z.array(S),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const entries = await db.select().from(schema.ledger)
        .where(eq(schema.ledger.accountKey, `user:${user.id}`));
      let bal = 0, received = 0, sent = 0;
      for (const e of entries) {
        bal += e.amountPaisa;
        if (e.amountPaisa > 0) received += e.amountPaisa;
        else sent += -e.amountPaisa;
      }
      const [unreadRow] = await db.select({ c: sql<number>`count(*)` }).from(schema.notifications)
        .where(and(eq(schema.notifications.userId, user.id), eq(schema.notifications.isRead, 0)));
      const favs = await db.select().from(schema.favorites).where(eq(schema.favorites.userId, user.id));
      return {
        user: publicUser(user), balancePaisa: bal, totalReceivedPaisa: received,
        totalSentPaisa: sent, unread: unreadRow?.c ?? 0,
        favorites: favs.map((f) => f.tokenKey),
      };
    },
  }),

  logout: defineAction({
    description: "Revokes the current session.",
    request: z.object({ ...tokenArg, allDevices: B.default(false) }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      if (args.allDevices) {
        await db.update(schema.sessions).set({ revoked: 1 }).where(eq(schema.sessions.userId, user.id));
        await secEvent(db, user.id, "logout_all", "Logged out from all devices");
      } else {
        await db.update(schema.sessions).set({ revoked: 1 })
          .where(eq(schema.sessions.tokenHash, await sha256(args.token)));
      }
      return { ok: true };
    },
  }),

  mySessions: defineAction({
    description: "Lists the user's active sessions/devices.",
    request: z.object({ ...tokenArg }),
    response: z.object({ sessions: z.array(z.object({
      id: N, device: S, createdAt: S, expiresAt: S, current: B })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const hash = await sha256(args.token);
      const rows = await db.select().from(schema.sessions)
        .where(and(eq(schema.sessions.userId, user.id), eq(schema.sessions.revoked, 0)))
        .orderBy(desc(schema.sessions.id));
      return { sessions: rows.filter((r) => r.expiresAt.getTime() > Date.now()).map((r) => ({
        id: r.id, device: r.device || "Unknown device",
        createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(),
        current: r.tokenHash === hash,
      })) };
    },
  }),

  revokeSession: defineAction({
    description: "Revokes one of the user's sessions by id.",
    request: z.object({ ...tokenArg, sessionId: N.int().positive() }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      await db.update(schema.sessions).set({ revoked: 1 })
        .where(and(eq(schema.sessions.id, args.sessionId), eq(schema.sessions.userId, user.id)));
      return { ok: true };
    },
  }),

  updateProfile: defineAction({
    description: "Updates name, country, optional phone and preferences (theme, language, notification toggles, currency display). Country decides which local banks show in P2P.",
    request: z.object({
      ...tokenArg, name: S.trim().min(2).max(80), prefs: S.max(2000),
      country: S.trim().length(2).optional(), phone: S.trim().max(24).optional(),
    }),
    response: z.object({ user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      JSON.parse(args.prefs); // validate JSON
      let country = user.country || "PK";
      if (args.country) {
        const hit = COUNTRIES.find((c) => c.code === args.country!.toUpperCase());
        if (!hit) throw new Error("Select your country from the list.");
        country = hit.code;
      }
      let phone = user.phone || "";
      if (args.phone !== undefined) {
        phone = args.phone.replace(/[\s()-]/g, "");
        if (phone && !/^\+?\d{7,15}$/.test(phone)) {
          throw new Error("Phone number looks wrong. Use digits with country code, e.g. +923001234567 — or leave it empty, it is optional.");
        }
      }
      const [updated] = await db.update(schema.users)
        .set({ name: args.name, prefs: args.prefs, country, phone })
        .where(eq(schema.users.id, user.id)).returning();
      return { user: publicUser(updated ?? user) };
    },
  }),

  changePassword: defineAction({
    description: "Changes password after verifying the current one; revokes other sessions.",
    request: z.object({ ...tokenArg, currentPassword: S.min(1).max(128), newPassword: S.min(8).max(128) }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      if (!timingSafeEq(await pbkdf2(args.currentPassword, user.passSalt), user.passHash)) {
        throw new Error("Current password is wrong.");
      }
      const passSalt = randHex(16);
      await db.update(schema.users)
        .set({ passHash: await pbkdf2(args.newPassword, passSalt), passSalt })
        .where(eq(schema.users.id, user.id));
      const hash = await sha256(args.token);
      const others = await db.select().from(schema.sessions)
        .where(and(eq(schema.sessions.userId, user.id), eq(schema.sessions.revoked, 0)));
      for (const s of others) {
        if (s.tokenHash !== hash) {
          await db.update(schema.sessions).set({ revoked: 1 }).where(eq(schema.sessions.id, s.id));
        }
      }
      await secEvent(db, user.id, "password_changed", "Password changed; other sessions revoked");
      await notify(db, user.id, "Password changed", "Your SecureWallet password was changed.", "security");
      return { ok: true };
    },
  }),

  setPin: defineAction({
    description: "Sets or changes the 4-6 digit transaction PIN (current password required). Failures return ok:false with the specific reason in error.",
    request: z.object({ ...tokenArg, password: S.min(1).max(128), pin: S.regex(/^\d{4,6}$/, "PIN must be 4-6 digits.") }),
    response: z.object({ ok: B, hasPin: B, error: NS }),
    async handler(ctx, args) {
      // Return the specific reason instead of throwing: a thrown crash is
      // masked by the client runtime as a generic "Something went wrong",
      // which left users unable to tell a wrong password from a server fault.
      const fail = (error: string) => ({ ok: false, hasPin: false, error });
      try {
        const db = ctx.db<typeof schema>();
        let user: UserRow;
        try {
          user = await requireUser(ctx, args.token);
        } catch (e) {
          return fail(e instanceof Error ? e.message : "Session expired. Please log in again.");
        }
        if (weakPin(args.pin)) {
          return fail("That PIN is too easy to guess. Avoid repeats (1111) and sequences (1234, 4321).");
        }
        const pinSalt = randHex(16);
        // Verify the password and hash the PIN at the same time so the two
        // PBKDF2 runs do not stack into one long request.
        const [passwordHash, pinHash] = await Promise.all([
          pbkdf2(args.password, user.passSalt),
          pbkdf2(args.pin, pinSalt),
        ]);
        if (!timingSafeEq(passwordHash, user.passHash)) {
          return fail("Password is wrong. Enter the same password you use to log in — check Caps Lock and remove any extra spaces.");
        }
        await db.update(schema.users)
          .set({ pinHash, pinSalt })
          .where(eq(schema.users.id, user.id));
        const [saved] = await db.select({ pinHash: schema.users.pinHash })
          .from(schema.users).where(eq(schema.users.id, user.id));
        if (!saved?.pinHash) {
          return fail("PIN could not be saved to your account. Please try again.");
        }
        // Best effort only: the PIN is already saved, so a logging or
        // notification failure must not report the whole save as failed.
        await secEvent(db, user.id, "pin_set", "Transaction PIN set/changed").catch(() => undefined);
        await notify(db, user.id, "Transaction PIN set",
          "Your transaction PIN was set/changed. If this was not you, change your password immediately.", "security")
          .catch(() => undefined);
        return { ok: true, hasPin: true, error: null };
      } catch (e) {
        const detail = (e instanceof Error ? e.message : String(e))
          .replace(/^Error:\s*/, "").split("\n")[0]?.slice(0, 300) ?? "";
        return fail(detail
          ? `PIN could not be saved: ${detail}`
          : "PIN could not be saved. Please try again.");
      }
    },
  }),

  setupTotp: defineAction({
    description: "Generates a TOTP secret for authenticator-app 2FA enrollment (not enabled until verified).",
    request: z.object({ ...tokenArg }),
    response: z.object({ secret: S, otpauthUrl: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      if (user.totpEnabled === 1) {
        throw new Error("2FA is already on. Disable it first (password required) if you want to set it up again with a new authenticator.");
      }
      const secret = base32Encode(unhex(randHex(20)));
      await db.update(schema.users).set({ totpSecret: secret, totpEnabled: 0 })
        .where(eq(schema.users.id, user.id));
      return {
        secret,
        otpauthUrl: `otpauth://totp/SecureWallet:${encodeURIComponent(user.email)}?secret=${secret}&issuer=SecureWallet`,
      };
    },
  }),

  enableTotp: defineAction({
    description: "Verifies an authenticator code and enables 2FA.",
    request: z.object({ ...tokenArg, code: S.trim().min(6).max(10) }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      if (!user.totpSecret) throw new Error("Start 2FA setup first: tap “Set up authenticator app”, scan the QR code, then enter the 6-digit code.");
      if (!(await verifyTotp(user.totpSecret, args.code))) {
        throw new Error("Wrong code. Enter the current 6-digit code from the SecureWallet entry in your authenticator app (it changes every 30 seconds). If you tapped setup again after scanning, scan the newest QR code — older ones no longer work.");
      }
      await db.update(schema.users).set({ totpEnabled: 1 }).where(eq(schema.users.id, user.id));
      await secEvent(db, user.id, "totp_enabled", "Two-factor authentication enabled");
      await notify(db, user.id, "2FA enabled", "Authenticator two-factor authentication is now on.", "security");
      return { ok: true };
    },
  }),

  disableTotp: defineAction({
    description: "Disables 2FA after password verification.",
    request: z.object({ ...tokenArg, password: S.min(1).max(128) }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      if (!timingSafeEq(await pbkdf2(args.password, user.passSalt), user.passHash)) {
        throw new Error("Password is wrong.");
      }
      await db.update(schema.users).set({ totpEnabled: 0, totpSecret: null })
        .where(eq(schema.users.id, user.id));
      await secEvent(db, user.id, "totp_disabled", "Two-factor authentication disabled");
      return { ok: true };
    },
  }),

  searchRecipient: defineAction({
    description: "Finds a SecureWallet recipient by wallet ID, username, or email for P2P transfer.",
    request: z.object({ ...tokenArg, query: S.trim().min(3).max(120) }),
    response: z.object({ found: B, name: NS, username: NS, walletId: NS }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const q = args.query.toLowerCase();
      const [target] = await db.select().from(schema.users).where(sql`
        lower(${schema.users.walletId}) = ${q} or lower(${schema.users.username}) = ${q}
        or lower(${schema.users.email}) = ${q}`);
      if (!target || target.id === me.id) return { found: false, name: null, username: null, walletId: null };
      return { found: true, name: target.name, username: target.username, walletId: target.walletId };
    },
  }),

  p2pSend: defineAction({
    description: "Sends PKR to another SecureWallet user: PIN-verified, balance/limit/freeze checked, double-entry ledger, idempotent.",
    request: z.object({
      ...tokenArg,
      recipient: S.trim().min(3).max(120),
      amountPaisa: N.int().positive().max(1_000_000_000),
      pin: S.regex(/^\d{4,6}$/),
      note: S.max(200).default(""),
      viaQr: B.default(false),
      idempotencyKey: S.min(8).max(80),
    }),
    response: z.object({ tx: txShape, balancePaisa: N }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const [dupe] = await db.select().from(schema.transactions)
        .where(eq(schema.transactions.idempotencyKey, args.idempotencyKey));
      if (dupe && dupe.userId === me.id) {
        return { tx: publicTx(dupe), balancePaisa: await balancePaisa(db, me.id) };
      }
      await verifyPin(db, me, args.pin, "P2P transfer");
      if (me.walletFrozen === 1) throw new Error(`Your wallet is frozen${me.freezeReason ? `: ${me.freezeReason}` : ""}. Contact the administrator.`);
      const q = args.recipient.toLowerCase();
      const [target] = await db.select().from(schema.users).where(sql`
        lower(${schema.users.walletId}) = ${q} or lower(${schema.users.username}) = ${q}
        or lower(${schema.users.email}) = ${q}`);
      if (!target) throw new Error("That person does not have a SecureWallet account yet. Invite them from the Send screen, or check the wallet ID / username / email.");
      if (target.id === me.id) throw new Error("That is your own account — you cannot send money to yourself. Pick another recipient.");
      if (target.status === "suspended") throw new Error("Recipient account is suspended.");
      if (target.walletFrozen === 1) throw new Error("Recipient wallet is frozen.");
      const feeBps = Number(await getSetting(db, "p2p_fee_bps", "0"));
      const fee = Math.floor((args.amountPaisa * feeBps) / 10000);
      const dailyLimit = Number(await getSetting(db, "daily_limit_paisa", "100000000"));
      const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
      const sentToday = await db.select().from(schema.ledger).where(and(
        eq(schema.ledger.accountKey, `user:${me.id}`),
        gte(schema.ledger.createdAt, dayStart)));
      const sentSum = sentToday.filter((e) => e.amountPaisa < 0)
        .reduce((s, e) => s - e.amountPaisa, 0);
      if (sentSum + args.amountPaisa + fee > dailyLimit) {
        throw new Error(`Daily limit reached: you can send ${pkr(dailyLimit)} per day and have already sent ${pkr(sentSum)} today. Try a smaller amount or tomorrow.`);
      }
      const bal = await balancePaisa(db, me.id);
      if (bal < args.amountPaisa + fee) {
        throw new Error(`Insufficient balance. You have ${pkr(bal)}${fee ? `, fee is ${pkr(fee)}` : ""}.`);
      }
      const txRef = ref("SWP2P");
      const type = args.viaQr ? "qr_payment" : "p2p_sent";
      const writes: BatchItem<"sqlite">[] = [
        db.insert(schema.ledger).values([
          { txRef, accountKey: `user:${me.id}`, userId: me.id, amountPaisa: -(args.amountPaisa + fee), kind: type },
          { txRef, accountKey: `user:${target.id}`, userId: target.id, amountPaisa: args.amountPaisa, kind: "p2p_received" },
          ...(fee > 0 ? [{ txRef, accountKey: "fees", userId: null, amountPaisa: fee, kind: "fee" }] : []),
        ]),
        db.insert(schema.transactions).values({
          ref: txRef, userId: me.id, counterpartyId: target.id,
          counterpartyLabel: `${target.name} (${target.walletId})`, type,
          amountText: pkr(args.amountPaisa), amountPaisa: -args.amountPaisa, feePaisa: fee,
          status: "confirmed", note: args.note, idempotencyKey: args.idempotencyKey,
        }),
        db.insert(schema.transactions).values({
          ref: `${txRef}-R`, userId: target.id, counterpartyId: me.id,
          counterpartyLabel: `${me.name} (${me.walletId})`, type: "p2p_received",
          amountText: pkr(args.amountPaisa), amountPaisa: args.amountPaisa, feePaisa: 0,
          status: "confirmed", note: args.note,
        }),
        db.insert(schema.notifications).values([
          { userId: me.id, title: "Money sent", body: `${pkr(args.amountPaisa)} sent to ${target.name} (${target.walletId}). Ref ${txRef}`, kind: "money" },
          { userId: target.id, title: "Money received", body: `${pkr(args.amountPaisa)} received from ${me.name} (${me.walletId}). Ref ${txRef}`, kind: "money" },
        ]),
      ];
      const [first, ...rest] = writes;
      if (first) await db.batch([first, ...rest]);
      if (args.amountPaisa >= 50_000_00) {
        await secEvent(db, me.id, "large_transfer", `${pkr(args.amountPaisa)} to ${target.walletId} (${txRef})`);
      }
      const [tx] = await db.select().from(schema.transactions).where(eq(schema.transactions.ref, txRef));
      ctx.invalidateQueries();
      return { tx: publicTx(tx as typeof schema.transactions.$inferSelect), balancePaisa: bal - args.amountPaisa - fee };
    },
  }),

  createMoneyRequest: defineAction({
    description: "Creates a fiat deposit or withdrawal request for admin review (no payment provider is configured; nothing is credited until an admin verifies and approves).",
    request: z.object({
      ...tokenArg, kind: z.enum(["deposit", "withdrawal"]),
      amountPaisa: N.int().positive().max(1_000_000_000),
      method: S.trim().min(2).max(80), details: S.max(500).default(""),
      pin: S.regex(/^\d{4,6}$/).optional(),
    }),
    response: z.object({ id: N, status: S, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      if (me.walletFrozen === 1) throw new Error("Your wallet is frozen.");
      if (args.kind === "withdrawal") {
        if (!args.pin) throw new Error("Enter your transaction PIN to request a withdrawal.");
        await verifyPin(db, me, args.pin, "withdrawal request");
        const bal = await balancePaisa(db, me.id);
        if (bal < args.amountPaisa) throw new Error(`Insufficient balance. You have ${pkr(bal)}.`);
      }
      const [row] = await db.insert(schema.moneyRequests).values({
        userId: me.id, kind: args.kind, amountPaisa: args.amountPaisa,
        method: args.method, details: args.details,
      }).returning();
      await audit(db, me.id, `${args.kind}_request`, `${pkr(args.amountPaisa)} via ${args.method}`);
      return {
        id: row?.id ?? 0, status: "pending",
        message: args.kind === "deposit"
          ? "Deposit request submitted. No payment provider is connected yet, so an admin must verify your payment and approve before your balance is credited."
          : "Withdrawal request submitted for admin review. Funds are deducted only when the admin approves and pays out.",
      };
    },
  }),

  myMoneyRequests: defineAction({
    description: "Lists the user's deposit/withdrawal requests with statuses.",
    request: z.object({ ...tokenArg }),
    response: z.object({ requests: z.array(z.object({
      id: N, kind: S, amountPaisa: N, method: S, details: S, status: S,
      adminNote: S, createdAt: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.moneyRequests)
        .where(eq(schema.moneyRequests.userId, me.id))
        .orderBy(desc(schema.moneyRequests.id)).limit(50);
      return { requests: rows.map((r) => ({
        id: r.id, kind: r.kind, amountPaisa: r.amountPaisa, method: r.method,
        details: r.details, status: r.status, adminNote: r.adminNote,
        createdAt: r.createdAt.toISOString(),
      })) };
    },
  }),

  myTransactions: defineAction({
    description: "Lists the user's transactions, optionally filtered (all, deposits, withdrawals, transfers, crypto, pending, failed).",
    request: z.object({ ...tokenArg, filter: S.max(30).default("all"), limit: N.int().min(1).max(200).default(100) }),
    response: z.object({ transactions: z.array(txShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.transactions)
        .where(eq(schema.transactions.userId, me.id))
        .orderBy(desc(schema.transactions.id)).limit(300);
      const f = args.filter;
      const filtered = rows.filter((t) => {
        switch (f) {
          case "deposits": return t.type === "deposit" || t.type === "admin_credit";
          case "withdrawals": return t.type === "withdrawal" || t.type === "admin_debit";
          case "transfers": return ["p2p_sent", "p2p_received", "qr_payment"].includes(t.type);
          case "crypto": return t.type.startsWith("crypto") || ["swap", "buy", "sell"].includes(t.type);
          case "pending": return ["initiated", "awaiting_authorization", "processing", "pending_confirmation"].includes(t.status);
          case "failed": return ["failed", "rejected"].includes(t.status);
          case "completed": return t.status === "confirmed";
          default: return true;
        }
      }).slice(0, args.limit);
      return { transactions: filtered.map(publicTx) };
    },
  }),

  notifications: defineAction({
    description: "Lists the user's notifications, newest first.",
    request: z.object({ ...tokenArg }),
    response: z.object({ notifications: z.array(z.object({
      id: N, title: S, body: S, kind: S, isRead: B, createdAt: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.notifications)
        .where(eq(schema.notifications.userId, me.id))
        .orderBy(desc(schema.notifications.id)).limit(100);
      return { notifications: rows.map((r) => ({
        id: r.id, title: r.title, body: r.body, kind: r.kind,
        isRead: r.isRead === 1, createdAt: r.createdAt.toISOString(),
      })) };
    },
  }),

  markNotificationsRead: defineAction({
    description: "Marks all of the user's notifications as read.",
    request: z.object({ ...tokenArg }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await db.update(schema.notifications).set({ isRead: 1 })
        .where(eq(schema.notifications.userId, me.id));
      return { ok: true };
    },
  }),

  toggleFavorite: defineAction({
    description: "Toggles a favorite token for the user.",
    request: z.object({ ...tokenArg, tokenKey: S.max(60) }),
    response: z.object({ favorites: z.array(S) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      if (!tokenByKey(args.tokenKey)) throw new Error("Unknown token.");
      const [existing] = await db.select().from(schema.favorites).where(and(
        eq(schema.favorites.userId, me.id), eq(schema.favorites.tokenKey, args.tokenKey)));
      if (existing) await db.delete(schema.favorites).where(eq(schema.favorites.id, existing.id));
      else await db.insert(schema.favorites).values({ userId: me.id, tokenKey: args.tokenKey });
      const favs = await db.select().from(schema.favorites).where(eq(schema.favorites.userId, me.id));
      return { favorites: favs.map((f) => f.tokenKey) };
    },
  }),

  connectWallet: defineAction({
    description: "Saves the user's own public address for a network (watch/receive only; never asks for seed phrase or private key).",
    request: z.object({ ...tokenArg, networkKey: S.max(40), address: S.trim().min(8).max(120), label: S.max(60).default("") }),
    response: z.object({ id: N }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const net = networkByKey(args.networkKey);
      if (!net) throw new Error("Unknown network.");
      if (!validAddress(net.family, args.address)) throw new Error(`That is not a valid ${net.name} address.`);
      const [dupe] = await db.select().from(schema.connectedWallets).where(and(
        eq(schema.connectedWallets.userId, me.id),
        eq(schema.connectedWallets.networkKey, args.networkKey),
        eq(schema.connectedWallets.address, args.address)));
      if (dupe) return { id: dupe.id };
      const [row] = await db.insert(schema.connectedWallets).values({
        userId: me.id, networkKey: args.networkKey, address: args.address, label: args.label,
      }).returning();
      await audit(db, me.id, "wallet_connected", `${net.name} address ${args.address.slice(0, 10)}…`);
      return { id: row?.id ?? 0 };
    },
  }),

  removeWallet: defineAction({
    description: "Removes a connected address from the user's list.",
    request: z.object({ ...tokenArg, id: N.int().positive() }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await db.delete(schema.connectedWallets).where(and(
        eq(schema.connectedWallets.id, args.id), eq(schema.connectedWallets.userId, me.id)));
      return { ok: true };
    },
  }),

  myWallets: defineAction({
    description: "Lists connected addresses with live on-chain balances read from each mainnet.",
    request: z.object({ ...tokenArg }),
    response: z.object({ wallets: z.array(z.object({
      id: N, networkKey: S, address: S, label: S,
      balances: z.array(z.object({ amount: S, amountNum: N, symbol: S, tokenKey: S })),
      error: NS,
    })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.connectedWallets)
        .where(eq(schema.connectedWallets.userId, me.id))
        .orderBy(desc(schema.connectedWallets.id));
      const wallets = await Promise.all(rows.map(async (r) => {
        try {
          const balances = await chainBalances(r.networkKey, r.address);
          return { id: r.id, networkKey: r.networkKey, address: r.address, label: r.label, balances, error: null };
        } catch (e) {
          return { id: r.id, networkKey: r.networkKey, address: r.address, label: r.label,
            balances: [], error: e instanceof Error ? e.message : "Balance read failed." };
        }
      }));
      return { wallets };
    },
  }),

  checkBalance: defineAction({
    description: "Reads the real on-chain balance of any address on a configured mainnet.",
    request: z.object({ networkKey: S.max(40), address: S.trim().min(8).max(120) }),
    response: z.object({
      balances: z.array(z.object({ amount: S, amountNum: N, symbol: S, tokenKey: S })),
      error: NS,
    }),
    async handler(_ctx, args) {
      try {
        return { balances: await chainBalances(args.networkKey, args.address), error: null };
      } catch (e) {
        return { balances: [], error: e instanceof Error ? e.message : "Balance read failed." };
      }
    },
  }),

  estimateFee: defineAction({
    description: "Estimates the current network fee for a simple native transfer on an EVM mainnet (live gas price).",
    request: z.object({ networkKey: S.max(40) }),
    response: z.object({ gasPriceGwei: NN, feeNative: NS, symbol: S, error: NS }),
    async handler(_ctx, args) {
      const net = networkByKey(args.networkKey);
      if (!net) throw new Error("Unknown network.");
      if (net.family !== "evm") {
        return { gasPriceGwei: null, feeNative: null, symbol: net.native,
          error: `Fee estimation for ${net.name} is shown by your signing wallet at send time.` };
      }
      try {
        const oracle = (await routescan(args.networkKey,
          { module: "gastracker", action: "gasoracle" })) as { ProposeGasPrice?: string };
        const gp = BigInt(oracle.ProposeGasPrice ?? "0");
        const feeWei = gp * 21000n;
        return {
          gasPriceGwei: Number(gp) / 1e9,
          feeNative: unitsToDecimal(feeWei, 18), symbol: net.native, error: null,
        };
      } catch (e) {
        return { gasPriceGwei: null, feeNative: null, symbol: net.native,
          error: e instanceof Error ? e.message : "Fee estimate failed." };
      }
    },
  }),

  recordCryptoTx: defineAction({
    description: "Records a crypto transaction hash the user broadcast from their own wallet, then verifies it on-chain.",
    request: z.object({
      ...tokenArg, networkKey: S.max(40), hash: S.trim().min(20).max(120),
      direction: z.enum(["sent", "received"]), asset: S.max(20), amountText: S.max(60).default(""),
      counterpartyLabel: S.max(120).default(""),
    }),
    response: z.object({ tx: txShape, detail: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const net = networkByKey(args.networkKey);
      if (!net) throw new Error("Unknown network.");
      let status = "pending_confirmation";
      let detail = "Recorded. Verification pending.";
      try {
        const v = await verifyOnChain(args.networkKey, args.hash);
        status = v.status; detail = v.detail;
      } catch (e) {
        detail = `Recorded, but on-chain verification failed right now: ${e instanceof Error ? e.message : "RPC error"}`;
      }
      const [tx] = await db.insert(schema.transactions).values({
        ref: ref("SWCRYPTO"), userId: me.id,
        counterpartyLabel: args.counterpartyLabel,
        type: args.direction === "sent" ? "crypto_sent" : "crypto_received",
        asset: args.asset, network: net.name, amountText: args.amountText,
        status, hash: args.hash, note: detail,
      }).returning();
      if (!tx) throw new Error("Could not record transaction.");
      await notify(db, me.id, `Crypto ${args.direction} recorded`,
        `${args.asset} on ${net.name}: ${detail}`, "crypto");
      ctx.invalidateQueries();
      return { tx: publicTx(tx), detail };
    },
  }),

  verifyCryptoTx: defineAction({
    description: "Re-checks a recorded crypto transaction hash on-chain and updates its status.",
    request: z.object({ ...tokenArg, txId: N.int().positive() }),
    response: z.object({ tx: txShape, detail: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const [tx] = await db.select().from(schema.transactions).where(and(
        eq(schema.transactions.id, args.txId), eq(schema.transactions.userId, me.id)));
      if (!tx || !tx.hash) throw new Error("Transaction not found.");
      const net = NETWORKS.find((n) => n.name === tx.network);
      if (!net) throw new Error("Network not recognized.");
      const v = await verifyOnChain(net.key, tx.hash);
      const [updated] = await db.update(schema.transactions)
        .set({ status: v.status, note: v.detail })
        .where(eq(schema.transactions.id, tx.id)).returning();
      return { tx: publicTx(updated ?? tx), detail: v.detail };
    },
  }),

  // ---------- admin (RBAC enforced in every handler) ----------
  adminOverview: defineAction({
    description: "Admin: real platform totals from the database (users, balances, transactions, pending requests, security flags).",
    request: z.object({ ...tokenArg }),
    response: z.object({
      totalUsers: N, activeUsers: N, suspendedUsers: N, frozenWallets: N,
      totalBalancePaisa: N, fiatTxCount: N, cryptoTxCount: N,
      pendingDeposits: N, pendingWithdrawals: N, securityFlags: N,
      treasuryPaisa: N, feesPaisa: N,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const allUsers = await db.select().from(schema.users);
      const allTx = await db.select().from(schema.transactions);
      const ledgerRows = await db.select().from(schema.ledger);
      const reqs = await db.select().from(schema.moneyRequests)
        .where(eq(schema.moneyRequests.status, "pending"));
      const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      const flags = await db.select().from(schema.securityEvents)
        .where(gte(schema.securityEvents.createdAt, weekAgo));
      const sumAcct = (key: string) => ledgerRows.filter((e) => e.accountKey === key)
        .reduce((s, e) => s + e.amountPaisa, 0);
      return {
        totalUsers: allUsers.length,
        activeUsers: allUsers.filter((u) => u.status === "active").length,
        suspendedUsers: allUsers.filter((u) => u.status === "suspended").length,
        frozenWallets: allUsers.filter((u) => u.walletFrozen === 1).length,
        totalBalancePaisa: ledgerRows.filter((e) => e.accountKey.startsWith("user:"))
          .reduce((s, e) => s + e.amountPaisa, 0),
        fiatTxCount: allTx.filter((t) => !t.type.startsWith("crypto")).length,
        cryptoTxCount: allTx.filter((t) => t.type.startsWith("crypto")).length,
        pendingDeposits: reqs.filter((r) => r.kind === "deposit").length,
        pendingWithdrawals: reqs.filter((r) => r.kind === "withdrawal").length,
        securityFlags: flags.length,
        treasuryPaisa: sumAcct("treasury"), feesPaisa: sumAcct("fees"),
      };
    },
  }),

  adminUsers: defineAction({
    description: "Admin: search/list users with balances.",
    request: z.object({ ...tokenArg, query: S.max(120).default("") }),
    response: z.object({ users: z.array(z.object({
      id: N, name: S, username: S, email: S, role: S, status: S, walletId: S,
      walletFrozen: B, freezeReason: NS, balancePaisa: N, createdAt: S,
      lastLoginAt: NS, totpEnabled: B })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const q = args.query.toLowerCase();
      const rows = await db.select().from(schema.users).orderBy(desc(schema.users.id)).limit(200);
      const ledgerRows = await db.select().from(schema.ledger);
      const bal = (id: number) => ledgerRows.filter((e) => e.accountKey === `user:${id}`)
        .reduce((s, e) => s + e.amountPaisa, 0);
      return { users: rows
        .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.includes(q) ||
          u.username.includes(q) || u.walletId.toLowerCase().includes(q))
        .map((u) => ({
          id: u.id, name: u.name, username: u.username, email: u.email, role: u.role,
          status: u.status, walletId: u.walletId, walletFrozen: u.walletFrozen === 1,
          freezeReason: u.freezeReason, balancePaisa: bal(u.id),
          createdAt: u.createdAt.toISOString(),
          lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
          totpEnabled: u.totpEnabled === 1,
        })) };
    },
  }),

  adminUserAction: defineAction({
    description: "Admin: suspend/activate, freeze/unfreeze with reason, manual credit/debit with reason (double-entry vs treasury), or change role.",
    request: z.object({
      ...tokenArg, userId: N.int().positive(),
      action: z.enum(["suspend", "activate", "freeze", "unfreeze", "credit", "debit", "make_admin", "make_user"]),
      reason: S.max(300).default(""), amountPaisa: N.int().positive().max(1_000_000_000).optional(),
    }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const [target] = await db.select().from(schema.users).where(eq(schema.users.id, args.userId));
      if (!target) throw new Error("User not found.");
      if (target.id === admin.id && ["suspend", "freeze", "make_user"].includes(args.action)) {
        throw new Error("You cannot do that to your own admin account.");
      }
      switch (args.action) {
        case "suspend":
          await db.batch([
            db.update(schema.users).set({ status: "suspended" }).where(eq(schema.users.id, target.id)),
            db.update(schema.sessions).set({ revoked: 1 }).where(eq(schema.sessions.userId, target.id)),
          ]);
          break;
        case "activate":
          await db.update(schema.users).set({ status: "active" }).where(eq(schema.users.id, target.id));
          break;
        case "freeze":
          if (!args.reason.trim()) throw new Error("A freeze reason is required for the audit log.");
          await db.update(schema.users).set({ walletFrozen: 1, freezeReason: args.reason })
            .where(eq(schema.users.id, target.id));
          break;
        case "unfreeze":
          await db.update(schema.users).set({ walletFrozen: 0, freezeReason: null })
            .where(eq(schema.users.id, target.id));
          break;
        case "make_admin":
          await db.update(schema.users).set({ role: "admin" }).where(eq(schema.users.id, target.id));
          break;
        case "make_user":
          await db.update(schema.users).set({ role: "user" }).where(eq(schema.users.id, target.id));
          break;
        case "credit":
        case "debit": {
          if (!args.amountPaisa) throw new Error("Amount required.");
          if (!args.reason.trim()) throw new Error("A reason is required for manual balance changes.");
          const sign = args.action === "credit" ? 1 : -1;
          if (sign < 0 && (await balancePaisa(db, target.id)) < args.amountPaisa) {
            throw new Error("Debit exceeds the user's balance.");
          }
          const txRef = ref(args.action === "credit" ? "SWCREDIT" : "SWDEBIT");
          await db.batch([
            db.insert(schema.ledger).values([
              { txRef, accountKey: `user:${target.id}`, userId: target.id, amountPaisa: sign * args.amountPaisa, kind: `admin_${args.action}` },
              { txRef, accountKey: "treasury", userId: null, amountPaisa: -sign * args.amountPaisa, kind: `admin_${args.action}` },
            ]),
            db.insert(schema.transactions).values({
              ref: txRef, userId: target.id, counterpartyLabel: "SecureWallet Treasury (admin)",
              type: `admin_${args.action}`, amountText: pkr(args.amountPaisa),
              amountPaisa: sign * args.amountPaisa, status: "confirmed", note: args.reason,
            }),
            db.insert(schema.notifications).values({
              userId: target.id,
              title: args.action === "credit" ? "Balance credited" : "Balance debited",
              body: `${pkr(args.amountPaisa)} ${args.action === "credit" ? "credited to" : "debited from"} your wallet by admin. Reason: ${args.reason}`,
              kind: "money",
            }),
          ]);
          break;
        }
      }
      await audit(db, admin.id, `admin_${args.action}`,
        `${target.email} (${target.walletId})${args.reason ? ` — ${args.reason}` : ""}${args.amountPaisa ? ` — ${pkr(args.amountPaisa)}` : ""}`);
      ctx.invalidateQueries();
      return { ok: true, message: `Done: ${args.action.replace("_", " ")} for ${target.name}.` };
    },
  }),

  adminTransactions: defineAction({
    description: "Admin: list transactions across all users, optionally by category.",
    request: z.object({ ...tokenArg, filter: S.max(30).default("all") }),
    response: z.object({ transactions: z.array(txShape.extend({ userLabel: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db.select().from(schema.transactions)
        .orderBy(desc(schema.transactions.id)).limit(300);
      const allUsers = await db.select().from(schema.users);
      const label = (id: number) => {
        const u = allUsers.find((x) => x.id === id);
        return u ? `${u.name} (${u.walletId})` : `user ${id}`;
      };
      const f = args.filter;
      return { transactions: rows.filter((t) => {
        switch (f) {
          case "fiat": return !t.type.startsWith("crypto");
          case "crypto": return t.type.startsWith("crypto");
          case "p2p": return ["p2p_sent", "p2p_received", "qr_payment"].includes(t.type);
          case "deposits": return t.type === "deposit" || t.type === "admin_credit";
          case "withdrawals": return t.type === "withdrawal" || t.type === "admin_debit";
          default: return true;
        }
      }).slice(0, 150).map((t) => ({ ...publicTx(t), userLabel: label(t.userId) })) };
    },
  }),

  adminRequests: defineAction({
    description: "Admin: list deposit/withdrawal requests with requester info.",
    request: z.object({ ...tokenArg }),
    response: z.object({ requests: z.array(z.object({
      id: N, userLabel: S, kind: S, amountPaisa: N, method: S, details: S,
      status: S, adminNote: S, createdAt: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db.select().from(schema.moneyRequests)
        .orderBy(desc(schema.moneyRequests.id)).limit(150);
      const allUsers = await db.select().from(schema.users);
      return { requests: rows.map((r) => {
        const u = allUsers.find((x) => x.id === r.userId);
        return {
          id: r.id, userLabel: u ? `${u.name} (${u.walletId})` : `user ${r.userId}`,
          kind: r.kind, amountPaisa: r.amountPaisa, method: r.method, details: r.details,
          status: r.status, adminNote: r.adminNote, createdAt: r.createdAt.toISOString(),
        };
      }) };
    },
  }),

  adminDecideRequest: defineAction({
    description: "Admin: approve (credits/debits via double-entry ledger) or reject a deposit/withdrawal request with a note.",
    request: z.object({
      ...tokenArg, requestId: N.int().positive(),
      decision: z.enum(["approved", "rejected"]), note: S.max(300).default(""),
    }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const [req] = await db.select().from(schema.moneyRequests)
        .where(eq(schema.moneyRequests.id, args.requestId));
      if (!req) throw new Error("Request not found.");
      if (req.status !== "pending") throw new Error("This request was already decided.");
      if (args.decision === "approved") {
        const sign = req.kind === "deposit" ? 1 : -1;
        if (sign < 0 && (await balancePaisa(db, req.userId)) < req.amountPaisa) {
          throw new Error("User balance is now below the withdrawal amount; cannot approve.");
        }
        const txRef = ref(req.kind === "deposit" ? "SWDEP" : "SWWDL");
        await db.batch([
          db.insert(schema.ledger).values([
            { txRef, accountKey: `user:${req.userId}`, userId: req.userId, amountPaisa: sign * req.amountPaisa, kind: req.kind },
            { txRef, accountKey: "treasury", userId: null, amountPaisa: -sign * req.amountPaisa, kind: req.kind },
          ]),
          db.insert(schema.transactions).values({
            ref: txRef, userId: req.userId, counterpartyLabel: `${req.method} (admin verified)`,
            type: req.kind, amountText: pkr(req.amountPaisa),
            amountPaisa: sign * req.amountPaisa, status: "confirmed", note: args.note,
          }),
          db.update(schema.moneyRequests).set({ status: "approved", adminNote: args.note, decidedBy: admin.id })
            .where(eq(schema.moneyRequests.id, req.id)),
          db.insert(schema.notifications).values({
            userId: req.userId,
            title: req.kind === "deposit" ? "Deposit approved" : "Withdrawal approved",
            body: `${pkr(req.amountPaisa)} ${req.kind} approved.${args.note ? ` ${args.note}` : ""}`,
            kind: "money",
          }),
        ]);
      } else {
        await db.batch([
          db.update(schema.moneyRequests).set({ status: "rejected", adminNote: args.note, decidedBy: admin.id })
            .where(eq(schema.moneyRequests.id, req.id)),
          db.insert(schema.notifications).values({
            userId: req.userId, title: `${req.kind === "deposit" ? "Deposit" : "Withdrawal"} rejected`,
            body: `${pkr(req.amountPaisa)} ${req.kind} was rejected.${args.note ? ` Reason: ${args.note}` : ""}`,
            kind: "money",
          }),
        ]);
      }
      await audit(db, admin.id, `request_${args.decision}`,
        `#${req.id} ${req.kind} ${pkr(req.amountPaisa)}${args.note ? ` — ${args.note}` : ""}`);
      ctx.invalidateQueries();
      return { ok: true, message: `Request ${args.decision}.` };
    },
  }),

  adminSettings: defineAction({
    description: "Admin: read system settings (P2P fee, daily limit, disabled networks/tokens).",
    request: z.object({ ...tokenArg }),
    response: z.object({
      p2pFeeBps: N, dailyLimitPaisa: N,
      disabledNetworks: z.array(S), disabledTokens: z.array(S),
      usdtDepositTron: S, usdtDepositEthereum: S, usdtDepositBsc: S,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      return {
        p2pFeeBps: Number(await getSetting(db, "p2p_fee_bps", "0")),
        dailyLimitPaisa: Number(await getSetting(db, "daily_limit_paisa", "100000000")),
        disabledNetworks: JSON.parse(await getSetting(db, "disabled_networks", "[]")) as string[],
        disabledTokens: JSON.parse(await getSetting(db, "disabled_tokens", "[]")) as string[],
        usdtDepositTron: await getSetting(db, "usdt_deposit_tron", ""),
        usdtDepositEthereum: await getSetting(db, "usdt_deposit_ethereum", ""),
        usdtDepositBsc: await getSetting(db, "usdt_deposit_bsc", ""),
      };
    },
  }),

  adminSaveSettings: defineAction({
    description: "Admin: save system settings (P2P fee bps, daily limit, disabled networks/tokens).",
    request: z.object({
      ...tokenArg, p2pFeeBps: N.int().min(0).max(1000),
      dailyLimitPaisa: N.int().min(100).max(10_000_000_000),
      disabledNetworks: z.array(S.max(40)).max(40),
      disabledTokens: z.array(S.max(60)).max(40),
      usdtDepositTron: S.trim().max(120).default(""),
      usdtDepositEthereum: S.trim().max(120).default(""),
      usdtDepositBsc: S.trim().max(120).default(""),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const entries: [string, string][] = [
        ["p2p_fee_bps", String(args.p2pFeeBps)],
        ["daily_limit_paisa", String(args.dailyLimitPaisa)],
        ["disabled_networks", JSON.stringify(args.disabledNetworks)],
        ["disabled_tokens", JSON.stringify(args.disabledTokens)],
        ["usdt_deposit_tron", args.usdtDepositTron],
        ["usdt_deposit_ethereum", args.usdtDepositEthereum],
        ["usdt_deposit_bsc", args.usdtDepositBsc],
      ];
      const writes = entries.map(([key, value]) =>
        db.insert(schema.settings).values({ key, value })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value } }));
      const [first, ...rest] = writes;
      if (first) await db.batch([first, ...rest]);
      await audit(db, admin.id, "settings_saved",
        `fee ${args.p2pFeeBps}bps, daily limit ${pkr(args.dailyLimitPaisa)}, disabled networks ${args.disabledNetworks.join(",") || "none"}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminLogs: defineAction({
    description: "Admin: audit logs and security/fraud events.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      audit: z.array(z.object({ id: N, actor: S, action: S, detail: S, createdAt: S })),
      security: z.array(z.object({ id: N, user: S, kind: S, detail: S, createdAt: S })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const allUsers = await db.select().from(schema.users);
      const label = (id: number | null) => {
        if (id == null) return "system";
        const u = allUsers.find((x) => x.id === id);
        return u ? `${u.name} (${u.walletId})` : `user ${id}`;
      };
      const auditRows = await db.select().from(schema.auditLogs)
        .orderBy(desc(schema.auditLogs.id)).limit(150);
      const secRows = await db.select().from(schema.securityEvents)
        .orderBy(desc(schema.securityEvents.id)).limit(150);
      return {
        audit: auditRows.map((r) => ({ id: r.id, actor: label(r.actorId), action: r.action,
          detail: r.detail, createdAt: r.createdAt.toISOString() })),
        security: secRows.map((r) => ({ id: r.id, user: label(r.userId), kind: r.kind,
          detail: r.detail, createdAt: r.createdAt.toISOString() })),
      };
    },
  }),

  mySecurityEvents: defineAction({
    description: "Lists the signed-in user's own security activity (logins, PIN/2FA changes, lockouts).",
    request: z.object({ ...tokenArg }),
    response: z.object({ events: z.array(z.object({
      id: N, kind: S, detail: S, createdAt: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.securityEvents)
        .where(eq(schema.securityEvents.userId, me.id))
        .orderBy(desc(schema.securityEvents.id)).limit(80);
      return { events: rows.map((r) => ({
        id: r.id, kind: r.kind, detail: r.detail, createdAt: r.createdAt.toISOString(),
      })) };
    },
  }),

  verifyUnlock: defineAction({
    description: "Verifies the transaction PIN or account password to unlock the app after auto-lock. Wrong attempts are logged.",
    request: z.object({
      ...tokenArg, kind: z.enum(["pin", "password"]), secret: S.min(4).max(128),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const ok = args.kind === "pin"
        ? !!me.pinHash && !!me.pinSalt &&
          timingSafeEq(await pbkdf2(args.secret, me.pinSalt), me.pinHash)
        : timingSafeEq(await pbkdf2(args.secret, me.passSalt), me.passHash);
      if (!ok) {
        await secEvent(db, me.id, "failed_unlock", `Wrong ${args.kind} at app unlock`);
        throw new Error(args.kind === "pin" ? "Wrong PIN." : "Wrong password.");
      }
      return { ok: true };
    },
  }),

  registerBiometric: defineAction({
    description: "Records a WebAuthn platform credential ID enrolled on the user's device for biometric app unlock (no biometric data or keys are stored).",
    request: z.object({
      ...tokenArg, credentialId: S.trim().min(10).max(512), label: S.trim().max(80).default("This device"),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const existing = await db.select().from(schema.webauthnCredentials)
        .where(and(eq(schema.webauthnCredentials.userId, me.id),
          eq(schema.webauthnCredentials.credentialId, args.credentialId)));
      if (!existing.length) {
        await db.insert(schema.webauthnCredentials).values({
          userId: me.id, credentialId: args.credentialId, label: args.label,
        });
      }
      await secEvent(db, me.id, "biometric_enrolled", `Biometric unlock enrolled (${args.label})`);
      await notify(db, me.id, "Biometric unlock on",
        "Fingerprint/face unlock was enabled for the app lock on a device.", "security");
      return { ok: true };
    },
  }),

  myBiometrics: defineAction({
    description: "Lists the user's enrolled biometric-unlock devices (credential IDs only).",
    request: z.object({ ...tokenArg }),
    response: z.object({ devices: z.array(z.object({
      id: N, credentialId: S, label: S, createdAt: S })) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.webauthnCredentials)
        .where(eq(schema.webauthnCredentials.userId, me.id))
        .orderBy(desc(schema.webauthnCredentials.id));
      return { devices: rows.map((r) => ({
        id: r.id, credentialId: r.credentialId, label: r.label,
        createdAt: r.createdAt.toISOString(),
      })) };
    },
  }),

  removeBiometric: defineAction({
    description: "Removes one enrolled biometric-unlock device.",
    request: z.object({ ...tokenArg, id: N.int().positive() }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await db.delete(schema.webauthnCredentials)
        .where(and(eq(schema.webauthnCredentials.id, args.id),
          eq(schema.webauthnCredentials.userId, me.id)));
      await secEvent(db, me.id, "biometric_removed", "Biometric unlock device removed");
      return { ok: true };
    },
  }),

  adminBroadcast: defineAction({
    description: "Admin: send an in-app notification to all users.",
    request: z.object({ ...tokenArg, title: S.trim().min(2).max(100), body: S.max(500).default("") }),
    response: z.object({ ok: B, sent: N }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const allUsers = await db.select().from(schema.users);
      if (allUsers.length) {
        await db.insert(schema.notifications).values(allUsers.map((u) => ({
          userId: u.id, title: args.title, body: args.body, kind: "announcement",
        })));
      }
      await audit(db, admin.id, "broadcast", `${args.title} -> ${allUsers.length} users`);
      return { ok: true, sent: allUsers.length };
    },
  }),
  searchRecipients: defineAction({
    description: "Live-searches registered SecureWallet users by name, username, wallet ID, or email as you type (privacy-safe fields only).",
    request: z.object({ ...tokenArg, query: S.trim().min(2).max(120) }),
    response: z.object({
      results: z.array(z.object({
        name: S, username: S, walletId: S, isSelf: B,
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const like = `%${args.query.toLowerCase().replace(/[%_\\]/g, "")}%`;
      const rows = await db.select().from(schema.users).where(sql`
        lower(${schema.users.name}) like ${like}
        or lower(${schema.users.username}) like ${like}
        or lower(${schema.users.walletId}) like ${like}
        or lower(${schema.users.email}) like ${like}`)
        .limit(24);
      const q = args.query.toLowerCase();
      const ranked = rows
        .filter((u) => u.status !== "suspended")
        .sort((a, b) => {
          const exact = (u: UserRow) =>
            [u.walletId, u.username, u.email].some((v) => v.toLowerCase() === q) ? 0 : 1;
          return exact(a) - exact(b) || a.name.localeCompare(b.name);
        })
        .slice(0, 8);
      return {
        results: ranked.map((u) => ({
          name: u.name, username: u.username, walletId: u.walletId,
          isSelf: u.id === me.id,
        })),
      };
    },
  }),

  recentRecipients: defineAction({
    description: "Lists people the user has really sent PKR to before, most recent first.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      results: z.array(z.object({ name: S, username: S, walletId: S })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.transactions)
        .where(eq(schema.transactions.userId, me.id))
        .orderBy(desc(schema.transactions.id)).limit(100);
      const ids: number[] = [];
      for (const t of rows) {
        if (["p2p_sent", "qr_payment"].includes(t.type) && t.counterpartyId
          && !ids.includes(t.counterpartyId)) ids.push(t.counterpartyId);
        if (ids.length >= 6) break;
      }
      const users = await db.select().from(schema.users);
      return {
        results: ids.flatMap((id) => {
          const u = users.find((x) => x.id === id);
          return u ? [{ name: u.name, username: u.username, walletId: u.walletId }] : [];
        }),
      };
    },
  }),

  // ----- Binance-style P2P trading: USDT <-> PKR -----
  p2pHome: defineAction({
    description: "P2P trading home: live ads from real users, your USDT balance, your ads/orders, payment methods, and USDT deposit addresses configured by the admin.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      usdt: z.object({ availableMicro: N, escrowMicro: N }),
      depositAddresses: z.object({ tron: S, ethereum: S, bsc: S }),
      ads: z.array(adShape),
      myAds: z.array(adShape),
      myOrders: z.array(orderShape),
      paymentMethods: z.array(fullPmShape),
      usdtRequests: z.array(z.object({
        id: N, kind: S, amountMicro: N, network: S, txHash: S, address: S,
        status: S, adminNote: S, createdAt: S,
      })),
      stats: z.object({ completedOrders: N, completionRate: NN, avgRating: NN }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await expireP2pOrders(db);
      const users = await db.select().from(schema.users);
      const methods = await db.select().from(schema.paymentMethods);
      const allAds = await db.select().from(schema.p2pAds)
        .orderBy(desc(schema.p2pAds.id)).limit(200);
      const active = allAds.filter((a) => a.status === "active" && a.remainingMicro > 0);
      const ads = await Promise.all(active.map((a) => publicAd(db, a, me.id, users, methods)));
      const myAds = await Promise.all(
        allAds.filter((a) => a.userId === me.id && a.status !== "closed")
          .map((a) => publicAd(db, a, me.id, users, methods)));
      const orders = await db.select().from(schema.p2pOrders).where(sql`
        ${schema.p2pOrders.buyerId} = ${me.id} or ${schema.p2pOrders.sellerId} = ${me.id}`)
        .orderBy(desc(schema.p2pOrders.id)).limit(50);
      const reqs = await db.select().from(schema.usdtRequests)
        .where(eq(schema.usdtRequests.userId, me.id))
        .orderBy(desc(schema.usdtRequests.id)).limit(30);
      return {
        usdt: await usdtBalance(db, me.id),
        depositAddresses: {
          tron: await getSetting(db, "usdt_deposit_tron", ""),
          ethereum: await getSetting(db, "usdt_deposit_ethereum", ""),
          bsc: await getSetting(db, "usdt_deposit_bsc", ""),
        },
        ads, myAds,
        myOrders: orders.map((o) => publicOrder(o, me.id, users)),
        paymentMethods: methods.filter((m) => m.userId === me.id).map((m) => ({
          id: m.id, type: m.type, bankName: m.bankName,
          bankKey: m.bankKey || legacyBankKey(m.type, m.bankName),
          accountTitle: m.accountTitle, accountNumber: m.accountNumber,
        })),
        usdtRequests: reqs.map((r) => ({
          id: r.id, kind: r.kind, amountMicro: r.amountMicro, network: r.network,
          txHash: r.txHash, address: r.address, status: r.status,
          adminNote: r.adminNote, createdAt: r.createdAt.toISOString(),
        })),
        stats: await traderStats(db, me.id),
      };
    },
  }),

  savePaymentMethod: defineAction({
    description: "Adds or updates a local bank / wallet payment method for P2P trading, chosen from the user's country directory (Pakistan: UBL, HBL, Bank Alfalah, Meezan, JazzCash, Easypaisa and more). Full details are shown only to your counterparty during an active order.",
    request: z.object({
      ...tokenArg, id: N.int().positive().optional(),
      type: z.enum(["bank", "jazzcash", "easypaisa", "wallet"]),
      bankName: S.trim().max(80).default(""),
      bankKey: S.trim().max(40).default(""),
      accountTitle: S.trim().min(2).max(80),
      accountNumber: S.trim().min(5).max(40),
    }),
    response: z.object({ ok: B, id: N }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const country = countryByCode(me.country || "PK");
      let type: string = args.type;
      let bankName = args.bankName;
      let bankKey = args.bankKey;
      if (bankKey) {
        const entry = country.banks.find((x) => x.key === bankKey);
        if (!entry) {
          throw new Error(
            `${bankKey} is not a ${country.name} payment method. Pick your local bank/wallet from the ${country.flag} ${country.name} list, or change your country in Profile & Security.`);
        }
        bankName = entry.name;
        type = entry.key === "jazzcash" ? "jazzcash"
          : entry.key === "easypaisa" ? "easypaisa"
          : entry.kind === "wallet" ? "wallet" : "bank";
      } else if (type === "bank" && !bankName) {
        throw new Error(`Select your bank from the ${country.flag} ${country.name} list (e.g. ${country.banks.find((x) => x.kind === "bank")?.name ?? "your local bank"}).`);
      } else if (type === "jazzcash" || type === "easypaisa") {
        bankKey = type;
        bankName = bankByKey(country.code, type)?.name ?? bankName;
      }
      if (args.id) {
        const [row] = await db.select().from(schema.paymentMethods)
          .where(and(eq(schema.paymentMethods.id, args.id),
            eq(schema.paymentMethods.userId, me.id)));
        if (!row) throw new Error("Payment method not found.");
        await db.update(schema.paymentMethods).set({
          type, bankName, bankKey,
          accountTitle: args.accountTitle, accountNumber: args.accountNumber,
        }).where(eq(schema.paymentMethods.id, args.id));
        ctx.invalidateQueries();
        return { ok: true, id: args.id };
      }
      const [row] = await db.insert(schema.paymentMethods).values({
        userId: me.id, type, bankName, bankKey,
        accountTitle: args.accountTitle, accountNumber: args.accountNumber,
      }).returning();
      ctx.invalidateQueries();
      return { ok: true, id: row?.id ?? 0 };
    },
  }),

  deletePaymentMethod: defineAction({
    description: "Removes one of your P2P payment methods.",
    request: z.object({ ...tokenArg, id: N.int().positive() }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const myAds = await db.select().from(schema.p2pAds).where(and(
        eq(schema.p2pAds.userId, me.id), eq(schema.p2pAds.status, "active")));
      const inUse = myAds.some((a) => {
        try { return (JSON.parse(a.paymentMethodIds) as number[]).includes(args.id); }
        catch { return false; }
      });
      if (inUse) {
        throw new Error("This payment method is used by your live ad. Edit the ad and select another method first, or pause the ad — then you can remove it. (Deleting it would hide your ad from buyers.)");
      }
      await db.delete(schema.paymentMethods).where(and(
        eq(schema.paymentMethods.id, args.id),
        eq(schema.paymentMethods.userId, me.id)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createAd: defineAction({
    description: "Creates a real P2P ad to buy or sell USDT for PKR. Sell ads require a real in-app USDT balance (deposit USDT first).",
    request: z.object({
      ...tokenArg, side: z.enum(["buy", "sell"]),
      pricePaisa: N.int().min(100).max(10_000_000),
      totalMicro: N.int().min(1_000_000).max(10_000_000_000_000),
      minPaisa: N.int().min(100).max(100_000_000),
      maxPaisa: N.int().min(100).max(1_000_000_000),
      paymentMethodIds: z.array(N.int().positive()).min(1).max(5),
      terms: S.max(500).default(""),
    }),
    response: z.object({ ok: B, id: N }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      if (me.walletFrozen === 1) {
        throw new Error(`Your wallet is frozen${me.freezeReason ? `: ${me.freezeReason}` : ""}. Contact the administrator.`);
      }
      if (args.maxPaisa < args.minPaisa) throw new Error("Maximum limit must be at least the minimum limit.");
      const mine = await db.select().from(schema.paymentMethods)
        .where(eq(schema.paymentMethods.userId, me.id));
      const valid = args.paymentMethodIds.filter((id) => mine.some((m) => m.id === id));
      if (!valid.length) {
        throw new Error("Add a payment method first (bank, JazzCash or Easypaisa), then select it for this ad.");
      }
      if (args.side === "sell") {
        const bal = await usdtBalance(db, me.id);
        if (bal.availableMicro < args.totalMicro) {
          throw new Error(
            `You have ${usdtText(bal.availableMicro)} available. Deposit USDT first (P2P → Deposit USDT, verified by admin), `
            + `or lower the ad amount to your real balance. Sell ads are never backed by fake balance.`);
        }
      }
      const [row] = await db.insert(schema.p2pAds).values({
        userId: me.id, side: args.side, pricePaisa: args.pricePaisa,
        totalMicro: args.totalMicro, remainingMicro: args.totalMicro,
        minPaisa: args.minPaisa, maxPaisa: args.maxPaisa,
        paymentMethodIds: JSON.stringify(valid), terms: args.terms, status: "active",
      }).returning();
      ctx.invalidateQueries();
      return { ok: true, id: row?.id ?? 0 };
    },
  }),

  updateAd: defineAction({
    description: "Edits your P2P ad price, limits, payment methods, terms, or pauses/activates/closes it.",
    request: z.object({
      ...tokenArg, id: N.int().positive(),
      pricePaisa: N.int().min(100).max(10_000_000).optional(),
      minPaisa: N.int().min(100).max(100_000_000).optional(),
      maxPaisa: N.int().min(100).max(1_000_000_000).optional(),
      paymentMethodIds: z.array(N.int().positive()).min(1).max(5).optional(),
      terms: S.max(500).optional(),
      status: z.enum(["active", "paused", "closed"]).optional(),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const [ad] = await db.select().from(schema.p2pAds).where(eq(schema.p2pAds.id, args.id));
      if (!ad || ad.userId !== me.id) throw new Error("Ad not found.");
      const nextMin = args.minPaisa ?? ad.minPaisa;
      const nextMax = args.maxPaisa ?? ad.maxPaisa;
      if (nextMax < nextMin) throw new Error("Maximum limit must be at least the minimum limit.");
      let validMethodIds: number[] | undefined;
      if (args.paymentMethodIds) {
        const mine = await db.select().from(schema.paymentMethods)
          .where(eq(schema.paymentMethods.userId, me.id));
        validMethodIds = args.paymentMethodIds.filter((id) => mine.some((m) => m.id === id));
        if (!validMethodIds.length) {
          throw new Error("Select at least one of your own payment methods (bank, JazzCash or Easypaisa) for this ad.");
        }
      }
      if (args.status === "active" && ad.side === "sell") {
        const bal = await usdtBalance(db, me.id);
        if (bal.availableMicro < ad.remainingMicro) {
          throw new Error(`Deposit USDT first: ad needs ${usdtText(ad.remainingMicro)} but you have ${usdtText(bal.availableMicro)} available.`);
        }
      }
      await db.update(schema.p2pAds).set({
        ...(args.pricePaisa ? { pricePaisa: args.pricePaisa } : {}),
        ...(args.minPaisa ? { minPaisa: args.minPaisa } : {}),
        ...(args.maxPaisa ? { maxPaisa: args.maxPaisa } : {}),
        ...(validMethodIds ? { paymentMethodIds: JSON.stringify(validMethodIds) } : {}),
        ...(args.terms !== undefined ? { terms: args.terms } : {}),
        ...(args.status ? { status: args.status } : {}),
        updatedAt: new Date(),
      }).where(eq(schema.p2pAds.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  placeOrder: defineAction({
    description: "Places a P2P order on a real ad: the seller's USDT is locked in escrow from their real balance until payment is confirmed.",
    request: z.object({
      ...tokenArg, adId: N.int().positive(),
      amountMicro: N.int().min(100_000).max(10_000_000_000_000),
      paymentMethodId: N.int().positive(),
    }),
    response: z.object({ order: orderShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await expireP2pOrders(db);
      if (me.walletFrozen === 1) throw new Error("Your wallet is frozen. Contact the administrator.");
      const [ad] = await db.select().from(schema.p2pAds).where(eq(schema.p2pAds.id, args.adId));
      if (!ad || ad.status !== "active") throw new Error("This ad is no longer active. Refresh the P2P list and pick another ad.");
      if (ad.userId === me.id) throw new Error("This is your own ad — you cannot trade with yourself.");
      if (args.amountMicro > ad.remainingMicro) {
        throw new Error(`Only ${usdtText(ad.remainingMicro)} is left on this ad. Lower the amount.`);
      }
      const totalPaisa = Math.round((args.amountMicro / 1_000_000) * ad.pricePaisa);
      if (totalPaisa < ad.minPaisa || totalPaisa > ad.maxPaisa) {
        throw new Error(`This ad accepts ${pkr(ad.minPaisa)} to ${pkr(ad.maxPaisa)} per order. Your order is ${pkr(totalPaisa)}.`);
      }
      const buyerId = ad.side === "sell" ? me.id : ad.userId;
      const sellerId = ad.side === "sell" ? ad.userId : me.id;
      let method: PmRow | undefined;
      if (ad.side === "sell") {
        let ids: number[] = [];
        try { ids = JSON.parse(ad.paymentMethodIds) as number[]; } catch { ids = []; }
        if (!ids.includes(args.paymentMethodId)) throw new Error("Choose one of the seller's payment methods shown on the ad.");
        [method] = await db.select().from(schema.paymentMethods)
          .where(eq(schema.paymentMethods.id, args.paymentMethodId));
      } else {
        [method] = await db.select().from(schema.paymentMethods).where(and(
          eq(schema.paymentMethods.id, args.paymentMethodId),
          eq(schema.paymentMethods.userId, me.id)));
        if (!method) throw new Error("Add your bank/JazzCash/Easypaisa account first so the buyer can pay you.");
      }
      if (!method) throw new Error("Payment method not found.");
      const sellerBal = await usdtBalance(db, sellerId);
      if (sellerBal.availableMicro < args.amountMicro) {
        throw new Error(ad.side === "sell"
          ? "The seller's available USDT is lower than this order right now. Pick another ad or a smaller amount."
          : `You have ${usdtText(sellerBal.availableMicro)} available. Deposit USDT first (P2P → Deposit USDT) before selling.`);
      }
      await adjustUsdt(db, sellerId, -args.amountMicro, args.amountMicro);
      await db.update(schema.p2pAds)
        .set({ remainingMicro: ad.remainingMicro - args.amountMicro, updatedAt: new Date() })
        .where(eq(schema.p2pAds.id, ad.id));
      const orderRef = ref("SWP2PT");
      const [row] = await db.insert(schema.p2pOrders).values({
        ref: orderRef, adId: ad.id, buyerId, sellerId,
        amountMicro: args.amountMicro, pricePaisa: ad.pricePaisa, totalPaisa,
        paymentMethod: JSON.stringify({
          id: method.id, type: method.type, bankName: method.bankName,
          bankKey: method.bankKey || legacyBankKey(method.type, method.bankName),
          accountTitle: method.accountTitle, accountNumber: method.accountNumber,
        }),
        status: "pending_payment",
        expiresAt: new Date(Date.now() + 30 * 60_000),
      }).returning();
      if (!row) throw new Error("Order could not be created. Please try again.");
      await notify(db, buyerId, "P2P order created — pay the seller",
        `Order ${orderRef}: pay ${pkr(totalPaisa)} to the seller's ${method.type} account shown in the order, then tap "I have paid". ${usdtText(args.amountMicro)} is locked in escrow.`, "money");
      await notify(db, sellerId, "New P2P order — USDT in escrow",
        `Order ${orderRef}: ${usdtText(args.amountMicro)} locked in escrow. Wait for ${pkr(totalPaisa)} in your account, check your bank/JazzCash/Easypaisa, then confirm receipt. Never release before the money is in your account.`, "money");
      const users = await db.select().from(schema.users);
      ctx.invalidateQueries();
      return { order: publicOrder(row, me.id, users) };
    },
  }),

  orderDetail: defineAction({
    description: "Full P2P order with payment details and order chat (buyer, seller, or admin only).",
    request: z.object({ ...tokenArg, orderId: N.int().positive() }),
    response: z.object({
      order: orderShape,
      messages: z.array(z.object({
        id: N, mine: B, senderName: S, body: S, createdAt: S,
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await expireP2pOrders(db);
      const [o] = await db.select().from(schema.p2pOrders)
        .where(eq(schema.p2pOrders.id, args.orderId));
      if (!o) throw new Error("Order not found.");
      if (o.buyerId !== me.id && o.sellerId !== me.id && me.role !== "admin") {
        throw new Error("This order belongs to other users.");
      }
      const users = await db.select().from(schema.users);
      const msgs = await db.select().from(schema.p2pMessages)
        .where(eq(schema.p2pMessages.orderId, o.id))
        .orderBy(schema.p2pMessages.id).limit(200);
      return {
        order: publicOrder(o, me.id, users),
        messages: msgs.map((m) => ({
          id: m.id, mine: m.senderId === me.id,
          senderName: users.find((u) => u.id === m.senderId)?.name ?? "User",
          body: m.body, createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  }),

  orderAction: defineAction({
    description: "P2P order steps: buyer marks paid with reference, seller confirms receipt with PIN to release escrow, buyer cancels before paying, either side opens a dispute.",
    request: z.object({
      ...tokenArg, orderId: N.int().positive(),
      action: z.enum(["mark_paid", "confirm_receipt", "cancel", "dispute"]),
      payReference: S.trim().max(120).default(""),
      reason: S.trim().max(500).default(""),
      pin: S.regex(/^\d{4,6}$/).optional(),
    }),
    response: z.object({ ok: B, status: S, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await expireP2pOrders(db);
      const [o] = await db.select().from(schema.p2pOrders)
        .where(eq(schema.p2pOrders.id, args.orderId));
      if (!o) throw new Error("Order not found.");
      const isBuyer = o.buyerId === me.id, isSeller = o.sellerId === me.id;
      if (!isBuyer && !isSeller) throw new Error("This order belongs to other users.");
      if (args.action === "mark_paid") {
        if (!isBuyer) throw new Error("Only the buyer marks payment as paid.");
        if (o.status !== "pending_payment") throw new Error(`Order is ${o.status.replace(/_/g, " ")} — payment cannot be marked now.`);
        if (args.payReference.length < 3) {
          throw new Error("Enter your bank/JazzCash/Easypaisa payment reference (transaction ID) so the seller can match the payment.");
        }
        await db.update(schema.p2pOrders)
          .set({ status: "paid", payReference: args.payReference, updatedAt: new Date() })
          .where(eq(schema.p2pOrders.id, o.id));
        await notify(db, o.sellerId, "Buyer marked payment as paid",
          `Order ${o.ref}: buyer says ${pkr(o.totalPaisa)} was sent (ref ${args.payReference}). Check your bank/JazzCash/Easypaisa account. Only confirm after the money is actually in your account.`, "money");
        ctx.invalidateQueries();
        return { ok: true, status: "paid", message: "Marked as paid. The seller will check their account and release your USDT." };
      }
      if (args.action === "confirm_receipt") {
        if (!isSeller) throw new Error("Only the seller confirms receipt and releases USDT.");
        if (o.status !== "paid") throw new Error("The buyer has not marked payment as paid yet. Check your account first — never release before receiving PKR.");
        if (!args.pin) throw new Error("Enter your transaction PIN to release the escrow.");
        await verifyPin(db, me, args.pin, "P2P escrow release");
        await releaseEscrowToBuyer(db, o, "Seller confirmed PKR receipt.");
        ctx.invalidateQueries();
        return { ok: true, status: "completed", message: `${usdtText(o.amountMicro)} released to the buyer. Order completed.` };
      }
      if (args.action === "cancel") {
        if (!isBuyer) throw new Error("Only the buyer can cancel, and only before marking payment. If you are the seller and payment never arrived, wait for the timer or open a dispute.");
        if (o.status !== "pending_payment") {
          throw new Error("You already marked this order as paid, so it cannot be cancelled here. Use the order chat, or open a dispute for admin help.");
        }
        await refundEscrowToSeller(db, o, "cancelled");
        await notify(db, o.sellerId, "P2P order cancelled",
          `Order ${o.ref} was cancelled by the buyer before payment. ${usdtText(o.amountMicro)} returned from escrow.`, "money");
        ctx.invalidateQueries();
        return { ok: true, status: "cancelled", message: "Order cancelled. Escrow returned to the seller." };
      }
      // dispute
      if (!["pending_payment", "paid"].includes(o.status)) {
        throw new Error(`Order is ${o.status.replace(/_/g, " ")} — a dispute cannot be opened now.`);
      }
      if (args.reason.length < 5) throw new Error("Describe the problem for the admin (what happened, payment reference, screenshots you can share in chat).");
      await db.update(schema.p2pOrders)
        .set({ status: "disputed", disputeReason: args.reason, updatedAt: new Date() })
        .where(eq(schema.p2pOrders.id, o.id));
      const other = isBuyer ? o.sellerId : o.buyerId;
      await notify(db, other, "Dispute opened on your P2P order",
        `Order ${o.ref} is now with the admin. Escrow stays locked until the admin decides. Keep all communication inside SecureWallet chat.`, "security");
      await audit(db, me.id, "p2p_dispute", `${o.ref}: ${args.reason}`);
      ctx.invalidateQueries();
      return { ok: true, status: "disputed", message: "Dispute opened. Escrow stays locked until the admin reviews the order and chat." };
    },
  }),

  sendOrderMessage: defineAction({
    description: "Sends a chat message inside a P2P order (buyer and seller only).",
    request: z.object({
      ...tokenArg, orderId: N.int().positive(), body: S.trim().min(1).max(1000),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const [o] = await db.select().from(schema.p2pOrders)
        .where(eq(schema.p2pOrders.id, args.orderId));
      if (!o || (o.buyerId !== me.id && o.sellerId !== me.id)) {
        throw new Error("Order chat is only for the buyer and seller of this order.");
      }
      await db.insert(schema.p2pMessages).values({
        orderId: o.id, senderId: me.id, body: args.body,
      });
      const other = o.buyerId === me.id ? o.sellerId : o.buyerId;
      await notify(db, other, `Message on P2P order ${o.ref}`,
        args.body.slice(0, 140), "money");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  rateOrder: defineAction({
    description: "Rates your P2P counterparty 1-5 after a completed order.",
    request: z.object({
      ...tokenArg, orderId: N.int().positive(), rating: N.int().min(1).max(5),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const [o] = await db.select().from(schema.p2pOrders)
        .where(eq(schema.p2pOrders.id, args.orderId));
      if (!o || o.status !== "completed") throw new Error("Only completed orders can be rated.");
      if (o.buyerId === me.id) {
        await db.update(schema.p2pOrders).set({ buyerRating: args.rating })
          .where(eq(schema.p2pOrders.id, o.id));
      } else if (o.sellerId === me.id) {
        await db.update(schema.p2pOrders).set({ sellerRating: args.rating })
          .where(eq(schema.p2pOrders.id, o.id));
      } else throw new Error("This order belongs to other users.");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  usdtDepositRequest: defineAction({
    description: "Submits a USDT deposit for admin verification against the real on-chain transaction hash. Balance is credited only after admin approval.",
    request: z.object({
      ...tokenArg, amountMicro: N.int().min(1_000_000).max(10_000_000_000_000),
      network: z.enum(["tron", "ethereum", "bsc"]),
      txHash: S.trim().min(20).max(120),
    }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const dupe = await db.select().from(schema.usdtRequests)
        .where(eq(schema.usdtRequests.txHash, args.txHash));
      if (dupe.length) throw new Error("This transaction hash was already submitted. Each deposit can be credited once.");
      await db.insert(schema.usdtRequests).values({
        userId: me.id, kind: "deposit", amountMicro: args.amountMicro,
        network: args.network, txHash: args.txHash,
      });
      await audit(db, me.id, "usdt_deposit_request",
        `${usdtText(args.amountMicro)} on ${args.network}, tx ${args.txHash}`);
      ctx.invalidateQueries();
      return {
        ok: true,
        message: "Deposit submitted. The admin verifies the transaction on the blockchain explorer and credits your USDT balance after approval — nothing is credited automatically.",
      };
    },
  }),

  usdtWithdrawRequest: defineAction({
    description: "Requests a USDT withdrawal to your own address; amount is held in escrow until the admin sends it on-chain and approves.",
    request: z.object({
      ...tokenArg, amountMicro: N.int().min(1_000_000).max(10_000_000_000_000),
      network: z.enum(["tron", "ethereum", "bsc"]),
      address: S.trim().min(20).max(120),
      pin: S.regex(/^\d{4,6}$/),
    }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      await verifyPin(db, me, args.pin, "USDT withdrawal request");
      const bal = await usdtBalance(db, me.id);
      if (bal.availableMicro < args.amountMicro) {
        throw new Error(`Insufficient USDT. You have ${usdtText(bal.availableMicro)} available.`);
      }
      await adjustUsdt(db, me.id, -args.amountMicro, args.amountMicro);
      await db.insert(schema.usdtRequests).values({
        userId: me.id, kind: "withdrawal", amountMicro: args.amountMicro,
        network: args.network, address: args.address,
      });
      ctx.invalidateQueries();
      return {
        ok: true,
        message: "Withdrawal requested and held in escrow. The admin sends USDT to your address on-chain, then approves; if rejected, the amount returns to your available balance.",
      };
    },
  }),

  adminP2p: defineAction({
    description: "Admin: all P2P orders (disputes first), ads for moderation, and USDT deposit/withdrawal requests.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      orders: z.array(orderShape.extend({ buyerLabel: S, sellerLabel: S })),
      ads: z.array(adShape),
      usdtRequests: z.array(z.object({
        id: N, userLabel: S, kind: S, amountMicro: N, network: S,
        txHash: S, address: S, status: S, adminNote: S, createdAt: S,
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      await expireP2pOrders(db);
      const users = await db.select().from(schema.users);
      const methods = await db.select().from(schema.paymentMethods);
      const label = (id: number) => {
        const u = users.find((x) => x.id === id);
        return u ? `${u.name} (${u.walletId})` : `user ${id}`;
      };
      const orders = await db.select().from(schema.p2pOrders)
        .orderBy(desc(schema.p2pOrders.id)).limit(100);
      const sorted = [...orders].sort((a, b) =>
        (a.status === "disputed" ? 0 : 1) - (b.status === "disputed" ? 0 : 1));
      const ads = await db.select().from(schema.p2pAds)
        .orderBy(desc(schema.p2pAds.id)).limit(100);
      const reqs = await db.select().from(schema.usdtRequests)
        .orderBy(desc(schema.usdtRequests.id)).limit(100);
      return {
        orders: sorted.map((o) => ({
          ...publicOrder(o, admin.id, users),
          buyerLabel: label(o.buyerId), sellerLabel: label(o.sellerId),
        })),
        ads: await Promise.all(ads.map((a) => publicAd(db, a, admin.id, users, methods))),
        usdtRequests: reqs.map((r) => ({
          id: r.id, userLabel: label(r.userId), kind: r.kind,
          amountMicro: r.amountMicro, network: r.network, txHash: r.txHash,
          address: r.address, status: r.status, adminNote: r.adminNote,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  adminResolveOrder: defineAction({
    description: "Admin: resolve a disputed/stuck P2P order by releasing escrow to the buyer or refunding the seller, with an auditable reason.",
    request: z.object({
      ...tokenArg, orderId: N.int().positive(),
      decision: z.enum(["release", "refund"]),
      reason: S.trim().min(3).max(500),
    }),
    response: z.object({ ok: B, status: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const [o] = await db.select().from(schema.p2pOrders)
        .where(eq(schema.p2pOrders.id, args.orderId));
      if (!o) throw new Error("Order not found.");
      if (!["disputed", "paid", "pending_payment"].includes(o.status)) {
        throw new Error(`Order is ${o.status.replace(/_/g, " ")} — escrow is already settled.`);
      }
      if (args.decision === "release") {
        await releaseEscrowToBuyer(db, o, `Admin decision: ${args.reason}`);
      } else {
        await refundEscrowToSeller(db, o, "refunded");
        await notify(db, o.buyerId, "Admin refunded the seller",
          `Order ${o.ref}: escrow returned to the seller. Reason: ${args.reason}`, "security");
        await notify(db, o.sellerId, "Escrow returned to you",
          `Order ${o.ref}: ${usdtText(o.amountMicro)} returned from escrow. Reason: ${args.reason}`, "security");
      }
      await audit(db, admin.id, "p2p_admin_resolve",
        `${o.ref} ${args.decision}: ${args.reason}`);
      ctx.invalidateQueries();
      return { ok: true, status: args.decision === "release" ? "completed" : "refunded" };
    },
  }),

  adminDecideUsdt: defineAction({
    description: "Admin: approve or reject a USDT deposit (credits balance) or withdrawal (settles held escrow) after real verification.",
    request: z.object({
      ...tokenArg, requestId: N.int().positive(),
      approve: B, note: S.max(500).default(""),
    }),
    response: z.object({ ok: B, status: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const [r] = await db.select().from(schema.usdtRequests)
        .where(eq(schema.usdtRequests.id, args.requestId));
      if (!r) throw new Error("Request not found.");
      if (r.status !== "pending") throw new Error(`Request is already ${r.status}.`);
      if (args.approve && r.kind === "deposit") {
        await adjustUsdt(db, r.userId, r.amountMicro, 0);
        await notify(db, r.userId, "USDT deposit credited",
          `${usdtText(r.amountMicro)} credited to your P2P balance after on-chain verification.`, "money");
      } else if (args.approve && r.kind === "withdrawal") {
        await adjustUsdt(db, r.userId, 0, -r.amountMicro);
        await notify(db, r.userId, "USDT withdrawal sent",
          `${usdtText(r.amountMicro)} withdrawal approved and sent to your ${r.network} address.`, "money");
      } else if (!args.approve && r.kind === "withdrawal") {
        await adjustUsdt(db, r.userId, r.amountMicro, -r.amountMicro);
        await notify(db, r.userId, "USDT withdrawal rejected",
          `${usdtText(r.amountMicro)} returned to your available balance.${args.note ? ` ${args.note}` : ""}`, "money");
      } else {
        await notify(db, r.userId, "USDT deposit rejected",
          `Your ${usdtText(r.amountMicro)} deposit could not be verified.${args.note ? ` ${args.note}` : ""}`, "money");
      }
      await db.update(schema.usdtRequests).set({
        status: args.approve ? "approved" : "rejected",
        adminNote: args.note, decidedBy: admin.id,
      }).where(eq(schema.usdtRequests.id, r.id));
      await audit(db, admin.id, "usdt_request_decided",
        `#${r.id} ${r.kind} ${usdtText(r.amountMicro)} ${args.approve ? "approved" : "rejected"}: ${args.note}`);
      ctx.invalidateQueries();
      return { ok: true, status: args.approve ? "approved" : "rejected" };
    },
  }),

  adminSetAdStatus: defineAction({
    description: "Admin: pause or close a P2P ad for moderation, with audit log.",
    request: z.object({
      ...tokenArg, id: N.int().positive(),
      status: z.enum(["active", "paused", "closed"]),
    }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      await db.update(schema.p2pAds)
        .set({ status: args.status, updatedAt: new Date() })
        .where(eq(schema.p2pAds.id, args.id));
      await audit(db, admin.id, "p2p_ad_moderation", `ad #${args.id} -> ${args.status}`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminProviderKeys: defineAction({
    description: "Admin: masked status of provider API keys (Configured ••••last4 / Not Configured). Keys themselves are never returned.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      providers: z.array(z.object({
        provider: S, configured: B, last4: NS, updatedAt: NS,
      })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db.select().from(schema.providerKeys);
      return {
        providers: PROVIDERS.map((p) => {
          const row = rows.find((r) => r.provider === p);
          return {
            provider: p, configured: !!row,
            last4: row?.last4 ?? null,
            updatedAt: row?.updatedAt.toISOString() ?? null,
          };
        }),
      };
    },
  }),

  adminSaveProviderKey: defineAction({
    description: "Admin: save a provider API key (a pasted endpoint URL is reduced to the key part) and immediately test it with a real provider call. Stored AES-GCM encrypted server-side, never returned to any frontend, never logged.",
    request: z.object({
      ...tokenArg, provider: z.enum(PROVIDERS), key: S.trim().min(8).max(512),
    }),
    response: z.object({
      ok: B, configured: B, last4: S, testOk: B, message: S,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const { value, extractedFromUrl } = normalizeProviderKey(args.provider, args.key);
      const formatError = providerKeyFormatError(args.provider, value);
      if (formatError) throw new Error(formatError);
      const { ciphertext, iv } = await encryptSecret(db, value);
      const last4 = value.slice(-4);
      await db.insert(schema.providerKeys).values({
        provider: args.provider, ciphertext, iv, last4,
        updatedBy: admin.id, updatedAt: new Date(),
      }).onConflictDoUpdate({
        target: schema.providerKeys.provider,
        set: { ciphertext, iv, last4, updatedBy: admin.id, updatedAt: new Date() },
      });
      await audit(db, admin.id, "provider_key_saved", `${args.provider} key saved (••••${last4})`);
      // Test immediately so Save is never a dead end: the admin sees the
      // provider's real verdict (and plain fix steps) in the same tap.
      const result = await testProvider(args.provider, value);
      await audit(db, admin.id, "provider_key_tested",
        `${args.provider}: ${result.ok ? "success" : "failed"} (on save)`);
      ctx.invalidateQueries();
      return {
        ok: true, configured: true, last4, testOk: result.ok,
        message: (extractedFromUrl
          ? `You pasted a full endpoint URL — only the API key part (••••${last4}) was saved. `
          : `Saved securely (••••${last4}). It will never be shown again. `)
          + result.message,
      };
    },
  }),

  adminRemoveProviderKey: defineAction({
    description: "Admin: remove a stored provider API key.",
    request: z.object({ ...tokenArg, provider: z.enum(PROVIDERS) }),
    response: z.object({ ok: B }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      await db.delete(schema.providerKeys)
        .where(eq(schema.providerKeys.provider, args.provider));
      await audit(db, admin.id, "provider_key_removed", `${args.provider} key removed`);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminTestProviderKey: defineAction({
    description: "Admin: test a saved provider key with a real provider API call and report the provider's real result (key never exposed).",
    request: z.object({ ...tokenArg, provider: z.enum(PROVIDERS) }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const key = await getProviderKey(db, args.provider);
      if (!key) {
        return { ok: false, message: "No key saved for this provider yet. Paste the key above and Save first." };
      }
      const result = await testProvider(args.provider, key);
      await audit(db, admin.id, "provider_key_tested",
        `${args.provider}: ${result.ok ? "success" : "failed"}`);
      return result;
    },
  }),

  myNfts: defineAction({
    description: "Scans the user's connected EVM addresses for real NFTs using the admin-saved Alchemy/Moralis/OpenSea key server-side. Honest empty state when none are held or no key is configured.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      configured: B, provider: NS,
      nfts: z.array(z.object({
        id: S, name: S, collection: S, tokenId: S, network: S,
        imageUrl: NS, contract: S, address: S,
      })),
      errors: z.array(S),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const wallets = await db.select().from(schema.connectedWallets)
        .where(eq(schema.connectedWallets.userId, me.id));
      const evm = wallets.filter((w) => /^0x[0-9a-fA-F]{40}$/.test(w.address));
      const alchemy = await getProviderKey(db, "alchemy");
      const moralis = alchemy ? null : await getProviderKey(db, "moralis");
      const opensea = alchemy || moralis ? null : await getProviderKey(db, "opensea");
      const provider = alchemy ? "alchemy" : moralis ? "moralis" : opensea ? "opensea" : null;
      if (!provider) return { configured: false, provider: null, nfts: [], errors: [] };
      const nfts: {
        id: string; name: string; collection: string; tokenId: string;
        network: string; imageUrl: string | null; contract: string; address: string;
      }[] = [];
      const errors: string[] = [];
      const alchemyNets: Record<string, string> = {
        ethereum: "eth-mainnet", polygon: "polygon-mainnet",
        arbitrum: "arb-mainnet", optimism: "opt-mainnet", base: "base-mainnet",
      };
      for (const w of evm.slice(0, 6)) {
        try {
          if (alchemy) {
            const net = alchemyNets[w.networkKey] ?? "eth-mainnet";
            const res = await fetch(
              `https://${net}.g.alchemy.com/nft/v3/${alchemy}/getNFTsForOwner`
              + `?owner=${w.address}&withMetadata=true&pageSize=24`);
            if (!res.ok) {
              const body = (await res.text()).slice(0, 160);
              throw new Error(res.status === 401 || res.status === 403
                ? "Alchemy rejected the saved API key (not authenticated). The administrator must save a current Alchemy key in the admin console (Go-Live → NFT gallery) and test it there."
                : `Alchemy ${res.status}: ${body}`);
            }
            const data = await res.json() as {
              ownedNfts?: {
                tokenId?: string; name?: string;
                contract?: { address?: string; name?: string; openSeaMetadata?: { collectionName?: string } };
                collection?: { name?: string };
                image?: { cachedUrl?: string; originalUrl?: string; thumbnailUrl?: string };
              }[];
            };
            for (const n of data.ownedNfts ?? []) {
              nfts.push({
                id: `${w.networkKey}-${n.contract?.address ?? ""}-${n.tokenId ?? ""}`,
                name: n.name || `#${n.tokenId ?? "?"}`,
                collection: n.collection?.name
                  || n.contract?.openSeaMetadata?.collectionName
                  || n.contract?.name || "Unknown collection",
                tokenId: n.tokenId ?? "",
                network: w.networkKey,
                imageUrl: ipfsToHttp(n.image?.cachedUrl || n.image?.originalUrl || n.image?.thumbnailUrl),
                contract: n.contract?.address ?? "",
                address: w.address,
              });
            }
          } else if (moralis) {
            const res = await fetch(
              `https://deep-index.moralis.io/api/v2.2/${w.address}/nft?chain=eth&format=decimal&limit=24`,
              { headers: { "X-API-Key": moralis, accept: "application/json" } });
            if (!res.ok) throw new Error(`Moralis ${res.status}: ${(await res.text()).slice(0, 160)}`);
            const data = await res.json() as {
              result?: {
                token_id?: string; name?: string; token_address?: string;
                normalized_metadata?: { name?: string; image?: string };
              }[];
            };
            for (const n of data.result ?? []) {
              nfts.push({
                id: `ethereum-${n.token_address ?? ""}-${n.token_id ?? ""}`,
                name: n.normalized_metadata?.name || `#${n.token_id ?? "?"}`,
                collection: n.name || "Unknown collection",
                tokenId: n.token_id ?? "",
                network: "ethereum",
                imageUrl: ipfsToHttp(n.normalized_metadata?.image),
                contract: n.token_address ?? "",
                address: w.address,
              });
            }
          } else if (opensea) {
            const res = await fetch(
              `https://api.opensea.io/api/v2/chain/ethereum/account/${w.address}/nfts?limit=24`,
              { headers: { "x-api-key": opensea, accept: "application/json" } });
            if (!res.ok) throw new Error(`OpenSea ${res.status}: ${(await res.text()).slice(0, 160)}`);
            const data = await res.json() as {
              nfts?: {
                identifier?: string; name?: string; collection?: string;
                image_url?: string; contract?: string;
              }[];
            };
            for (const n of data.nfts ?? []) {
              nfts.push({
                id: `ethereum-${n.contract ?? ""}-${n.identifier ?? ""}`,
                name: n.name || `#${n.identifier ?? "?"}`,
                collection: n.collection || "Unknown collection",
                tokenId: n.identifier ?? "",
                network: "ethereum",
                imageUrl: ipfsToHttp(n.image_url),
                contract: n.contract ?? "",
                address: w.address,
              });
            }
          }
        } catch (e) {
          errors.push(`${w.networkKey} ${w.address.slice(0, 8)}…: ${
            e instanceof Error ? e.message : "request failed"}`);
        }
      }
      return { configured: true, provider, nfts, errors };
    },
  }),

  providerStatus: defineAction({
    description: "Which provider integrations are configured (booleans only, never keys), so feature screens can enable real execution.",
    request: z.object({ ...tokenArg }),
    response: z.object({
      nft: B, emailOtp: B, moonpay: B, transak: B, swap: B,
      reown: B, safepay: B, payfast: B, coingecko: B,
      reownProjectId: NS,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(ctx, args.token);
      const has = async (p: ProviderName) => !!(await getProviderKey(db, p));
      const reownProjectId = await getProviderKey(db, "reown");
      return {
        nft: (await has("alchemy")) || (await has("moralis")) || (await has("opensea")),
        emailOtp: ((await has("resend")) || (await has("sendgrid"))) && (await has("email_from")),
        moonpay: (await has("moonpay")) && (await has("moonpay_secret")),
        transak: await has("transak"),
        swap: (await has("oneinch")) || (await has("zerox")) || (await has("jupiter")),
        reown: !!reownProjectId,
        safepay: (await has("safepay")) && (await has("safepay_secret")),
        payfast: (await has("payfast")) && (await has("payfast_secret")),
        coingecko: await has("coingecko"),
        // Project ID is a public identifier (not a secret); the client needs
        // it to open WalletConnect sessions.
        reownProjectId,
      };
    },
  }),

  lidoApr: defineAction({
    description: "Real Lido stETH staking APR from Lido's public API (no key needed).",
    request: z.object({ ...tokenArg }),
    response: z.object({ apr: NN, error: NS }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      try {
        const res = await fetch("https://eth-api.lido.fi/v1/protocol/steth/apr/sma",
          { signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error(`Lido API HTTP ${res.status}`);
        const j = await res.json() as { data?: { smaApr?: number } };
        const apr = j.data?.smaApr;
        return { apr: typeof apr === "number" ? apr : null, error: null };
      } catch (e) {
        return { apr: null, error: e instanceof Error ? e.message : "Lido API unreachable" };
      }
    },
  }),

  buySellCheckout: defineAction({
    description: "Generates a real MoonPay (HMAC-signed server-side) or Transak checkout URL for buy/sell once partner keys are saved. Never simulates an order.",
    request: z.object({
      ...tokenArg, provider: z.enum(["moonpay", "transak"]),
      side: z.enum(["buy", "sell"]), currencyCode: S.trim().min(2).max(20),
      fiatAmount: N.positive().max(10_000_000), fiatCurrency: S.trim().min(3).max(3),
      walletAddress: S.trim().max(120).default(""),
    }),
    response: z.object({ url: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      if (args.provider === "moonpay") {
        const pk = await getProviderKey(db, "moonpay");
        const secret = await getProviderKey(db, "moonpay_secret");
        if (!pk || !secret) {
          throw new Error("MoonPay is not fully configured: admin must save the publishable key AND secret key in Admin → Go-Live (partner approval at moonpay.com/business).");
        }
        const base = args.side === "buy"
          ? "https://buy.moonpay.com" : "https://sell.moonpay.com";
        const params = new URLSearchParams({
          apiKey: pk,
          currencyCode: args.currencyCode.toLowerCase(),
          baseCurrencyCode: args.fiatCurrency.toLowerCase(),
          baseCurrencyAmount: String(args.fiatAmount),
          externalCustomerId: me.walletId,
          ...(args.walletAddress ? { walletAddress: args.walletAddress } : {}),
        });
        const query = `?${params.toString()}`;
        const key = await crypto.subtle.importKey(
          "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        const sig = await crypto.subtle.sign("HMAC", key, enc.encode(query));
        const signature = btoa(String.fromCharCode(...new Uint8Array(sig)));
        return { url: `${base}${query}&signature=${encodeURIComponent(signature)}` };
      }
      const apiKey = await getProviderKey(db, "transak");
      if (!apiKey) {
        throw new Error("Transak is not configured: admin must save the partner API key in Admin → Go-Live (partner approval at transak.com).");
      }
      const params = new URLSearchParams({
        apiKey,
        productsAvailed: args.side === "buy" ? "BUY" : "SELL",
        cryptoCurrencyCode: args.currencyCode.toUpperCase(),
        fiatCurrency: args.fiatCurrency.toUpperCase(),
        fiatAmount: String(args.fiatAmount),
        partnerCustomerId: me.walletId,
        ...(args.walletAddress ? { walletAddress: args.walletAddress } : {}),
      });
      return { url: `https://global.transak.com/?${params.toString()}` };
    },
  }),

  swapQuote: defineAction({
    description: "Real swap quote + unsigned transaction from 1inch/0x (EVM) or Jupiter (Solana) using the admin-saved key. The user's own wallet signs; nothing is marked complete here.",
    request: z.object({
      ...tokenArg, fromKey: S.max(60), toKey: S.max(60),
      amount: S.trim().min(1).max(40), slippage: N.min(0.01).max(20).default(0.5),
      fromAddress: S.trim().max(120).default(""),
    }),
    response: z.object({
      provider: S, toAmount: S, toAmountText: S,
      tx: z.object({ to: S, data: S, value: S, gas: NS }).nullable(),
      message: S,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(ctx, args.token);
      const from = tokenByKey(args.fromKey);
      const to = tokenByKey(args.toKey);
      if (!from || !to) throw new Error("Unknown asset pair.");
      const amountNum = Number(args.amount);
      if (!(amountNum > 0)) throw new Error("Enter an amount greater than zero.");
      const oneinch = await getProviderKey(db, "oneinch");
      const zerox = await getProviderKey(db, "zerox");
      const jupiter = await getProviderKey(db, "jupiter");
      if (!oneinch && !zerox && !jupiter) {
        throw new Error("No swap aggregator key saved yet. Admin: add a 1inch (1inch.dev), 0x (0x.org) or Jupiter (station.jup.ag) key in Admin → Go-Live.");
      }
      const net = networkByKey(from.networkKey);
      const chainId = net?.chainId;
      const srcAddr = from.contract ?? "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
      const dstAddr = to.contract ?? "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
      const amountWei = BigInt(Math.floor(amountNum * 10 ** from.decimals)).toString();
      if (oneinch && chainId && from.networkKey === to.networkKey) {
        const qs = new URLSearchParams({
          src: srcAddr, dst: dstAddr, amount: amountWei,
          slippage: String(args.slippage),
          ...(args.fromAddress ? { from: args.fromAddress } : {}),
        });
        const endpoint = args.fromAddress ? "swap" : "quote";
        const res = await fetch(
          `https://api.1inch.dev/swap/v6.0/${chainId}/${endpoint}?${qs.toString()}`,
          { headers: { Authorization: `Bearer ${oneinch}` } });
        const body = await res.text();
        if (!res.ok) throw new Error(`1inch quote failed (${res.status}): ${body.slice(0, 200)}`);
        const j = JSON.parse(body) as {
          dstAmount?: string;
          tx?: { to: string; data: string; value: string; gas?: number };
        };
        const toAmount = j.dstAmount ?? "0";
        return {
          provider: "1inch", toAmount,
          toAmountText: `${(Number(toAmount) / 10 ** to.decimals).toLocaleString("en-US", { maximumFractionDigits: 8 })} ${to.symbol}`,
          tx: j.tx ? {
            to: j.tx.to, data: j.tx.data, value: j.tx.value,
            gas: j.tx.gas ? String(j.tx.gas) : null,
          } : null,
          message: j.tx
            ? "Real 1inch transaction built. Review in your wallet and sign there — SecureWallet never holds your keys."
            : "Real 1inch quote. Connect your wallet address to build the signing transaction.",
        };
      }
      if (zerox && chainId && from.networkKey === to.networkKey) {
        const qs = new URLSearchParams({
          chainId: String(chainId), sellToken: srcAddr, buyToken: dstAddr,
          sellAmount: amountWei,
          ...(args.fromAddress ? { taker: args.fromAddress } : {}),
        });
        const res = await fetch(`https://api.0x.org/swap/permit2/quote?${qs.toString()}`,
          { headers: { "0x-api-key": zerox, "0x-version": "v2" } });
        const body = await res.text();
        if (!res.ok) throw new Error(`0x quote failed (${res.status}): ${body.slice(0, 200)}`);
        const j = JSON.parse(body) as {
          buyAmount?: string;
          transaction?: { to: string; data: string; value: string; gas?: string };
        };
        const toAmount = j.buyAmount ?? "0";
        return {
          provider: "0x", toAmount,
          toAmountText: `${(Number(toAmount) / 10 ** to.decimals).toLocaleString("en-US", { maximumFractionDigits: 8 })} ${to.symbol}`,
          tx: j.transaction ? {
            to: j.transaction.to, data: j.transaction.data,
            value: j.transaction.value, gas: j.transaction.gas ?? null,
          } : null,
          message: "Real 0x quote. Sign the transaction in your own wallet.",
        };
      }
      if (jupiter && from.networkKey === "solana" && to.networkKey === "solana") {
        const mints: Record<string, string> = {
          SOL: "So11111111111111111111111111111111111111112",
          USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
        };
        const inMint = mints[from.symbol], outMint = mints[to.symbol];
        if (!inMint || !outMint) throw new Error("Jupiter quote supports SOL/USDC/USDT pairs in SecureWallet right now.");
        const qs = new URLSearchParams({
          inputMint: inMint, outputMint: outMint,
          amount: String(Math.floor(amountNum * 10 ** from.decimals)),
          slippageBps: String(Math.round(args.slippage * 100)),
        });
        const res = await fetch(`https://api.jup.ag/swap/v1/quote?${qs.toString()}`,
          { headers: { "x-api-key": jupiter } });
        const body = await res.text();
        if (!res.ok) throw new Error(`Jupiter quote failed (${res.status}): ${body.slice(0, 200)}`);
        const j = JSON.parse(body) as { outAmount?: string };
        const toAmount = j.outAmount ?? "0";
        return {
          provider: "Jupiter", toAmount,
          toAmountText: `${(Number(toAmount) / 10 ** to.decimals).toLocaleString("en-US", { maximumFractionDigits: 8 })} ${to.symbol}`,
          tx: null,
          message: "Real Jupiter quote. Sign the swap in your Solana wallet (Phantom/Solflare) — in-app signing needs the Solana wallet adapter.",
        };
      }
      throw new Error(
        "Saved aggregator key does not cover this pair/network. 1inch/0x cover same-network EVM swaps; Jupiter covers Solana pairs. Cross-chain swaps need a bridge provider.");
    },
  }),

  requestEmailOtp: defineAction({
    description: "Sends a real 6-digit email OTP (10-minute expiry) via the admin-configured Resend/SendGrid account.",
    request: z.object({ ...tokenArg }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const resend = await getProviderKey(db, "resend");
      const sendgrid = await getProviderKey(db, "sendgrid");
      const from = await getProviderKey(db, "email_from");
      if ((!resend && !sendgrid) || !from) {
        throw new Error("Email is not configured yet: admin must save a Resend (resend.com) or SendGrid (sendgrid.com) API key plus the verified From address in Admin → Go-Live.");
      }
      const recent = await db.select().from(schema.emailOtps).where(and(
        eq(schema.emailOtps.userId, me.id),
        gte(schema.emailOtps.createdAt, new Date(Date.now() - 60_000))));
      if (recent.length >= 3) throw new Error("Too many codes requested. Wait a minute and try again.");
      const code = String(Math.floor(100000 + Math.random() * 900000));
      const salt = randHex(16);
      await db.insert(schema.emailOtps).values({
        userId: me.id, codeHash: await pbkdf2(code, salt), codeSalt: salt,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      });
      const subject = "Your SecureWallet verification code";
      const text = `Your SecureWallet code is ${code}. It expires in 10 minutes. `
        + "Never share this code — SecureWallet will never ask for it in chat.";
      let res: Response;
      if (resend) {
        res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resend}`, "content-type": "application/json" },
          body: JSON.stringify({ from, to: [me.email], subject, text }),
        });
      } else {
        res = await fetch("https://api.sendgrid.com/v3/mail/send", {
          method: "POST",
          headers: { Authorization: `Bearer ${sendgrid}`, "content-type": "application/json" },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: me.email }] }],
            from: { email: from }, subject,
            content: [{ type: "text/plain", value: text }],
          }),
        });
      }
      if (!res.ok) {
        const body = (await res.text()).slice(0, 200);
        throw new Error(`Email provider rejected the send (${res.status}): ${body}. Check the API key and verified From domain in Admin → Go-Live.`);
      }
      await secEvent(db, me.id, "email_otp_sent", `OTP emailed to ${me.email}`);
      return { ok: true, message: `Code sent to ${me.email}. It expires in 10 minutes.` };
    },
  }),

  verifyEmailOtp: defineAction({
    description: "Verifies the emailed 6-digit code and marks the email verified.",
    request: z.object({ ...tokenArg, code: S.trim().regex(/^\d{6}$/) }),
    response: z.object({ ok: B, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      const rows = await db.select().from(schema.emailOtps)
        .where(eq(schema.emailOtps.userId, me.id))
        .orderBy(desc(schema.emailOtps.id)).limit(1);
      const row = rows[0];
      if (!row || row.used === 1) throw new Error("No active code. Request a new code first.");
      if (row.expiresAt.getTime() < Date.now()) throw new Error("Code expired. Request a new code.");
      if (row.attempts >= 5) throw new Error("Too many wrong attempts. Request a new code.");
      const ok = timingSafeEq(await pbkdf2(args.code, row.codeSalt), row.codeHash);
      if (!ok) {
        await db.update(schema.emailOtps)
          .set({ attempts: row.attempts + 1 }).where(eq(schema.emailOtps.id, row.id));
        throw new Error(`Wrong code. ${5 - (row.attempts + 1)} attempts left.`);
      }
      await db.update(schema.emailOtps).set({ used: 1 }).where(eq(schema.emailOtps.id, row.id));
      await db.update(schema.users).set({ emailVerified: 1 }).where(eq(schema.users.id, me.id));
      await secEvent(db, me.id, "email_verified", `Email ${me.email} verified by OTP`);
      ctx.invalidateQueries();
      return { ok: true, message: "Email verified." };
    },
  }),

  fiatCheckout: defineAction({
    description: "Creates a real Safepay/PayFast PKR checkout session once merchant credentials are saved. Balance is credited only on verified provider webhook or admin confirmation — never from this call.",
    request: z.object({
      ...tokenArg, provider: z.enum(["safepay", "payfast"]),
      amountPaisa: N.int().min(10000).max(100_000_000),
    }),
    response: z.object({ url: NS, message: S }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const me = await requireUser(ctx, args.token);
      if (args.provider === "safepay") {
        const apiKey = await getProviderKey(db, "safepay");
        const secret = await getProviderKey(db, "safepay_secret");
        if (!apiKey || !secret) {
          throw new Error("Safepay is not fully configured: admin must save the merchant API key AND secret in Admin → Go-Live (merchant account at safepay.pk).");
        }
        const orderRef = ref("SWDEP");
        const res = await fetch("https://api.getsafepay.com/order/v1/init", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-SFPY-MERCHANT-SECRET": secret,
          },
          body: JSON.stringify({
            client: apiKey, amount: args.amountPaisa, currency: "PKR",
            environment: "production", order_id: orderRef,
          }),
        });
        const body = await res.text();
        if (!res.ok) {
          throw new Error(`Safepay rejected the session (${res.status}): ${body.slice(0, 200)}. Check merchant credentials and that your Safepay account is live (not sandbox).`);
        }
        let token = "";
        try {
          const j = JSON.parse(body) as { data?: { token?: string } };
          token = j.data?.token ?? "";
        } catch { /* handled below */ }
        if (!token) throw new Error(`Safepay session created without a checkout token: ${body.slice(0, 200)}`);
        await db.insert(schema.moneyRequests).values({
          userId: me.id, kind: "deposit", amountPaisa: args.amountPaisa,
          method: "Safepay checkout", details: `Safepay order ${orderRef}`,
        });
        return {
          url: `https://getsafepay.com/checkout/pay?tbt=${encodeURIComponent(token)}&env=production`,
          message: "Safepay checkout created. Your balance is credited after Safepay confirms payment (webhook/admin verification).",
        };
      }
      const merchantId = await getProviderKey(db, "payfast");
      const securedKey = await getProviderKey(db, "payfast_secret");
      if (!merchantId || !securedKey) {
        throw new Error("PayFast is not fully configured: admin must save the Merchant ID AND Secured Key in Admin → Go-Live (merchant account at payfast.pk).");
      }
      const basketId = ref("SWDEP");
      const form = new URLSearchParams({
        MERCHANT_ID: merchantId, SECURED_KEY: securedKey,
        BASKET_ID: basketId,
        TXNAMT: String(args.amountPaisa / 100),
        CURRENCY_CODE: "PKR",
        MERCHANT_NAME: "SecureWallet",
        PROCCODE: "00", TRAN_TYPE: "ECOMM_PURCHASE",
        CUSTOMER_EMAIL_ADDRESS: me.email,
        CUSTOMER_MOBILE_NO: "",
        SIGNATURE: "",
        VERSION: "MERCHANTCART-0.1",
        TXNDESC: `SecureWallet deposit ${basketId}`,
        SUCCESS_URL: "", FAILURE_URL: "", CHECKOUT_URL: "",
      });
      const res = await fetch(
        "https://ipg1.apps.net.pk/Ecommerce/api/Transaction/GetAccessToken",
        {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            MERCHANT_ID: merchantId, SECURED_KEY: securedKey,
            BASKET_ID: basketId, TXNAMT: String(args.amountPaisa / 100),
            CURRENCY_CODE: "PKR",
          }).toString(),
        });
      const body = await res.text();
      if (!res.ok) {
        throw new Error(`PayFast rejected the token request (${res.status}): ${body.slice(0, 200)}. Check Merchant ID/Secured Key and that the PayFast account is live.`);
      }
      let accessToken = "";
      try {
        const j = JSON.parse(body) as { ACCESS_TOKEN?: string };
        accessToken = j.ACCESS_TOKEN ?? "";
      } catch { /* handled below */ }
      if (!accessToken) throw new Error(`PayFast returned no access token: ${body.slice(0, 200)}`);
      form.set("TOKEN", accessToken);
      await db.insert(schema.moneyRequests).values({
        userId: me.id, kind: "deposit", amountPaisa: args.amountPaisa,
        method: "PayFast checkout", details: `PayFast basket ${basketId}`,
      });
      return {
        url: `https://ipg1.apps.net.pk/Ecommerce/api/Transaction/PostTransaction?${form.toString()}`,
        message: "PayFast checkout created. Your balance is credited after PayFast confirms payment (IPN webhook/admin verification).",
      };
    },
  }),

} satisfies ActionsModule;
