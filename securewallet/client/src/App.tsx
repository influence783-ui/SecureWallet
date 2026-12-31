import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Bell, CandlestickChart, Coins, Compass,
  Eye, EyeOff, History, Home, ImageIcon, Landmark, Link2, Network,
  Menu, PiggyBank, Plus, QrCode, RefreshCw,
  ScanLine, ShieldCheck, ShoppingCart, UserRound, Users, Wallet, X,
} from "lucide-react";
import { api } from "./api";
import { AuthScreens } from "./auth";
import { AdminArea } from "./admin-area";
import {
  AssetsPage, BuyPage, ExchangePage, MarketsPage, NetworksPage, PriceChart,
  ReceiveCrypto, SendCrypto, TokenRow, WalletsPage, enrichWallets, portfolioUsd, priceMap,
} from "./crypto";
import {
  MoneyRequestForm, NotificationsPage, P2PSend, ProfilePage, QrScan,
  ReceiveMoney, SecurityChecklist, TxList, parsePrefs, type Me,
} from "./account";
import { P2PPage } from "./p2p";
import {
  Card, ChangePill, Empty, IconSelect, Logo, NetworkIcon, SectionTitle, TokenIcon,
  fmtPKR, fmtUSD,
} from "./ui";
import { TOKENS, tokenByKey } from "../../server/src/catalog";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { DiscoverPage, EarnPage, NftsPage, SellPage } from "./sections";
import { LockScreen } from "./lock";
import { PaymentSuccessPopup } from "./payment-success";
import { CryptoNewsSlider } from "./news-slider";

type Page =
  | "dashboard" | "markets" | "exchange" | "send" | "receive" | "fiat" | "p2p-send" | "receive-money" | "qr-scan"
  | "deposit" | "withdraw" | "assets" | "networks" | "wallets"
  | "send-crypto" | "receive-crypto" | "buy" | "sell" | "earn" | "discover" | "nfts" | "p2p-trading"
  | "history" | "notifications" | "profile";

const TITLES: Record<Page, string> = {
  dashboard: "Wallet", markets: "Markets", exchange: "Exchange",
  send: "Send Payment", receive: "Receive",
  fiat: "PKR Wallet", "p2p-send": "Send Money",
  "receive-money": "Receive Money", "qr-scan": "Scan QR", deposit: "Add Money",
  withdraw: "Withdraw", assets: "Crypto Assets", networks: "Network Directory",
  wallets: "Connected Wallets", "send-crypto": "Send Crypto",
  "receive-crypto": "Receive Crypto", buy: "Buy Crypto", sell: "Sell Crypto",
  earn: "Earn", discover: "Discover", nfts: "NFTs", "p2p-trading": "P2P Trading",
  history: "Transaction History", notifications: "Notifications",
  profile: "Profile & Security",
};
const TITLES_UR: Partial<Record<Page, string>> = {
  dashboard: "Dashboard", fiat: "PKR Wallet", "p2p-send": "Paisay Bhejen",
  "receive-money": "Paisay Len", history: "Transaction History",
  notifications: "Notifications", profile: "Profile aur Security",
  assets: "Crypto Assets", networks: "Networks",
};

export function App() {
  const qc = useQueryClient();
  const [token, setToken] = useState(() => localStorage.getItem("sw_token") ?? "");
  const [page, setPage] = useState<Page>("dashboard");
  const [preset, setPreset] = useState<string | undefined>(undefined);
  const [qrRecipient, setQrRecipient] = useState<string | undefined>(undefined);
  const [qrAmount, setQrAmount] = useState<string | undefined>(undefined);
  const [locked, setLocked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Separate admin console lives at #/admin — never in the user menu/panel.
  const [adminRoute, setAdminRoute] = useState(
    () => typeof window !== "undefined" && window.location.hash.startsWith("#/admin"));
  useEffect(() => {
    const onHash = () => setAdminRoute(window.location.hash.startsWith("#/admin"));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const closeAdmin = () => {
    window.location.hash = "";
    setAdminRoute(false);
  };

  const bootstrap = useQuery({
    queryKey: ["bootstrap"],
    queryFn: () => api.getBootstrap({}),
    // Live market feed: prices, 24h change, cap, volume, PKR rate and
    // global stats auto-refresh every 30 seconds while the app is open.
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => api.me({ token }),
    enabled: !!token,
    retry: false,
  });
  const walletsQ = useQuery({
    queryKey: ["wallets", token],
    queryFn: () => api.myWallets({ token }),
    enabled: !!token && !!me.data,
    retry: false,
  });
  const rawWallets = walletsQ.data?.wallets ?? [];
  const enrichedQ = useQuery({
    queryKey: ["wallet-balances", rawWallets.map((w) => `${w.networkKey}:${w.address}`).join("|")],
    queryFn: () => enrichWallets(rawWallets),
    enabled: rawWallets.length > 0,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const refreshMarket = useMutation({
    mutationFn: () => api.refreshMarket({}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bootstrap"] }),
    onError: () => undefined,
  });
  const logoutMut = useMutation({
    mutationFn: (all: boolean) => api.logout({ token, allDevices: all }),
    onSettled: () => {
      localStorage.removeItem("sw_token");
      setToken("");
      setPage("dashboard");
      qc.clear();
    },
  });

  // Only an explicit session/account refusal ends the saved session.
  // A transient failure (busy server, dropped connection) must never
  // silently throw the user back to the login screen looking logged out.
  const meErrorText = me.error instanceof Error ? me.error.message : "";
  const sessionEnded = /session expired|account not found|account is suspended/i.test(meErrorText);
  useEffect(() => {
    if (me.error && token && sessionEnded) {
      localStorage.removeItem("sw_token");
      setToken("");
    }
  }, [me.error, token, sessionEnded]);

  const prefs = me.data ? parsePrefs(me.data.user.prefs) : {};
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === "light" || prefs.theme === "dark") root.dataset.theme = prefs.theme;
    else delete root.dataset.theme;
  }, [prefs.theme]);

  // App lock: when enabled, the app starts locked on every fresh open
  // (previously reopening bypassed the lock entirely), auto-locks after
  // the chosen inactivity period, and locks if it stayed in the
  // background longer than that period.
  const autoLockMinutes = prefs.autoLockMinutes ?? 0;
  const lockCheckedFor = useRef("");
  useEffect(() => {
    if (!token || !me.data) return;
    if (lockCheckedFor.current === token) return;
    lockCheckedFor.current = token;
    if (autoLockMinutes > 0) setLocked(true);
  }, [token, me.data, autoLockMinutes]);
  useEffect(() => {
    if (!token || !me.data || autoLockMinutes <= 0 || locked) return;
    const periodMs = autoLockMinutes * 60_000;
    let timer = window.setTimeout(() => setLocked(true), periodMs);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLocked(true), periodMs);
    };
    const events = ["pointerdown", "keydown", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= periodMs) setLocked(true);
      else reset();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [token, me.data, autoLockMinutes, locked]);

  // Single slide-in menu: Esc closes, page scroll locks while open.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [menuOpen]);

  const go = (p: string, presetArg?: string) => {
    setPreset(presetArg);
    setPage(p as Page);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  if (adminRoute) {
    return (
      <div className="min-h-screen" style={{ background: "var(--bg)" }}>
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <AdminArea onExit={closeAdmin} />
      </div>
    );
  }
  if (!token) {
    return (
      <div className="min-h-screen" style={{ background: "var(--bg)" }}>
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        {/* Login never waits on the market feed: render auth immediately,
            prices fill in when bootstrap lands. */}
        <AuthScreens
          userCount={bootstrap.data?.userCount ?? 1}
          prices={bootstrap.data?.prices ?? []}
          onAuth={(t) => { localStorage.setItem("sw_token", t); setToken(t); }}
        />
      </div>
    );
  }
  if (me.error && !sessionEnded) {
    return (
      <div className="min-h-screen" style={{ background: "var(--bg)" }}>
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <main className="mx-auto w-full max-w-md px-4 py-12">
          <Card className="rise text-center">
            <h2 className="text-xl font-extrabold">You are still logged in</h2>
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
              SecureWallet could not load your wallet just now ({meErrorText || "connection problem"}).
              Your account and money are safe — this is a loading problem, not a login problem.
            </p>
            <button type="button" className="btn-primary mt-4 w-full"
              disabled={me.isFetching} onClick={() => void me.refetch()}>
              {me.isFetching ? "Retrying…" : "Retry loading my wallet"}
            </button>
            <button type="button" className="btn-ghost mt-3 w-full"
              onClick={() => logoutMut.mutate(false)}>
              Log out instead
            </button>
          </Card>
        </main>
      </div>
    );
  }
  if (me.isPending || !me.data) {
    return (
      <div className="min-h-screen p-8 text-center font-semibold" style={{ background: "var(--bg)", color: "var(--dim)" }}>
        Loading your wallet…
      </div>
    );
  }

  if (locked) {
    return (
      <LockScreen token={token} name={me.data.user.name} hasPin={me.data.user.hasPin}
        onUnlock={() => setLocked(false)}
        onLogout={() => { setLocked(false); logoutMut.mutate(false); }} />
    );
  }
  const user = me.data.user;
  const prices = bootstrap.data?.prices ?? [];
  const pkrPerUsd = bootstrap.data?.pkrPerUsd ?? null;
  const wallets = enrichedQ.data ?? rawWallets;
  const ur = prefs.language === "ur";
  const title = (ur && TITLES_UR[page]) || TITLES[page];

  const nav: { page: Page; label: string; icon: React.ReactNode }[] = [
    { page: "dashboard", label: "Wallet", icon: <Home size={19} /> },
    { page: "markets", label: "Markets", icon: <CandlestickChart size={19} /> },
    { page: "exchange", label: "Exchange", icon: <ArrowLeftRight size={19} /> },
    { page: "p2p-trading", label: "P2P Trading", icon: <Users size={19} /> },
    { page: "send", label: "Send Payment", icon: <ArrowUpRight size={19} /> },
    { page: "receive", label: "Receive", icon: <ArrowDownLeft size={19} /> },
    { page: "buy", label: "Buy Crypto", icon: <ShoppingCart size={19} /> },
    { page: "sell", label: "Sell Crypto", icon: <Landmark size={19} /> },
    { page: "earn", label: "Earn", icon: <PiggyBank size={19} /> },
    { page: "discover", label: "Discover", icon: <Compass size={19} /> },
    { page: "nfts", label: "NFTs", icon: <ImageIcon size={19} /> },
    { page: "fiat", label: "PKR Wallet", icon: <Wallet size={19} /> },
    { page: "assets", label: "Crypto Assets", icon: <Coins size={19} /> },
    { page: "networks", label: "Networks", icon: <Network size={19} /> },
    { page: "wallets", label: "Connected Wallets", icon: <Link2 size={19} /> },
    { page: "history", label: "History", icon: <History size={19} /> },
    { page: "notifications", label: "Notifications", icon: <Bell size={19} /> },
    { page: "profile", label: "Profile & Security", icon: <UserRound size={19} /> },
  ];

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      <div className="mx-auto w-full max-w-6xl">
        <div className="min-w-0 flex-1">
          {/* Top bar */}
          <header className="sticky top-0 z-40 mt-2 flex items-center gap-2 px-3 pb-2.5 pt-safe sm:gap-3 sm:px-4 lg:mt-0"
            style={{ background: "color-mix(in srgb, var(--bg) 88%, transparent)", backdropFilter: "blur(10px)" }}>
            <button type="button" className="btn-ghost !min-h-10 !px-3" aria-label="Open menu"
              aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
              <Menu size={20} />
            </button>
            <Logo size={34} />
            <h1 className="min-w-0 flex-1 truncate text-lg font-extrabold sm:text-xl">{title}</h1>
            <button type="button" className="btn-ghost !min-h-10 inline-flex items-center gap-1.5 !px-3 text-sm"
              aria-label="Refresh live prices" disabled={refreshMarket.isPending}
              onClick={() => refreshMarket.mutate()}>
              <RefreshCw size={15} className={refreshMarket.isPending ? "animate-spin" : ""} />
              <span className="hidden sm:inline">Prices</span>
            </button>
            <button type="button" className="btn-ghost relative !min-h-10 !px-3"
              aria-label={`Notifications, ${me.data.unread} unread`} onClick={() => go("notifications")}>
              <Bell size={18} />
              {me.data.unread > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold text-white"
                  style={{ background: "var(--error)" }}>{me.data.unread}</span>
              )}
            </button>
            <button type="button" aria-label="Open profile" onClick={() => go("profile")}
              className="flex h-10 w-10 items-center justify-center rounded-full font-extrabold text-white"
              style={{ background: "linear-gradient(135deg,#2563eb,#10b981)" }}>
              {user.name.slice(0, 1).toUpperCase()}
            </button>
          </header>

          <main className="px-3 pb-8 sm:px-4 sm:pb-10">
            {bootstrap.data?.marketError && (
              <p className="mb-3 rounded-xl px-3 py-2 text-sm font-semibold"
                style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
                {bootstrap.data.marketError}
              </p>
            )}
            {user.walletFrozen && (
              <p className="mb-3 rounded-xl px-3 py-2 text-sm font-bold"
                style={{ color: "var(--error)", background: "color-mix(in srgb, var(--error) 12%, transparent)" }}>
                Your wallet is frozen{user.freezeReason ? `: ${user.freezeReason}` : ""}. Contact the administrator.
              </p>
            )}

            {page === "dashboard" && (
              <Dashboard token={token} me={me.data} prices={prices} pkrPerUsd={pkrPerUsd}
                wallets={wallets} walletsLoading={walletsQ.isPending}
                fetchedAt={bootstrap.data?.fetchedAt ?? null} go={go} />
            )}
            {page === "fiat" && (
              <div className="rise space-y-3 sm:space-y-4">
                <BalanceCard me={me.data} pkrPerUsd={pkrPerUsd} cryptoUsd={portfolioUsd(wallets, prices).total} go={go} />
                <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
                  <P2PSend token={token} me={me.data} go={go} />
                  <ReceiveMoney me={me.data} />
                </div>
                <Card>
                  <SectionTitle>Recent PKR activity</SectionTitle>
                  <TxList token={token} compact />
                </Card>
              </div>
            )}
            {page === "p2p-send" && <div className="rise mx-auto max-w-xl"><P2PSend token={token} me={me.data} go={go} /></div>}
            {page === "receive-money" && <div className="rise mx-auto max-w-xl"><ReceiveMoney me={me.data} /></div>}
            {page === "qr-scan" && (
              <div className="rise mx-auto max-w-xl space-y-4">
                <QrScan onResult={(id, amount) => { setQrRecipient(id); setQrAmount(amount); }} />
                {qrRecipient && (
                  <P2PSend key={`${qrRecipient}-${qrAmount ?? ""}`} token={token} me={me.data} go={go}
                    presetRecipient={qrRecipient} presetAmount={qrAmount} viaQr
                    onDone={() => { setQrRecipient(undefined); setQrAmount(undefined); }} />
                )}
              </div>
            )}
            {page === "deposit" && <div className="rise mx-auto max-w-xl"><MoneyRequestForm token={token} me={me.data} kind="deposit" go={go} /></div>}
            {page === "withdraw" && <div className="rise mx-auto max-w-xl"><MoneyRequestForm token={token} me={me.data} kind="withdrawal" go={go} /></div>}
            {page === "assets" && (
              <AssetsPage token={token} prices={prices} pkrPerUsd={pkrPerUsd} wallets={wallets}
                favorites={me.data.favorites}
                disabledTokens={bootstrap.data?.disabledTokens ?? []}
                disabledNetworks={bootstrap.data?.disabledNetworks ?? []} go={go} />
            )}
            {page === "networks" && (
              <NetworksPage wallets={wallets}
                disabledNetworks={bootstrap.data?.disabledNetworks ?? []} go={go} />
            )}
            {page === "wallets" && <WalletsPage token={token} wallets={wallets} presetNetwork={preset} />}
            {page === "send-crypto" && (
              <div className="mx-auto max-w-xl">
                <SendCrypto token={token} wallets={wallets} prices={prices} presetToken={preset} go={go} />
              </div>
            )}
            {page === "receive-crypto" && (
              <div className="mx-auto max-w-xl">
                <ReceiveCrypto wallets={wallets} presetToken={preset} go={go} />
              </div>
            )}
            {page === "markets" && (
              <MarketsPage token={token} prices={prices} pkrPerUsd={pkrPerUsd}
                favorites={me.data.favorites} global={bootstrap.data?.global ?? null}
                fetchedAt={bootstrap.data?.fetchedAt ?? null} go={go} />
            )}
            {page === "exchange" && <div className="mx-auto max-w-xl"><ExchangePage token={token} prices={prices} presetToken={preset} /></div>}
            {page === "p2p-trading" && (
              <div className="mx-auto max-w-3xl">
                <P2PPage token={token} me={me.data} prices={prices} pkrPerUsd={pkrPerUsd} />
              </div>
            )}
            {page === "send" && <SendHub go={go} />}
            {page === "receive" && <ReceiveHub go={go} />}
            {page === "buy" && <div className="mx-auto max-w-xl"><BuyPage token={token} prices={prices} pkrPerUsd={pkrPerUsd} presetToken={preset} /></div>}
            {page === "sell" && <div className="mx-auto max-w-xl"><SellPage token={token} prices={prices} pkrPerUsd={pkrPerUsd} presetToken={preset} /></div>}
            {page === "earn" && <div className="mx-auto max-w-3xl"><EarnPage token={token} prices={prices} wallets={wallets} go={go} /></div>}
            {page === "discover" && <div className="mx-auto max-w-3xl"><DiscoverPage token={token} /></div>}
            {page === "nfts" && <div className="mx-auto max-w-3xl"><NftsPage token={token} wallets={wallets} go={go} /></div>}
            {page === "history" && <div className="rise"><TxList token={token} /></div>}
            {page === "notifications" && <NotificationsPage token={token} />}
            {page === "profile" && (
              <ProfilePage token={token} me={me.data}
                onLogout={(all) => logoutMut.mutate(all)}
                onLockNow={() => setLocked(true)} />
            )}
          </main>
        </div>
      </div>

      {/* The single menu: hamburger slides it in/out on every device,
          closed by default. No sidebar, no bottom bar, no admin entry. */}
      <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu"
        aria-hidden={!menuOpen}
        style={{
          pointerEvents: menuOpen ? "auto" : "none",
          visibility: menuOpen ? "visible" : "hidden",
          transition: menuOpen ? "visibility 0s" : "visibility 0s linear 0.32s",
        }}>
        <button type="button" aria-label="Close menu" tabIndex={menuOpen ? 0 : -1}
          className="menu-overlay absolute inset-0 bg-black/55"
          data-open={menuOpen}
          onClick={() => setMenuOpen(false)} />
        <aside className="menu-drawer absolute inset-y-0 left-0 flex w-[85vw] max-w-xs flex-col overflow-y-auto p-4 pb-safe pt-safe shadow-2xl"
          data-open={menuOpen}
          style={{ background: "var(--surface)" }}>
          <div className="mb-3 mt-4 flex items-center gap-2.5">
            <Logo size={38} />
            <div className="min-w-0 flex-1">
              <p className="font-extrabold leading-tight">SecureWallet</p>
              <p className="num truncate text-xs" style={{ color: "var(--dim)" }}>
                {user.name} · {user.walletId}
              </p>
            </div>
            <button type="button" className="btn-ghost !min-h-9 !px-2.5" aria-label="Close menu"
              tabIndex={menuOpen ? 0 : -1}
              onClick={() => setMenuOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <nav className="flex flex-col gap-1" aria-label="All sections">
            {[
              ...nav,
              { page: "qr-scan" as Page, label: "Scan QR", icon: <ScanLine size={19} /> },
              { page: "deposit" as Page, label: "Add Money", icon: <Plus size={19} /> },
              { page: "withdraw" as Page, label: "Withdraw", icon: <Landmark size={19} /> },
            ].filter((n, i, arr) => arr.findIndex((x) => x.label === n.label) === i)
              .map((n) => (
              <button key={n.label} type="button" className="navitem"
                data-active={page === n.page} onClick={() => go(n.page)}
                tabIndex={menuOpen ? 0 : -1}
                aria-label={n.label}>
                {n.icon} {n.label}
                {n.page === "notifications" && me.data.unread > 0 && (
                  <span className="ml-auto rounded-full px-2 py-0.5 text-xs font-bold text-white"
                    style={{ background: "var(--error)" }}>{me.data.unread}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="mt-auto rounded-2xl p-3 text-sm" style={{ background: "var(--surface2)" }}>
            <p className="font-bold">{user.name}</p>
            <p className="num" style={{ color: "var(--dim)" }}>{user.walletId}</p>
            <button type="button" className="mt-2 font-bold" style={{ color: "var(--error)" }}
              tabIndex={menuOpen ? 0 : -1}
              onClick={() => { setMenuOpen(false); logoutMut.mutate(false); }}>
              Log out
            </button>
          </div>
        </aside>
      </div>
      <PaymentSuccessPopup />
    </div>
  );
}

function BalanceCard({ me, pkrPerUsd, cryptoUsd, go }: {
  me: Me;
  pkrPerUsd: number | null; cryptoUsd: number;
  go: (p: string, preset?: string) => void;
}) {
  const prefs = parsePrefs(me.user.prefs);
  const [hidden, setHidden] = useState(!!prefs.hideBalance);
  const fiatPkr = me.balancePaisa / 100;
  const cryptoPkr = pkrPerUsd ? cryptoUsd * pkrPerUsd : null;
  const totalPkr = cryptoPkr != null ? fiatPkr + cryptoPkr : null;
  const showUsd = prefs.currency === "USD";
  const main = showUsd && pkrPerUsd
    ? fmtUSD(fiatPkr / pkrPerUsd + cryptoUsd)
    : totalPkr != null ? `PKR ${totalPkr.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : fmtPKR(me.balancePaisa);
  return (
    <section className="vault rise rounded-3xl p-4 sm:p-6" aria-label="Wallet balance">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white/75">
            Total balance {cryptoPkr == null && cryptoUsd > 0 ? "(PKR wallet; crypto in USD below)" : ""}
          </p>
          <p className="num mt-1 break-words text-[26px] font-extrabold leading-tight sm:text-4xl">
            {hidden ? "••••••" : main}
          </p>
        </div>
        <button type="button" aria-label={hidden ? "Show balance" : "Hide balance"}
          className="rounded-full bg-white/15 p-2.5" onClick={() => setHidden(!hidden)}>
          {hidden ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:mt-4 sm:gap-3">
        <div className="min-w-0 rounded-2xl bg-white/10 p-2.5 sm:p-3">
          <p className="text-white/70">PKR wallet</p>
          <p className="num font-extrabold">{hidden ? "••••" : fmtPKR(me.balancePaisa)}</p>
        </div>
        <div className="min-w-0 rounded-2xl bg-white/10 p-2.5 sm:p-3">
          <p className="text-white/70">Crypto portfolio</p>
          <p className="num font-extrabold">
            {hidden ? "••••" : cryptoUsd > 0 ? fmtUSD(cryptoUsd) : "$0.00"}
          </p>
        </div>
      </div>
      <p className="num mt-2.5 break-words text-[13px] text-white/75 sm:mt-3 sm:text-sm">
        {me.user.name} · {me.user.walletId}
        {pkrPerUsd ? ` · 1 USD ≈ PKR ${pkrPerUsd.toFixed(2)} (live)` : ""}
      </p>
      <div className="mt-4 grid grid-cols-5 rounded-2xl bg-white/10 p-1.5 sm:mt-5 sm:p-2">
        {([
          ["send", "Send", <ArrowUpRight key="i" size={20} />],
          ["receive", "Receive", <ArrowDownLeft key="i" size={20} />],
          ["buy", "Buy", <ShoppingCart key="i" size={20} />],
          ["sell", "Sell", <Landmark key="i" size={20} />],
          ["exchange", "Swap", <ArrowLeftRight key="i" size={20} />],
        ] as const).map(([p, label, icon]) => (
          <button key={p} type="button" onClick={() => go(p)}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl py-1 text-[11px] font-bold transition active:scale-95 sm:min-h-16 sm:gap-1.5 sm:text-xs"
            aria-label={label}>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur sm:h-12 sm:w-12">
              {icon}
            </span>
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

function Dashboard({ token, me, prices, pkrPerUsd, wallets, walletsLoading, fetchedAt, go }: {
  token: string;
  me: { user: { name: string; walletId: string; prefs: string }; balancePaisa: number;
    totalReceivedPaisa: number; totalSentPaisa: number; favorites: string[] };
  prices: { coinId: string; priceUsd: number; change24h: number | null; marketCap: number | null; volume24h: number | null; rank: number | null; asOf: string }[];
  pkrPerUsd: number | null;
  wallets: { id: number; networkKey: string; address: string; label: string;
    balances: { amount: string; amountNum: number; symbol: string; tokenKey: string }[];
    error: string | null }[];
  walletsLoading: boolean;
  fetchedAt: string | null;
  go: (p: string, preset?: string) => void;
}) {
  const qc = useQueryClient();
  const { total: cryptoUsd, changeUsd } = portfolioUsd(wallets, prices);
  const changePct = cryptoUsd > 0 ? (changeUsd / (cryptoUsd - changeUsd)) * 100 : null;
  const assetCount = useMemo(() => {
    const s = new Set<string>();
    for (const w of wallets) for (const b of w.balances) if (b.amountNum > 0) s.add(b.tokenKey);
    return s.size;
  }, [wallets]);
  const favMut = useMutation({
    mutationFn: (tokenKey: string) => api.toggleFavorite({ token, tokenKey }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
    onError: () => undefined,
  });
  const [detailCoin, setDetailCoin] = useState("bitcoin");
  const chartToken = TOKENS.find((t) => t.coinId === detailCoin);
  const pm = priceMap(prices);
  const quick: { page: string; label: string; icon: React.ReactNode }[] = [
    { page: "p2p-trading", label: "P2P Trade", icon: <Users size={20} /> },
    { page: "earn", label: "Earn", icon: <PiggyBank size={20} /> },
    { page: "discover", label: "Discover", icon: <Compass size={20} /> },
    { page: "nfts", label: "NFTs", icon: <ImageIcon size={20} /> },
    { page: "markets", label: "Markets", icon: <CandlestickChart size={20} /> },
    { page: "deposit", label: "Deposit", icon: <Plus size={20} /> },
    { page: "qr-scan", label: "Scan QR", icon: <QrCode size={20} /> },
    { page: "networks", label: "Networks", icon: <Network size={20} /> },
    { page: "history", label: "History", icon: <History size={20} /> },
  ];
  const [homeTab, setHomeTab] = useState<"crypto" | "nfts">("crypto");
  const homeBalances = useMemo(() => {
    const m = new Map<string, { amount: string; amountNum: number }>();
    for (const w of wallets) for (const b of w.balances) {
      const prev = m.get(b.tokenKey);
      m.set(b.tokenKey, {
        amount: prev ? String(prev.amountNum + b.amountNum) : b.amount,
        amountNum: (prev?.amountNum ?? 0) + b.amountNum,
      });
    }
    return m;
  }, [wallets]);
  const homeTokens = useMemo(() => {
    const held = TOKENS.filter((t) => (homeBalances.get(t.key)?.amountNum ?? 0) > 0);
    const popular = ["bitcoin:BTC", "ethereum:ETH", "ethereum:USDT", "bsc:BNB",
      "solana:SOL", "xrp:XRP", "tron:TRX", "ethereum:USDC"]
      .map((k) => tokenByKey(k)).filter((t) => t && !held.includes(t));
    return [...held, ...popular].slice(0, 10);
  }, [homeBalances]);
  return (
    <div className="space-y-3 sm:space-y-4">
      <BalanceCard me={me as Me} pkrPerUsd={pkrPerUsd} cryptoUsd={cryptoUsd} go={go} />

      <CryptoNewsSlider />

      <SecurityChecklist token={token} me={me as Me} go={go} />

      <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9 sm:gap-2">
        {quick.map((q) => (
          <button key={q.page + q.label} type="button" onClick={() => go(q.page)}
            className="card flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 p-1.5 text-center text-[11px] font-bold leading-tight sm:min-h-16 sm:gap-1.5 sm:p-2 sm:text-xs"
            aria-label={q.label}>
            <span style={{ color: "var(--accent)" }}>{q.icon}</span>
            {q.label}
          </button>
        ))}
      </div>

      <div>
        <div className="mb-3 flex items-center gap-2" role="tablist" aria-label="Wallet contents">
          <button type="button" role="tab" aria-selected={homeTab === "crypto"}
            className="chip !min-h-10 !px-5 text-sm" data-active={homeTab === "crypto"}
            onClick={() => setHomeTab("crypto")}>Crypto</button>
          <button type="button" role="tab" aria-selected={homeTab === "nfts"}
            className="chip !min-h-10 !px-5 text-sm" data-active={homeTab === "nfts"}
            onClick={() => setHomeTab("nfts")}>NFTs</button>
          <button type="button" className="ml-auto text-sm font-bold" style={{ color: "var(--accent)" }}
            onClick={() => go("assets")}>Manage assets</button>
        </div>
        {homeTab === "crypto" ? (
          <div className="space-y-2">
            <button type="button" onClick={() => go("fiat")} aria-label="Open PKR wallet"
              className="card flex w-full items-center gap-3 p-3.5 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white"
                style={{ background: "linear-gradient(135deg,#0a7a42,#10b981)" }}>
                <Wallet size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">Pakistani Rupee</span>
                <span className="block text-sm" style={{ color: "var(--dim)" }}>PKR · SecureWallet P2P</span>
              </span>
              <span className="num text-right font-extrabold">{fmtPKR(me.balancePaisa)}</span>
            </button>
            {homeTokens.map((t) => t && (
              <TokenRow key={t.key} tokenKey={t.key} prices={prices}
                balance={homeBalances.get(t.key) ?? { amount: "0", amountNum: 0 }}
                favorite={me.favorites.includes(t.key)}
                onToggleFav={() => favMut.mutate(t.key)}
                onOpen={() => go("assets")} />
            ))}
            {wallets.length === 0 && (
              <p className="px-1 text-sm" style={{ color: "var(--dim)" }}>
                Balances show 0 until you connect your own address in{" "}
                <button type="button" className="font-bold" style={{ color: "var(--accent)" }}
                  onClick={() => go("wallets")}>Connected Wallets</button>
                {" "}— then real mainnet balances appear here.
              </p>
            )}
          </div>
        ) : (
          <div className="card p-5 text-center">
            <ImageIcon size={30} className="mx-auto" style={{ color: "var(--dim)" }} />
            <p className="mt-2 font-bold">Your NFTs</p>
            <p className="mx-auto mt-1 max-w-sm text-sm" style={{ color: "var(--dim)" }}>
              NFT gallery needs an indexer API key (Alchemy / Moralis / OpenSea).
              View your real NFTs on the explorer from the NFTs section.
            </p>
            <button type="button" className="btn-primary mt-3" onClick={() => go("nfts")}>
              Open NFTs
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {[
          { label: "Fiat balance", value: fmtPKR(me.balancePaisa) },
          { label: "Crypto portfolio", value: fmtUSD(cryptoUsd) },
          { label: "Total assets held", value: String(assetCount) },
          { label: "24h portfolio change", value: changePct == null ? "—" : `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%` },
          { label: "Total received (PKR)", value: fmtPKR(me.totalReceivedPaisa) },
          { label: "Total sent (PKR)", value: fmtPKR(me.totalSentPaisa) },
          { label: "Connected addresses", value: String(wallets.length) },
          { label: "Prices updated", value: fetchedAt ? new Date(fetchedAt).toLocaleTimeString("en-PK") : "—" },
        ].map((c) => (
          <div key={c.label} className="card min-w-0 p-3 sm:p-4">
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--dim)" }}>{c.label}</p>
            <p className="num mt-1 truncate text-base font-extrabold sm:text-lg">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <SectionTitle right={
            <div className="w-36 shrink-0 sm:w-52">
              <IconSelect label="Chart coin" value={detailCoin}
                options={[...new Map(TOKENS.map((t) => [t.coinId, t])).values()].map((t) => ({
                  value: t.coinId, label: `${t.symbol} — ${t.name}`,
                  icon: <TokenIcon tokenKey={t.key} size={26} />,
                }))}
                onChange={setDetailCoin} />
            </div>
          }>
            Portfolio performance
          </SectionTitle>
          {cryptoUsd === 0 && (
            <p className="mb-2 text-sm" style={{ color: "var(--dim)" }}>
              No crypto holdings yet — showing the live market chart. Connect your address
              in Connected Wallets and your real portfolio value will appear above.
            </p>
          )}
          <PriceChart coinId={detailCoin} color={chartToken?.color ?? "#2563eb"} />
        </Card>

        <Card className="xl:col-span-2">
          <SectionTitle right={
            <button type="button" className="text-sm font-bold" style={{ color: "var(--accent)" }}
              onClick={() => go("markets")}>View all markets</button>
          }>
            Live market
          </SectionTitle>
          <div className="space-y-2">
            {["bitcoin:BTC", "ethereum:ETH", "ethereum:USDT", "bsc:BNB", "solana:SOL"].map((key) => {
              const t = tokenByKey(key);
              const p = t ? pm.get(t.coinId) : undefined;
              if (!t) return null;
              return (
                <button key={key} type="button" className="flex w-full items-center gap-3 rounded-xl p-2 text-left"
                  style={{ background: "var(--surface2)" }}
                  onClick={() => setDetailCoin(t.coinId)} aria-label={`Chart ${t.name}`}>
                  <TokenIcon tokenKey={t.key} size={36} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate">{t.name}</b>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--dim)" }}>
                      {t.symbol} · <NetworkIcon networkKey={t.networkKey} size={13} />
                    </span>
                  </span>
                  <span className="text-right">
                    <b className="num block">{p ? `$${p.priceUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—"}</b>
                    <ChangePill value={p?.change24h ?? null} />
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs" style={{ color: "var(--dim)" }}>
            <span className="live-dot" aria-hidden />
            <ShieldCheck size={13} /> Live CoinGecko prices — auto-refresh 30s
            {fetchedAt ? ` · updated ${new Date(fetchedAt).toLocaleTimeString("en-PK")}` : ""}
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:gap-4 xl:grid-cols-2">
        <Card>
          <SectionTitle right={
            <button type="button" className="text-sm font-bold" style={{ color: "var(--accent)" }}
              onClick={() => go("history")}>View all</button>
          }>
            Recent transactions
          </SectionTitle>
          <TxList token={token} compact />
        </Card>
        <div className="space-y-2">
          <SectionTitle>Favorite assets</SectionTitle>
          {me.favorites.length === 0 && (
            <Empty text="No favorites yet. Tap the star on any asset in Crypto Assets." />
          )}
          {me.favorites.map((key) => (
            <TokenRow key={key} tokenKey={key} prices={prices} favorite
              onToggleFav={() => favMut.mutate(key)}
              onOpen={() => go("assets")} />
          ))}
          {walletsLoading && <Empty text="Reading your on-chain balances…" />}
        </div>
      </div>
    </div>
  );
}

function HubCard({ title, sub, icon, onClick, ariaLabel }: {
  title: string; sub: string; icon: React.ReactNode; onClick: () => void; ariaLabel: string;
}) {
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel}
      className="card flex w-full items-center gap-4 p-5 text-left">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white"
        style={{ background: "linear-gradient(135deg,#2563eb,#0ea47a)" }}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-extrabold">{title}</span>
        <span className="block text-sm" style={{ color: "var(--dim)" }}>{sub}</span>
      </span>
      <ArrowUpRight size={20} style={{ color: "var(--dim)" }} />
    </button>
  );
}

function SendHub({ go }: { go: (p: string, preset?: string) => void }) {
  return (
    <div className="rise mx-auto max-w-xl space-y-3">
      <HubCard title="Send Money (PKR)" ariaLabel="Send money in PKR to another SecureWallet user"
        sub="Instant P2P payment to any SecureWallet user by wallet ID, username, email or QR — PIN confirmed."
        icon={<Wallet size={26} />} onClick={() => go("p2p-send")} />
      <HubCard title="Send Crypto" ariaLabel="Send crypto on-chain"
        sub="Send BTC, ETH, USDT and more on their real blockchain networks, signed in your own wallet."
        icon={<Coins size={26} />} onClick={() => go("send-crypto")} />
      <HubCard title="P2P Trading (USDT ⇄ PKR)" ariaLabel="Open P2P trading"
        sub="Buy and sell USDT with real users — pay by bank transfer, JazzCash or Easypaisa, escrow protected."
        icon={<Users size={26} />} onClick={() => go("p2p-trading")} />
      <HubCard title="Scan QR to Pay" ariaLabel="Scan a QR code to pay"
        sub="Scan a SecureWallet payment QR, review the amount, confirm with PIN."
        icon={<ScanLine size={26} />} onClick={() => go("qr-scan")} />
      <div className="card flex items-center gap-3 p-4">
        <span className="flex -space-x-2">
          {["bitcoin:BTC", "ethereum:ETH", "ethereum:USDT", "bsc:BNB", "solana:SOL"].map((k) => (
            <TokenIcon key={k} tokenKey={k} size={30} />
          ))}
        </span>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          Live prices in <button type="button" className="font-bold" style={{ color: "var(--accent)" }}
            onClick={() => go("markets")}>Markets</button> — tap any coin to send, receive, buy or exchange it.
        </p>
      </div>
    </div>
  );
}

function ReceiveHub({ go }: { go: (p: string, preset?: string) => void }) {
  return (
    <div className="rise mx-auto max-w-xl space-y-3">
      <HubCard title="Receive Money (PKR)" ariaLabel="Receive PKR with your wallet QR code"
        sub="Show your personal QR code or wallet ID and get paid instantly."
        icon={<Wallet size={26} />} onClick={() => go("receive-money")} />
      <HubCard title="Receive Crypto" ariaLabel="Receive crypto to your connected address"
        sub="Pick the asset and blockchain network, then share your real address QR."
        icon={<Coins size={26} />} onClick={() => go("receive-crypto")} />
      <HubCard title="Add Money (Deposit)" ariaLabel="Add money to your PKR wallet"
        sub="Request a PKR deposit — credited after operator verification of your real payment."
        icon={<Plus size={26} />} onClick={() => go("deposit")} />
    </div>
  );
}
