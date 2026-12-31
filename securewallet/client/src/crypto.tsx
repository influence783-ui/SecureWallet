import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ExternalLink, Link2, Plus,
  RefreshCw, ScanLine, Search, Star, Trash2, TriangleAlert,
} from "lucide-react";
import { QrScanModal } from "./qr";
import { showPaymentSuccess } from "./payment-success";
import { api, type ApiResponse } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  Card, ChangePill, CopyBtn, Empty, ErrorNote, Field, IconSelect, Modal,
  NetworkIcon, NotConfigured, OkNote, QrView, SectionTitle, TokenIcon, errText,
  fmtCompact, fmtPrice, fmtUSD, shortAddr, type IconOption,
} from "./ui";
import { NETWORKS, TOKENS, networkByKey, tokenByKey } from "../../server/src/catalog";

export type Price = ApiResponse<typeof api, "getBootstrap">["prices"][number];
export type Wallets = ApiResponse<typeof api, "myWallets">["wallets"];

declare global {
  interface Window {
    ethereum?: {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

export function priceMap(prices: Price[]): Map<string, Price> {
  return new Map(prices.map((p) => [p.coinId, p]));
}

export function tokenOptions(prices: Price[]): IconOption[] {
  const pm = priceMap(prices);
  return TOKENS.map((t) => {
    const p = pm.get(t.coinId);
    return {
      value: t.key, label: `${t.name} (${t.symbol})`,
      sub: `${networkByKey(t.networkKey)?.name ?? t.networkKey} network${t.contract ? ` · ${shortAddr(t.contract)}` : " · native"}`,
      right: p ? fmtPrice(p.priceUsd) : undefined,
      icon: <TokenIcon tokenKey={t.key} size={34} />,
      keywords: `${t.symbol} ${t.networkKey}`,
    };
  });
}
export function networkOptions(): IconOption[] {
  return NETWORKS.map((n) => ({
    value: n.key, label: n.name,
    sub: `Native ${n.native}${n.chainId ? ` · chain ID ${n.chainId}` : ""}${n.verified ? " · Live verified" : n.configured ? " · verification pending" : " · Not configured"}`,
    icon: <NetworkIcon networkKey={n.key} size={34} />,
    keywords: n.native,
  }));
}

export function portfolioUsd(wallets: Wallets, prices: Price[]): { total: number; changeUsd: number } {
  const pm = priceMap(prices);
  let total = 0, changeUsd = 0;
  for (const w of wallets) for (const b of w.balances) {
    const t = tokenByKey(b.tokenKey);
    const p = t ? pm.get(t.coinId) : undefined;
    if (!p || b.amountNum <= 0) continue;
    const v = b.amountNum * p.priceUsd;
    total += v;
    if (p.change24h != null) changeUsd += v - v / (1 + p.change24h / 100);
  }
  return { total, changeUsd };
}

export function PriceChart({ coinId, color }: { coinId: string; color: string }) {
  const [days, setDays] = useState<1 | 7 | 30 | 365>(7);
  const q = useQuery({
    queryKey: ["chart", coinId, days],
    queryFn: () => api.getPriceHistory({ coinId, days }),
    // Live chart: auto-refresh while open (24H every minute, 7D every
    // 5 minutes, longer ranges every 15 minutes).
    refetchInterval: days === 1 ? 60_000 : days === 7 ? 5 * 60_000 : 15 * 60_000,
    staleTime: 30_000,
  });
  const data = (q.data?.points ?? []).map((p) => ({
    label: days === 1
      ? new Date(p.t).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" })
      : new Date(p.t).toLocaleDateString("en-PK", { day: "numeric", month: "short" }),
    price: p.price,
  }));
  const first = data[0]?.price, last = data[data.length - 1]?.price;
  const change = first && last ? ((last - first) / first) * 100 : null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
          {days === 1 ? "24 hours" : days === 365 ? "1 year" : `${days} days`}
          {change != null && <> · <ChangePill value={change} /></>}
        </p>
        <div className="flex gap-1.5" role="group" aria-label="Chart range">
          {([1, 7, 30, 365] as const).map((d) => (
            <button key={d} type="button" className="chip !min-h-8" data-active={days === d}
              onClick={() => setDays(d)}>
              {d === 1 ? "24H" : d === 365 ? "1Y" : `${d}D`}
            </button>
          ))}
        </div>
      </div>
      {q.isPending && <Empty text="Loading real price history…" />}
      {q.data?.error && <p className="mb-2 text-sm" style={{ color: "var(--warning)" }}>{q.data.error}</p>}
      {data.length > 1 && (
        <div className="h-52 w-full" aria-label={`Price chart, ${data.length} points`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id={`g-${coinId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.45} />
                  <stop offset="100%" stopColor={color} stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--dim)" }} minTickGap={40} axisLine={false} tickLine={false} />
              <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11, fill: "var(--dim)" }} width={62}
                tickFormatter={(v: number) => fmtPrice(v)} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v) => [fmtPrice(Number(v)), "Price"]}
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)" }} />
              <Area type="monotone" dataKey="price" stroke={color} strokeWidth={2.2} fill={`url(#g-${coinId})`} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      {q.data?.fetchedAt && (
        <p className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: "var(--dim)" }}>
          <span className="live-dot" aria-hidden />
          Live CoinGecko chart · updated {new Date(q.data.fetchedAt).toLocaleTimeString("en-PK")}
          {last != null ? ` · latest ${fmtPrice(last)}` : ""}
          {q.isFetching ? " · refreshing…" : ""}
        </p>
      )}
    </div>
  );
}

export function TokenRow({ tokenKey, prices, balance, favorite, onToggleFav, onOpen }: {
  tokenKey: string; prices: Price[];
  balance?: { amount: string; amountNum: number };
  favorite: boolean; onToggleFav: () => void; onOpen: () => void;
}) {
  const t = tokenByKey(tokenKey);
  if (!t) return null;
  const p = priceMap(prices).get(t.coinId);
  const net = networkByKey(t.networkKey);
  return (
    <div className="card flex items-center gap-2.5 p-3 sm:gap-3 sm:p-3.5">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left"
        onClick={onOpen} aria-label={`Open ${t.name} details`}>
        <TokenIcon tokenKey={t.key} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{t.name}</span>
          <span className="flex items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
            {t.symbol} · <NetworkIcon networkKey={t.networkKey} size={15} /> {net?.name ?? t.networkKey}
          </span>
          {balance && (
            <span className="num block text-sm font-semibold" style={{ color: "var(--accent2)" }}>
              {balance.amount} {t.symbol}
              {p && balance.amountNum > 0 ? ` · ${fmtUSD(balance.amountNum * p.priceUsd)}` : ""}
            </span>
          )}
        </span>
        <span className="text-right">
          <span className="num block font-extrabold">{p ? fmtPrice(p.priceUsd) : "—"}</span>
          <ChangePill value={p?.change24h ?? null} />
        </span>
      </button>
      <button type="button" aria-label={favorite ? `Remove ${t.symbol} from favorites` : `Add ${t.symbol} to favorites`}
        className="btn-ghost !min-h-10 !px-2.5" onClick={onToggleFav}>
        <Star size={17} fill={favorite ? "#f59e0b" : "none"} color={favorite ? "#f59e0b" : "currentColor"} />
      </button>
    </div>
  );
}

export function TokenDetail({ tokenKey, prices, pkrPerUsd, onClose, go }: {
  tokenKey: string; prices: Price[]; pkrPerUsd: number | null;
  onClose: () => void; go: (page: string, preset?: string) => void;
}) {
  const t = tokenByKey(tokenKey);
  if (!t) return null;
  const p = priceMap(prices).get(t.coinId);
  const net = networkByKey(t.networkKey);
  return (
    <Modal title={`${t.name} (${t.symbol})`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <TokenIcon tokenKey={t.key} size={54} />
          <div>
            <p className="num text-2xl font-extrabold">{p ? fmtPrice(p.priceUsd) : "Price unavailable"}</p>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              {net?.name} network · 24h <ChangePill value={p?.change24h ?? null} />
              {p && pkrPerUsd ? ` · PKR ${(p.priceUsd * pkrPerUsd).toLocaleString("en-PK", { maximumFractionDigits: 0 })}` : ""}
            </p>
          </div>
        </div>
        <PriceChart coinId={t.coinId} color={t.color} />
        <div className="space-y-1.5 text-sm">
          <p className="flex items-center gap-2"><span style={{ color: "var(--dim)" }}>Network:</span>
            <NetworkIcon networkKey={t.networkKey} size={20} /> <b>{net?.name}</b>
            {net?.chainId ? ` (chain ID ${net.chainId})` : ""}</p>
          <p className="break-all"><span style={{ color: "var(--dim)" }}>Contract:</span>{" "}
            <b>{t.contract ?? "Native asset (no contract)"}</b></p>
          {p?.marketCap != null && (
            <p><span style={{ color: "var(--dim)" }}>Market cap:</span>{" "}
              <b className="num">{fmtCompact(p.marketCap)}</b>
              {p.rank != null && <span style={{ color: "var(--dim)" }}> · rank #{p.rank}</span>}</p>
          )}
          {p?.volume24h != null && (
            <p><span style={{ color: "var(--dim)" }}>24h volume:</span>{" "}
              <b className="num">{fmtCompact(p.volume24h)}</b></p>
          )}
          {net && (
            <a className="inline-flex items-center gap-1 font-semibold" style={{ color: "var(--accent)" }}
              href={t.contract ? `${net.explorer}/token/${t.contract}` : net.explorer}
              target="_blank" rel="noreferrer">
              View on explorer <ExternalLink size={14} />
            </a>
          )}
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          <button type="button" className="btn-primary !px-1 text-sm" onClick={() => go("send-crypto", tokenKey)}>Send</button>
          <button type="button" className="btn-ghost !px-1 text-sm" onClick={() => go("receive-crypto", tokenKey)}>Receive</button>
          <button type="button" className="btn-ghost !px-1 text-sm" onClick={() => go("buy", tokenKey)}>Buy</button>
          <button type="button" className="btn-ghost !px-1 text-sm" onClick={() => go("sell", tokenKey)}>Sell</button>
          <button type="button" className="btn-ghost !px-1 text-sm" onClick={() => go("exchange", tokenKey)}>Swap</button>
        </div>
      </div>
    </Modal>
  );
}

export function AssetsPage({ token, prices, pkrPerUsd, wallets, favorites, disabledTokens, disabledNetworks, go }: {
  token: string; prices: Price[]; pkrPerUsd: number | null; wallets: Wallets;
  favorites: string[]; disabledTokens: string[]; disabledNetworks: string[];
  go: (page: string, preset?: string) => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [networkFilter, setNetworkFilter] = useState("all");
  const [hideZero, setHideZero] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const favMut = useMutation({
    mutationFn: (tokenKey: string) => api.toggleFavorite({ token, tokenKey }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
    onError: () => undefined,
  });
  const balances = useMemo(() => {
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
  const list = TOKENS.filter((t) =>
    !disabledTokens.includes(t.key) && !disabledNetworks.includes(t.networkKey) &&
    (networkFilter === "all" || t.networkKey === networkFilter) &&
    (!favOnly || favorites.includes(t.key)) &&
    (!hideZero || (balances.get(t.key)?.amountNum ?? 0) > 0) &&
    (`${t.name} ${t.symbol}`.toLowerCase().includes(search.toLowerCase())));
  const alloc = [...balances.entries()]
    .map(([key, b]) => {
      const t = tokenByKey(key);
      const p = t ? priceMap(prices).get(t.coinId) : undefined;
      return { key, name: t?.symbol ?? key, color: t?.color ?? "#888", value: p ? b.amountNum * p.priceUsd : 0 };
    })
    .filter((a) => a.value > 0)
    .sort((a, b) => b.value - a.value);
  const allocTotal = alloc.reduce((s, a) => s + a.value, 0);
  return (
    <div className="rise space-y-4">
      <div className="relative">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
        <input className="input pl-10" aria-label="Search assets" placeholder="Search assets…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-1.5 pb-1">
        <button type="button" className="chip" data-active={networkFilter === "all"}
          onClick={() => setNetworkFilter("all")}>All networks</button>
        {NETWORKS.filter((n) => TOKENS.some((t) => t.networkKey === n.key)).map((n) => (
          <button key={n.key} type="button" className="chip inline-flex items-center gap-1.5" data-active={networkFilter === n.key}
            onClick={() => setNetworkFilter(n.key)}>
            <NetworkIcon networkKey={n.key} size={18} /> {n.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-sm font-semibold">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={hideZero}
            onChange={(e) => setHideZero(e.target.checked)} /> Hide zero balances
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={favOnly}
            onChange={(e) => setFavOnly(e.target.checked)} /> Favorites only
        </label>
      </div>
      {alloc.length > 0 && (
        <Card>
          <SectionTitle>Asset allocation</SectionTitle>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="h-44 w-44" aria-label="Allocation chart">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={alloc} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}>
                    {alloc.map((a) => <Cell key={a.key} fill={a.color} />)}
                  </Pie>
                  <Tooltip formatter={(v) => [fmtUSD(Number(v)), "Value"]}
                    contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--text)" }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="w-full space-y-1.5 text-sm">
              {alloc.map((a) => (
                <li key={a.key} className="flex items-center gap-2">
                  <TokenIcon tokenKey={a.key} size={22} />
                  <b>{a.name}</b>
                  <span className="num ml-auto">{fmtUSD(a.value)} · {((a.value / allocTotal) * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
      {list.length === 0 && <Empty text="No assets match. Connect a wallet address to see your real balances here." />}
      <div className="space-y-2">
        {list.map((t) => (
          <TokenRow key={t.key} tokenKey={t.key} prices={prices} balance={balances.get(t.key)}
            favorite={favorites.includes(t.key)}
            onToggleFav={() => favMut.mutate(t.key)} onOpen={() => setDetail(t.key)} />
        ))}
      </div>
      {detail && (
        <TokenDetail tokenKey={detail} prices={prices} pkrPerUsd={pkrPerUsd}
          onClose={() => setDetail(null)} go={(p, preset) => { setDetail(null); go(p, preset); }} />
      )}
    </div>
  );
}

export function NetworksPage({ wallets, disabledNetworks, go }: {
  wallets: Wallets; disabledNetworks: string[]; go: (page: string, preset?: string) => void;
}) {
  const [search, setSearch] = useState("");
  const connected = new Set(wallets.map((w) => w.networkKey));
  const list = NETWORKS.filter((n) =>
    !disabledNetworks.includes(n.key) &&
    `${n.name} ${n.native}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <div className="rise space-y-4">
      <div className="relative">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
        <input className="input pl-10" aria-label="Search networks" placeholder="Search networks…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="text-sm" style={{ color: "var(--dim)" }}>
        {NETWORKS.filter((n) => n.verified).length} of {NETWORKS.length} networks passed a real
        mainnet read test and are marked Live verified. Others with a public RPC are marked
        verification pending, and the rest Not configured — nothing is shown as live without a test.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {list.map((n) => (
          <Card key={n.key} className="!p-4">
            <div className="flex items-start gap-3">
              <NetworkIcon networkKey={n.key} size={46} />
              <div className="min-w-0 flex-1">
                <p className="font-bold">{n.name}</p>
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  Native {n.native}{n.chainId ? ` · chain ID ${n.chainId}` : ""}
                </p>
                <p className="mt-0.5 text-xs" style={{ color: "var(--dim)" }}>{n.features}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded-full px-2.5 py-1 text-xs font-bold"
                    style={{
                      color: n.verified ? "var(--success)" : "var(--warning)",
                      background: `color-mix(in srgb, ${n.verified ? "var(--success)" : "var(--warning)"} 14%, transparent)`,
                    }}>
                    {n.verified ? "Live verified" : n.configured ? "RPC set — verification pending" : "Not configured"}
                  </span>
                  {connected.has(n.key) && (
                    <span className="rounded-full px-2.5 py-1 text-xs font-bold text-white"
                      style={{ background: "var(--accent)" }}>Address connected</span>
                  )}
                  <a href={n.explorer} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-semibold" style={{ color: "var(--accent)" }}>
                    Explorer <ExternalLink size={13} />
                  </a>
                  <button type="button" className="text-sm font-bold" style={{ color: "var(--accent2)" }}
                    onClick={() => go("wallets", n.key)}>
                    {connected.has(n.key) ? "Manage" : "Connect address"}
                  </button>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>
      {list.length === 0 && <Empty text="No networks match your search." />}
    </div>
  );
}

export function WalletsPage({ token, wallets, presetNetwork }: {
  token: string; wallets: Wallets; presetNetwork?: string;
}) {
  const qc = useQueryClient();
  const [networkKey, setNetworkKey] = useState(presetNetwork ?? "ethereum");
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["wallets"] });
    qc.invalidateQueries({ queryKey: ["me"] });
  };
  const connect = useMutation({
    mutationFn: () => api.connectWallet({ token, networkKey, address: address.trim(), label }),
    onSuccess: () => { setMsg("Address connected. Balances are read live from the mainnet."); setAddress(""); setLabel(""); invalidate(); },
    onError: (e) => setErr(errText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removeWallet({ token, id }),
    onSuccess: invalidate, onError: (e) => setErr(errText(e)),
  });
  const browserConnect = async () => {
    setErr("");
    if (!window.ethereum) {
      setErr("No browser wallet provider detected in this browser. Paste your public address instead — never enter a seed phrase or private key.");
      return;
    }
    try {
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const chainHex = (await window.ethereum.request({ method: "eth_chainId" })) as string;
      const chainId = parseInt(chainHex, 16);
      const net = NETWORKS.find((n) => n.chainId === chainId);
      if (accounts[0]) {
        setAddress(accounts[0]);
        if (net) setNetworkKey(net.key);
        setMsg(`Wallet provider connected (${net?.name ?? `chain ${chainId}`}). Review and save the address.`);
      }
    } catch (e) { setErr(errText(e)); }
  };
  const net = networkByKey(networkKey);
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle>Connect your wallet address</SectionTitle>
        <p className="mb-3 flex items-start gap-2 text-sm" style={{ color: "var(--dim)" }}>
          <TriangleAlert size={16} className="mt-0.5 shrink-0" style={{ color: "var(--warning)" }} />
          Non-custodial: SecureWallet only stores your <b>public address</b> to read balances and
          receive funds. Never enter a seed phrase or private key anywhere — we will never ask.
        </p>
        <div className="space-y-3">
          <ErrorNote text={err} /><OkNote text={msg} />
          <Field label="Blockchain network">
            <IconSelect label="Blockchain network" value={networkKey} options={networkOptions()}
              onChange={setNetworkKey} />
          </Field>
          <Field label={`Your ${net?.name ?? ""} public address`}>
            <input {...FIELDS.connectWallet.address} className="input num" aria-label="Wallet address" value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={net?.family === "evm" ? "0x…" : "Paste address"} />
          </Field>
          <Field label="Label (optional)">
            <input {...FIELDS.connectWallet.label} className="input" aria-label="Label" value={label}
              onChange={(e) => setLabel(e.target.value)} placeholder="e.g. My main wallet" />
          </Field>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className="btn-primary flex-1" disabled={!address.trim() || connect.isPending}
              onClick={() => connect.mutate()}>
              <span className="inline-flex items-center gap-2"><Plus size={16} /> Connect address</span>
            </button>
            <button type="button" className="btn-ghost flex-1" onClick={browserConnect}>
              <span className="inline-flex items-center gap-2"><Link2 size={16} /> Use browser wallet (MetaMask etc.)</span>
            </button>
          </div>
        </div>
      </Card>
      <SectionTitle right={
        <button type="button" className="btn-ghost !min-h-9 inline-flex items-center gap-1.5 !px-3 text-sm"
          onClick={invalidate}><RefreshCw size={14} /> Refresh balances</button>
      }>Connected addresses</SectionTitle>
      {wallets.length === 0 && (
        <Empty text="No addresses connected yet. Connect your own address above to see real mainnet balances and receive crypto." />
      )}
      <div className="space-y-2">
        {wallets.map((w) => {
          const n = networkByKey(w.networkKey);
          return (
            <Card key={w.id} className="!p-4">
              <div className="flex items-start gap-3">
                <NetworkIcon networkKey={w.networkKey} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{n?.name ?? w.networkKey}{w.label ? ` · ${w.label}` : ""}</p>
                  <p className="num break-all text-sm" style={{ color: "var(--dim)" }}>{w.address}</p>
                  {w.error && <p className="mt-1 text-sm" style={{ color: "var(--warning)" }}>{w.error}</p>}
                  <div className="mt-2 space-y-0.5">
                    {w.balances.map((b) => (
                      <p key={b.tokenKey} className="num flex items-center gap-2 text-sm font-bold">
                        <TokenIcon tokenKey={b.tokenKey} size={20} /> {b.amount} {b.symbol}
                      </p>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <CopyBtn value={w.address} label="Copy address" />
                    {n && (
                      <a className="btn-ghost inline-flex items-center gap-1.5" target="_blank" rel="noreferrer"
                        href={`${n.explorer}${n.explorerAddr}${w.address}`}>
                        Explorer <ExternalLink size={14} />
                      </a>
                    )}
                    <button type="button" className="btn-ghost inline-flex items-center gap-1.5"
                      aria-label={`Remove ${n?.name ?? w.networkKey} address`}
                      onClick={() => remove.mutate(w.id)}>
                      <Trash2 size={15} /> Remove
                    </button>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function ReceiveCrypto({ wallets, presetToken, go }: {
  wallets: Wallets; presetToken?: string; go: (page: string, preset?: string) => void;
}) {
  const preset = presetToken ? tokenByKey(presetToken) : undefined;
  const [tokenKey, setTokenKey] = useState(preset?.key ?? "ethereum:ETH");
  const [networkKey, setNetworkKey] = useState(preset?.networkKey ?? "ethereum");
  const mine = wallets.filter((w) => w.networkKey === networkKey);
  const [address, setAddress] = useState("");
  const chosen = address || mine[0]?.address || "";
  const net = networkByKey(networkKey);
  const tokensHere = TOKENS.filter((t) => t.networkKey === networkKey);
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle>Receive crypto</SectionTitle>
        <div className="space-y-4">
          <Field label="Asset to receive">
            <IconSelect label="Asset to receive" value={tokenKey}
              options={tokenOptions([])}
              onChange={(v) => {
                setTokenKey(v);
                const t = tokenByKey(v);
                if (t) { setNetworkKey(t.networkKey); setAddress(""); }
              }} />
          </Field>
          <Field label="Blockchain network" hint="Only send assets that live on this exact network. Sending on the wrong network can lose funds permanently.">
            <IconSelect label="Blockchain network" value={networkKey} options={networkOptions()}
              onChange={(v) => {
                setNetworkKey(v); setAddress("");
                const first = TOKENS.find((t) => t.networkKey === v);
                if (first) setTokenKey(first.key);
              }} />
          </Field>
          {tokensHere.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              <span>Supported here:</span>
              {tokensHere.map((t) => (
                <span key={t.key} className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-semibold"
                  style={{ background: "var(--surface2)" }}>
                  <TokenIcon tokenKey={t.key} size={18} /> {t.symbol}
                  {t.contract ? ` (${shortAddr(t.contract)})` : " (native)"}
                </span>
              ))}
            </div>
          )}
          {mine.length > 1 && (
            <Field label="Receiving address">
              <IconSelect label="Receiving address" value={chosen} searchable={false}
                options={mine.map((w) => ({
                  value: w.address, label: shortAddr(w.address),
                  sub: w.label || net?.name, icon: <NetworkIcon networkKey={networkKey} size={30} />,
                }))}
                onChange={setAddress} />
            </Field>
          )}
          {chosen ? (
            <div className="text-center">
              <QrView value={chosen} />
              <p className="num mx-auto mt-3 max-w-md break-all rounded-xl p-3 text-sm font-bold"
                style={{ background: "var(--surface2)" }}>{chosen}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <CopyBtn value={chosen} label="Copy address" />
                {typeof navigator !== "undefined" && "share" in navigator && (
                  <button type="button" className="btn-ghost"
                    onClick={() => navigator.share({ title: `My ${net?.name} address`, text: chosen }).catch(() => undefined)}>
                    Share address
                  </button>
                )}
              </div>
              <p className="mx-auto mt-3 flex max-w-md items-start gap-2 text-left text-sm font-semibold"
                style={{ color: "var(--warning)" }}>
                <TriangleAlert size={16} className="mt-0.5 shrink-0" />
                Send only {net?.native} and tokens on the {net?.name} network to this address.
                Addresses on different networks are not interchangeable.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <Empty text={`No ${net?.name ?? ""} address connected yet. Connect your own address first — SecureWallet never invents a deposit address for you.`} />
              <button type="button" className="btn-primary w-full" onClick={() => go("wallets", networkKey)}>
                Connect {net?.name} address
              </button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

export function SendCrypto({ token, wallets, prices, presetToken, go }: {
  token: string; wallets: Wallets; prices: Price[]; presetToken?: string;
  go: (page: string, preset?: string) => void;
}) {
  const qc = useQueryClient();
  const preset = presetToken ? tokenByKey(presetToken) : undefined;
  const [tokenKey, setTokenKey] = useState(preset?.key ?? "ethereum:ETH");
  const t = tokenByKey(tokenKey) ?? TOKENS[1]!;
  const net = networkByKey(t.networkKey)!;
  const mine = wallets.filter((w) => w.networkKey === t.networkKey);
  const myBalance = mine.flatMap((w) => w.balances).find((b) => b.tokenKey === tokenKey);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [review, setReview] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [manualHash, setManualHash] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const feeQ = useQuery({
    queryKey: ["fee", t.networkKey],
    queryFn: async () => {
      const server = await api.estimateFee({ networkKey: t.networkKey });
      if (server.feeNative) return server;
      const browser = await browserGasFee(t.networkKey);
      if (browser) return { ...server, feeNative: browser.feeNative, symbol: browser.symbol, error: null };
      return server;
    },
  });
  const record = useMutation({
    mutationFn: (hash: string) => api.recordCryptoTx({
      token, networkKey: t.networkKey, hash, direction: "sent",
      asset: t.symbol, amountText: `${amount} ${t.symbol}`, counterpartyLabel: to,
    }),
    onSuccess: (r) => {
      if (r.tx.status === "confirmed") {
        showPaymentSuccess({
          amount: `${amount} ${t.symbol}`,
          detail: `Sent on the ${net.name} network — confirmed on-chain`,
          reference: r.tx.ref,
        });
      }
      setMsg(`Transaction recorded and checked on-chain: ${r.detail} Status: ${r.tx.status.replace(/_/g, " ")}.`);
      setReview(false); qc.invalidateQueries({ queryKey: ["wallets"] });
      qc.invalidateQueries({ queryKey: ["txs"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  const price = priceMap(prices).get(t.coinId);
  const amountNum = Number(amount);
  const validTo = net.family === "evm" ? /^0x[0-9a-fA-F]{40}$/.test(to.trim()) : to.trim().length >= 8;
  // Address-poisoning / network-mismatch guards.
  const trimmedTo = to.trim();
  const ownAddresses = wallets.map((w) => w.address);
  const isOwnAddress = ownAddresses.some((a) => a.toLowerCase() === trimmedTo.toLowerCase());
  const lookalike = trimmedTo.length >= 12 && !isOwnAddress && ownAddresses.some((a) =>
    a.length === trimmedTo.length &&
    a.slice(0, 6).toLowerCase() === trimmedTo.slice(0, 6).toLowerCase() &&
    a.slice(-4).toLowerCase() === trimmedTo.slice(-4).toLowerCase());
  const wrongNetworkFormat =
    (net.family === "evm" && /^(bc1|[13][a-km-zA-HJ-NP-Z1-9]{25,34}$|T[1-9A-HJ-NP-Za-km-z]{33}$|r[1-9A-HJ-NP-Za-km-z]{24,34}$)/.test(trimmedTo))
    || (net.family !== "evm" && /^0x[0-9a-fA-F]{40}$/.test(trimmedTo));
  const applyScanned = (text: string) => {
    // Accept plain addresses and payment URIs (ethereum:0x…, bitcoin:bc1…?amount=…)
    const uri = text.match(/^[a-z]+:([^?]+)/i);
    const addr = (uri?.[1] ?? text).trim();
    setTo(addr);
    const amtMatch = text.match(/[?&]amount=([0-9.]+)/i);
    if (amtMatch?.[1] && Number(amtMatch[1]) > 0) setAmount(amtMatch[1]);
    setMsg("Address scanned into the form. Review every character before sending — scanning never sends by itself.");
  };

  const signAndSend = async () => {
    setErr("");
    if (!window.ethereum) {
      setErr("No browser wallet provider detected. Signing must happen in your own wallet (MetaMask, Trust Wallet browser, etc.) — SecureWallet never holds your keys. Send from your wallet, then paste the transaction hash below to record and verify it.");
      return;
    }
    if (net.family !== "evm") {
      setErr(`Browser-wallet signing here supports EVM networks. For ${net.name}, send from your ${net.name} wallet and paste the hash below.`);
      return;
    }
    try {
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const from = accounts[0];
      if (!from) throw new Error("No account returned by wallet.");
      if (net.chainId) {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: `0x${net.chainId.toString(16)}` }],
        });
      }
      const units = BigInt(Math.round(amountNum * 10 ** Math.min(t.decimals, 9))) *
        10n ** BigInt(Math.max(0, t.decimals - 9));
      const txParams: Record<string, string> = t.contract
        ? {
            from, to: t.contract, value: "0x0",
            data: `0xa9059cbb${to.trim().slice(2).toLowerCase().padStart(64, "0")}${units.toString(16).padStart(64, "0")}`,
          }
        : { from, to: to.trim(), value: `0x${units.toString(16)}` };
      const hash = (await window.ethereum.request({
        method: "eth_sendTransaction", params: [txParams],
      })) as string;
      record.mutate(hash);
    } catch (e) { setErr(errText(e)); }
  };

  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle>Send crypto</SectionTitle>
        <div className="space-y-4">
          <ErrorNote text={err} /><OkNote text={msg} />
          <Field label="Asset (identified by network + contract)">
            <IconSelect label="Asset to send" value={tokenKey} options={tokenOptions(prices)}
              onChange={setTokenKey} />
          </Field>
          <p className="flex flex-wrap items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
            Network: <NetworkIcon networkKey={net.key} size={18} /> <b style={{ color: "var(--text)" }}>{net.name}</b>
            {net.chainId ? ` · chain ID ${net.chainId}` : ""}
            {t.contract ? ` · contract ${shortAddr(t.contract)}` : " · native asset"}
            {myBalance ? <> · your balance <b className="num" style={{ color: "var(--text)" }}>{myBalance.amount} {t.symbol}</b></> : " · no connected address on this network"}
          </p>
          <Field label="Recipient address">
            <div className="flex gap-2">
              <input {...FIELDS.recordCryptoTx.counterpartyLabel} className="input num flex-1" aria-label="Recipient address" value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder={net.family === "evm" ? "0x…" : `${net.name} address`} />
              <button type="button" className="btn-ghost inline-flex items-center gap-1.5"
                aria-label="Scan recipient address QR code" onClick={() => setScanOpen(true)}>
                <ScanLine size={16} /> Scan
              </button>
            </div>
          </Field>
          {scanOpen && (
            <QrScanModal title={`Scan ${net.name} address`} onClose={() => setScanOpen(false)}
              onResult={applyScanned} />
          )}
          {to && wrongNetworkFormat && (
            <ErrorNote text={`Network mismatch: that address format belongs to a different blockchain, not ${net.name}. Sending ${t.symbol} there would lose the funds. Switch the asset/network above or paste a ${net.name} address.`} />
          )}
          {to && !validTo && !wrongNetworkFormat && <ErrorNote text={`That does not look like a valid ${net.name} address.`} />}
          {lookalike && (
            <p role="alert" className="flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-semibold"
              style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
              <TriangleAlert size={16} className="mt-0.5 shrink-0" />
              Address-poisoning warning: this address starts and ends like one of your
              own connected addresses but is NOT the same address. Scammers plant
              lookalike addresses in transaction history. Compare every character
              with the address from the real recipient before sending.
            </p>
          )}
          {isOwnAddress && (
            <p className="rounded-xl px-3 py-2 text-sm font-semibold"
              style={{ color: "var(--dim)", background: "var(--surface2)" }}>
              This is one of your own connected addresses.
            </p>
          )}
          <Field label={`Amount (${t.symbol})`}
            hint={price && amountNum > 0 ? `≈ ${fmtUSD(amountNum * price.priceUsd)} at live price ${fmtPrice(price.priceUsd)}` : undefined}>
            <input className="input num" aria-label="Amount" inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
          {myBalance && amountNum > myBalance.amountNum && (
            <ErrorNote text={`Amount exceeds your connected balance (${myBalance.amount} ${t.symbol}).`} />
          )}
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Network fee estimate:{" "}
            {feeQ.data?.feeNative
              ? <b className="num" style={{ color: "var(--text)" }}>{feeQ.data.feeNative} {feeQ.data.symbol} (gas {feeQ.data.gasPriceGwei?.toFixed(2)} gwei, live)</b>
              : feeQ.data?.error ?? "loading…"}
          </p>
          <button type="button" className="btn-primary w-full"
            disabled={!validTo || !(amountNum > 0)}
            onClick={() => { setErr(""); setReview(true); }}>
            Review transaction
          </button>
          {mine.length === 0 && (
            <button type="button" className="btn-ghost w-full" onClick={() => go("wallets", t.networkKey)}>
              Connect my {net.name} address first
            </button>
          )}
        </div>
      </Card>

      <Card>
        <SectionTitle>Already sent it? Record & verify</SectionTitle>
        <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
          Paste a transaction hash from your wallet. SecureWallet checks it directly on the
          {` ${net.name} `}mainnet — status is never assumed.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input {...FIELDS.recordCryptoTx.hash} className="input num flex-1" aria-label="Transaction hash" value={manualHash}
            onChange={(e) => setManualHash(e.target.value)}
            placeholder={net.family === "evm" ? "0x…" : "Transaction hash / signature"} />
          <button type="button" className="btn-primary" disabled={manualHash.trim().length < 20 || record.isPending}
            onClick={() => record.mutate(manualHash.trim())}>
            Verify on-chain
          </button>
        </div>
      </Card>

      {review && (
        <Modal title="Review & sign" onClose={() => setReview(false)}>
          <div className="space-y-3 text-sm">
            <ErrorNote text={err} />
            {[
              ["Asset", `${t.name} (${t.symbol})`],
              ["Network", `${net.name}${net.chainId ? ` · chain ${net.chainId}` : ""}`],
              ["Recipient", to],
              ["Amount", `${amount} ${t.symbol}${price ? ` (≈ ${fmtUSD(amountNum * price.priceUsd)})` : ""}`],
              ["Estimated network fee", feeQ.data?.feeNative ? `${feeQ.data.feeNative} ${feeQ.data.symbol}` : "Shown by your wallet"],
              ["Total (amount + est. fee)", t.contract || !feeQ.data?.feeNative
                ? `${amount} ${t.symbol} + network fee`
                : `${(amountNum + Number(feeQ.data.feeNative)).toFixed(8)} ${t.symbol}`],
            ].map(([k, v]) => (
              <p key={k} className="flex justify-between gap-4">
                <span style={{ color: "var(--dim)" }}>{k}</span>
                <b className="num break-all text-right">{v}</b>
              </p>
            ))}
            <p className="flex items-start gap-2 font-semibold" style={{ color: "var(--warning)" }}>
              <TriangleAlert size={16} className="mt-0.5 shrink-0" />
              Blockchain transfers cannot be reversed. Confirm the network and address carefully.
              Signing happens in your own wallet — SecureWallet never sees your keys.
            </p>
            <button type="button" className="btn-primary w-full" disabled={record.isPending} onClick={signAndSend}>
              <span className="inline-flex items-center gap-2"><ArrowUpRight size={16} /> Sign in my wallet & send</span>
            </button>
            <button type="button" className="btn-ghost w-full" onClick={() => setReview(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function ExchangePage({ token, prices, presetToken }: { token: string; prices: Price[]; presetToken?: string }) {
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const [quoteMsg, setQuoteMsg] = useState("");
  const [quoteErr, setQuoteErr] = useState("");
  const [quoteTx, setQuoteTx] = useState<{ to: string; data: string; value: string; gas: string | null } | null>(null);
  const quote = useMutation({
    mutationFn: async () => {
      let fromAddress = "";
      if (window.ethereum) {
        const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
        fromAddress = accounts[0] ?? "";
      }
      return api.swapQuote({
        token, fromKey, toKey, amount, slippage: Number(slippage || 0.5), fromAddress,
      });
    },
    onSuccess: (r) => {
      setQuoteMsg(`${r.provider} quote: receive ${r.toAmountText}. ${r.message}`);
      setQuoteTx(r.tx); setQuoteErr("");
    },
    onError: (e) => { setQuoteErr(errText(e)); setQuoteMsg(""); },
  });
  const signSwap = useMutation({
    mutationFn: async () => {
      if (!quoteTx || !window.ethereum) throw new Error("No swap transaction to sign. Get a live quote first with your wallet connected.");
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const hash = (await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [{
          from: accounts[0], to: quoteTx.to, data: quoteTx.data,
          value: `0x${BigInt(quoteTx.value || "0").toString(16)}`,
          ...(quoteTx.gas ? { gas: `0x${BigInt(quoteTx.gas).toString(16)}` } : {}),
        }],
      })) as string;
      return api.recordCryptoTx({
        token, networkKey: from?.networkKey ?? "ethereum", hash,
        direction: "sent", asset: from?.symbol ?? "",
        amountText: `${amount} ${from?.symbol} → ${to?.symbol} (swap)`,
        counterpartyLabel: "DEX aggregator swap",
      });
    },
    onSuccess: (r) => {
      if (r.tx.status === "confirmed") {
        showPaymentSuccess({
          amount: `${amount} ${from?.symbol ?? ""} → ${to?.symbol ?? ""}`,
          detail: "Swap confirmed on-chain",
          reference: r.tx.ref,
        });
      }
      setQuoteMsg(`Swap broadcast and recorded (${r.tx.ref}). ${r.detail}`);
    },
    onError: (e) => setQuoteErr(errText(e)),
  });
  const [fromKey, setFromKey] = useState(presetToken ?? "ethereum:ETH");
  const [toKey, setToKey] = useState("ethereum:USDT");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState("0.5");
  const [review, setReview] = useState(false);
  const from = tokenByKey(fromKey), to = tokenByKey(toKey);
  const pm = priceMap(prices);
  const fp = from ? pm.get(from.coinId) : undefined;
  const tp = to ? pm.get(to.coinId) : undefined;
  const amt = Number(amount);
  const rate = fp && tp ? fp.priceUsd / tp.priceUsd : null;
  const out = rate && amt > 0 ? amt * rate : null;
  const minOut = out ? out * (1 - Number(slippage || 0) / 100) : null;
  const selector = (label: string, value: string, set: (v: string) => void) => (
    <Field label={label}>
      <IconSelect label={label} value={value} options={tokenOptions(prices)} onChange={set} />
    </Field>
  );
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle>Swap — exchange crypto at live rates</SectionTitle>
        <div className="space-y-4">
          {selector("From asset", fromKey, setFromKey)}
          <Field label={`Amount (${from?.symbol ?? ""})`}>
            <input {...FIELDS.swapQuote.amount} className="input num" aria-label="Swap amount" inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
          <div className="flex justify-center">
            <button type="button" className="btn-ghost !px-3" aria-label="Flip swap direction"
              onClick={() => { setFromKey(toKey); setToKey(fromKey); }}>
              <ArrowLeftRight size={17} />
            </button>
          </div>
          {selector("To asset", toKey, setToKey)}
          <Field label="Slippage tolerance">
            <div className="flex gap-2">
              {["0.1", "0.5", "1", "2"].map((v) => (
                <button key={v} type="button" className="chip flex-1" data-active={slippage === v}
                  aria-label={`Slippage ${v} percent`} onClick={() => setSlippage(v)}>{v}%</button>
              ))}
              <input {...FIELDS.swapQuote.slippage} className="input num !w-24" aria-label="Custom slippage percent" inputMode="decimal"
                value={slippage} onChange={(e) => setSlippage(e.target.value)} />
            </div>
          </Field>
          {from && to && (
            <p className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              <TokenIcon tokenKey={from.key} size={22} /> {from.symbol} on
              <NetworkIcon networkKey={from.networkKey} size={18} /> {networkByKey(from.networkKey)?.name}
              <ArrowLeftRight size={15} />
              <TokenIcon tokenKey={to.key} size={22} /> {to.symbol} on
              <NetworkIcon networkKey={to.networkKey} size={18} /> {networkByKey(to.networkKey)?.name}
            </p>
          )}
          <div className="space-y-1.5 rounded-2xl p-4 text-sm" style={{ background: "var(--surface2)" }}>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Live rate</span>
              <b className="num">{rate ? `1 ${from?.symbol} ≈ ${rate.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to?.symbol}` : "—"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Estimated receive</span>
              <b className="num">{out ? `${out.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to?.symbol}` : "Enter an amount"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Minimum received (after slippage)</span>
              <b className="num">{minOut ? `${minOut.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to?.symbol}` : "—"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Price impact / route / network fee</span>
              <b>Quoted by DEX at execution</b></p>
          </div>
          <NotConfigured title="Exchange execution" missing={[
            "Swap aggregator API key — arrange from the 1inch Developer Portal (1inch.dev), 0x Dashboard (0x.org), or Jupiter (station.jup.ag for Solana)",
            "The key must be added to the server configuration (never in frontend code); quotes above already use live CoinGecko rates",
          ]} />
          <button type="button" className="btn-primary w-full" disabled={!out}
            aria-label="Review swap" onClick={() => setReview(true)}>
            {out ? `Review swap · ≈ ${out.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to?.symbol}` : "Enter an amount to swap"}
          </button>
          {review && from && to && (
            <Modal title="Review swap" onClose={() => setReview(false)}>
              <div className="space-y-4 text-sm">
                <div className="flex items-center justify-center gap-3">
                  <span className="flex flex-col items-center gap-1">
                    <TokenIcon tokenKey={from.key} size={48} />
                    <b className="num">{amount} {from.symbol}</b>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--dim)" }}>
                      <NetworkIcon networkKey={from.networkKey} size={14} /> {networkByKey(from.networkKey)?.name}
                    </span>
                  </span>
                  <ArrowLeftRight size={20} style={{ color: "var(--accent)" }} />
                  <span className="flex flex-col items-center gap-1">
                    <TokenIcon tokenKey={to.key} size={48} />
                    <b className="num">≈ {out?.toLocaleString("en-US", { maximumFractionDigits: 6 })} {to.symbol}</b>
                    <span className="flex items-center gap-1 text-xs" style={{ color: "var(--dim)" }}>
                      <NetworkIcon networkKey={to.networkKey} size={14} /> {networkByKey(to.networkKey)?.name}
                    </span>
                  </span>
                </div>
                {[
                  ["Live rate", rate ? `1 ${from.symbol} ≈ ${rate.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to.symbol}` : "—"],
                  ["Minimum received", minOut ? `${minOut.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${to.symbol}` : "—"],
                  ["Slippage tolerance", `${slippage}%`],
                  ["Route / price impact / network fee", "Quoted by the DEX aggregator at execution"],
                ].map(([k, v]) => (
                  <p key={k} className="flex justify-between gap-4">
                    <span style={{ color: "var(--dim)" }}>{k}</span><b className="num text-right">{v}</b>
                  </p>
                ))}
                {statusQ.data?.swap ? (
                  <>
                    <ErrorNote text={quoteErr} /><OkNote text={quoteMsg} />
                    <button type="button" className="btn-primary w-full"
                      disabled={quote.isPending} aria-label="Get live swap quote"
                      onClick={() => quote.mutate()}>
                      {quote.isPending ? "Fetching real quote…" : "Get live quote (real aggregator)"}
                    </button>
                    {quoteTx && (
                      <button type="button" className="btn-primary w-full"
                        disabled={signSwap.isPending} aria-label="Sign swap in my wallet"
                        onClick={() => signSwap.mutate()}>
                        {signSwap.isPending ? "Waiting for wallet…" : "Sign swap in my wallet"}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <NotConfigured title="Swap execution" missing={[
                      "A 1inch API key (1inch.dev Developer Portal), configured by the platform operator",
                      "Or a 0x key (0x.org Dashboard) / Jupiter key (station.jup.ag)",
                    ]} />
                    <button type="button" className="btn-primary w-full" disabled>
                      Confirm swap — activates with aggregator
                    </button>
                  </>
                )}
                <button type="button" className="btn-ghost w-full" onClick={() => setReview(false)}>Back</button>
              </div>
            </Modal>
          )}
          <p className="text-xs" style={{ color: "var(--dim)" }}>
            Estimates above use live CoinGecko prices only. No swap is simulated or marked complete.
          </p>
        </div>
      </Card>
    </div>
  );
}

export function BuyPage({ token, prices, pkrPerUsd, presetToken }: {
  token: string; prices: Price[]; pkrPerUsd: number | null; presetToken?: string;
}) {
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const [checkoutErr, setCheckoutErr] = useState("");
  const checkout = useMutation({
    mutationFn: (provider: "moonpay" | "transak") => api.buySellCheckout({
      token, provider, side: "buy",
      currencyCode: tokenByKey(tokenKey)?.symbol ?? "BTC",
      fiatAmount: Number(amount), fiatCurrency: currency, walletAddress: "",
    }),
    onSuccess: (r) => { window.open(r.url, "_blank", "noopener"); },
    onError: (e) => setCheckoutErr(errText(e)),
  });
  const [tokenKey, setTokenKey] = useState(presetToken ?? "bitcoin:BTC");
  const [currency, setCurrency] = useState<"PKR" | "USD">("PKR");
  const [amount, setAmount] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [review, setReview] = useState(false);
  const t = tokenByKey(tokenKey);
  const p = t ? priceMap(prices).get(t.coinId) : undefined;
  const amt = Number(amount);
  const usd = currency === "USD" ? amt : pkrPerUsd ? amt / pkrPerUsd : 0;
  const receive = p && usd > 0 ? usd / p.priceUsd : null;
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle>Buy crypto</SectionTitle>
        <div className="space-y-4">
          <Field label="Asset to buy">
            <IconSelect label="Asset to buy" value={tokenKey} options={tokenOptions(prices)}
              onChange={setTokenKey} />
          </Field>
          {t && (
            <p className="flex items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              Delivered on <NetworkIcon networkKey={t.networkKey} size={18} />
              <b style={{ color: "var(--text)" }}>{networkByKey(t.networkKey)?.name}</b> network
              {t.contract ? ` · contract ${shortAddr(t.contract)}` : " · native asset"}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="You pay">
              <input {...FIELDS.buySellCheckout.fiatAmount} className="input num" aria-label="Amount to pay" inputMode="decimal" value={amount}
                onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Currency">
              <IconSelect label="Payment currency" value={currency} searchable={false}
                options={[
                  { value: "PKR", label: "PKR", sub: "Pakistani Rupee",
                    icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#0a7a42" }}>Rs</span> },
                  { value: "USD", label: "USD", sub: "US Dollar",
                    icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold text-white" style={{ background: "#2563eb" }}>$</span> },
                ]}
                onChange={(v) => setCurrency(v as "PKR" | "USD")} />
            </Field>
          </div>
          <div className="space-y-1.5 rounded-2xl p-4 text-sm" style={{ background: "var(--surface2)" }}>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Live price</span>
              <b className="num">{p ? `${fmtPrice(p.priceUsd)} / ${t?.symbol}` : "—"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Estimated receive (before provider fees)</span>
              <b className="num">{receive ? `${receive.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${t?.symbol}` : "Enter an amount"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Provider fee</span>
              <b>Set by on-ramp provider</b></p>
          </div>
          <Field label="Payment method">
            <IconSelect label="Payment method" value={payMethod} searchable={false}
              options={[
                { value: "bank", label: "Bank transfer", sub: "Pakistani bank / IBAN",
                  icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#2563eb" }}>Bank</span> },
                { value: "jazzcash", label: "JazzCash", sub: "Mobile wallet",
                  icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#b91c1c" }}>JC</span> },
                { value: "easypaisa", label: "Easypaisa", sub: "Mobile wallet",
                  icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#0a7a42" }}>EP</span> },
                { value: "card", label: "Debit / credit card", sub: "Visa / Mastercard",
                  icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#334155" }}>Card</span> },
              ]}
              onChange={setPayMethod} />
          </Field>
          <NotConfigured title="Fiat on-ramp" missing={[
            "Buy-crypto on-ramp partner account — arrange from MoonPay (moonpay.com/business) or Transak (transak.com); they provide the API key + secret",
            "KYC + payment method configuration and provider webhooks on the server",
          ]} />
          <button type="button" className="btn-primary w-full" disabled={!receive}
            aria-label="Review purchase" onClick={() => setReview(true)}>
            {receive && t ? `Review purchase · ≈ ${receive.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${t.symbol}` : "Enter an amount to buy"}
          </button>
          {review && t && (
            <Modal title="Review purchase" onClose={() => setReview(false)}>
              <div className="space-y-4 text-sm">
                <div className="flex items-center gap-3">
                  <TokenIcon tokenKey={t.key} size={48} />
                  <div>
                    <p className="text-base font-extrabold">
                      Buy ≈ {receive?.toLocaleString("en-US", { maximumFractionDigits: 8 })} {t.symbol}
                    </p>
                    <p className="flex items-center gap-1.5" style={{ color: "var(--dim)" }}>
                      <NetworkIcon networkKey={t.networkKey} size={16} />
                      Delivered on {networkByKey(t.networkKey)?.name}
                    </p>
                  </div>
                </div>
                {[
                  ["You pay", `${currency} ${Number(amount).toLocaleString("en-PK")}`],
                  ["Live price", p ? `${fmtPrice(p.priceUsd)} / ${t.symbol}` : "—"],
                  ["Payment method", payMethod === "bank" ? "Bank transfer" : payMethod === "jazzcash" ? "JazzCash" : payMethod === "easypaisa" ? "Easypaisa" : "Debit / credit card"],
                  ["Provider fee", "Quoted by the on-ramp provider at checkout (KYC applies)"],
                ].map(([k, v]) => (
                  <p key={k} className="flex justify-between gap-4">
                    <span style={{ color: "var(--dim)" }}>{k}</span><b className="num text-right">{v}</b>
                  </p>
                ))}
                {(statusQ.data?.moonpay || statusQ.data?.transak) ? (
                  <>
                    <ErrorNote text={checkoutErr} />
                    {statusQ.data?.moonpay && (
                      <button type="button" className="btn-primary w-full"
                        disabled={checkout.isPending} aria-label="Buy with MoonPay"
                        onClick={() => checkout.mutate("moonpay")}>
                        {checkout.isPending ? "Opening MoonPay…" : "Buy with MoonPay (real checkout)"}
                      </button>
                    )}
                    {statusQ.data?.transak && (
                      <button type="button" className="btn-primary w-full"
                        disabled={checkout.isPending} aria-label="Buy with Transak"
                        onClick={() => checkout.mutate("transak")}>
                        {checkout.isPending ? "Opening Transak…" : "Buy with Transak (real checkout)"}
                      </button>
                    )}
                    <p className="text-xs" style={{ color: "var(--dim)" }}>
                      Checkout + KYC happen on the provider's site; crypto is
                      delivered by them to your wallet. Nothing is marked bought
                      here before the provider confirms.
                    </p>
                  </>
                ) : (
                  <>
                    <NotConfigured title="Buy execution" missing={[
                      "MoonPay partner keys (moonpay.com/business), configured by the platform operator",
                      "Or a Transak partner API key (transak.com)",
                    ]} />
                    <button type="button" className="btn-primary w-full" disabled>
                      Confirm purchase — activates with provider
                    </button>
                  </>
                )}
                <button type="button" className="btn-ghost w-full" onClick={() => setReview(false)}>Back</button>
              </div>
            </Modal>
          )}
        </div>
      </Card>
    </div>
  );
}


export interface GlobalStats {
  totalMarketCapUsd: number | null; totalVolumeUsd: number | null;
  btcDominance: number | null; ethDominance: number | null; change24h: number | null;
}

export function MarketsPage({ token, prices, pkrPerUsd, favorites, global, fetchedAt, go }: {
  token: string; prices: Price[]; pkrPerUsd: number | null; favorites: string[];
  global: GlobalStats | null; fetchedAt: string | null;
  go: (page: string, preset?: string) => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"rank" | "price" | "change" | "mcap" | "volume">("rank");
  const [favOnly, setFavOnly] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const favMut = useMutation({
    mutationFn: (tokenKey: string) => api.toggleFavorite({ token, tokenKey }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
    onError: () => undefined,
  });
  const pm = priceMap(prices);
  // One row per coin (prefer the native/main-network listing).
  const seen = new Set<string>();
  const coins = TOKENS.filter((t) => {
    if (seen.has(t.coinId)) return false;
    seen.add(t.coinId);
    return true;
  });
  const rows = coins
    .filter((t) => (!favOnly || favorites.includes(t.key)) &&
      `${t.name} ${t.symbol}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const pa = pm.get(a.coinId), pb = pm.get(b.coinId);
      switch (sort) {
        case "price": return (pb?.priceUsd ?? 0) - (pa?.priceUsd ?? 0);
        case "change": return (pb?.change24h ?? -Infinity) - (pa?.change24h ?? -Infinity);
        case "mcap": return (pb?.marketCap ?? 0) - (pa?.marketCap ?? 0);
        case "volume": return (pb?.volume24h ?? 0) - (pa?.volume24h ?? 0);
        default: return (pa?.rank ?? 9999) - (pb?.rank ?? 9999);
      }
    });
  const gainers = [...coins].sort((a, b) =>
    (pm.get(b.coinId)?.change24h ?? -Infinity) - (pm.get(a.coinId)?.change24h ?? -Infinity)).slice(0, 3);
  return (
    <div className="rise space-y-4">
      <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
        <span className="live-dot" aria-hidden />
        Live market
        <span className="font-semibold" style={{ color: "var(--dim)" }}>
          CoinGecko · auto-refresh 30s
          {fetchedAt ? ` · updated ${new Date(fetchedAt).toLocaleTimeString("en-PK")}` : ""}
          {pkrPerUsd ? ` · 1 USD ≈ PKR ${pkrPerUsd.toFixed(2)}` : ""}
        </span>
      </p>
      {global && (global.totalMarketCapUsd != null || global.btcDominance != null) && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Total market cap", value: fmtCompact(global.totalMarketCapUsd),
              sub: global.change24h != null ? `${global.change24h >= 0 ? "▲" : "▼"} ${Math.abs(global.change24h).toFixed(2)}% (24h)` : "" },
            { label: "24h trading volume", value: fmtCompact(global.totalVolumeUsd), sub: "All exchanges" },
            { label: "BTC dominance", value: global.btcDominance != null ? `${global.btcDominance.toFixed(1)}%` : "—", sub: "Share of total cap" },
            { label: "ETH dominance", value: global.ethDominance != null ? `${global.ethDominance.toFixed(1)}%` : "—", sub: "Share of total cap" },
          ].map((c) => (
            <div key={c.label} className="card p-4">
              <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--dim)" }}>{c.label}</p>
              <p className="num mt-1 text-lg font-extrabold">{c.value}</p>
              <p className="text-xs" style={{ color: "var(--dim)" }}>{c.sub}</p>
            </div>
          ))}
        </div>
      )}

      <div>
        <SectionTitle>Top gainers (24h)</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          {gainers.map((t) => {
            const p = pm.get(t.coinId);
            return (
              <button key={t.key} type="button" className="card p-3 text-left"
                onClick={() => setDetail(t.key)} aria-label={`Open ${t.name} market details`}>
                <span className="flex items-center gap-2">
                  <TokenIcon tokenKey={t.key} size={28} />
                  <b className="truncate">{t.symbol}</b>
                </span>
                <span className="num mt-1.5 block font-extrabold">{p ? fmtPrice(p.priceUsd) : "—"}</span>
                <ChangePill value={p?.change24h ?? null} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="relative">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
        <input className="input pl-10" aria-label="Search markets" placeholder="Search coins…"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Sort markets">
        {([["rank", "Rank"], ["price", "Price"], ["change", "24h %"], ["mcap", "Market cap"], ["volume", "Volume"]] as const).map(([k, label]) => (
          <button key={k} type="button" className="chip" data-active={sort === k}
            onClick={() => setSort(k)}>{label}</button>
        ))}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-5 w-5" checked={favOnly}
            onChange={(e) => setFavOnly(e.target.checked)} /> Favorites
        </label>
      </div>

      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[3rem_1fr_8rem_7rem_9rem_9rem_3rem] gap-2 border-b px-4 py-2.5 text-xs font-bold uppercase tracking-wide md:grid"
          style={{ color: "var(--dim)", borderColor: "var(--border)" }}>
          <span>#</span><span>Coin</span><span className="text-right">Price</span>
          <span className="text-right">24h %</span><span className="text-right">Market cap</span>
          <span className="text-right">Volume 24h</span><span />
        </div>
        {rows.length === 0 && <p className="p-5 text-center text-sm" style={{ color: "var(--dim)" }}>
          {prices.length === 0 ? "Live market data is loading…" : "No coins match your search."}
        </p>}
        {rows.map((t) => {
          const p = pm.get(t.coinId);
          const net = networkByKey(t.networkKey);
          const fav = favorites.includes(t.key);
          return (
            <div key={t.key} className="flex items-center gap-3 border-b px-3.5 py-3 last:border-b-0 md:grid md:grid-cols-[3rem_1fr_8rem_7rem_9rem_9rem_3rem] md:gap-2 md:px-4"
              style={{ borderColor: "var(--border)" }}>
              <span className="num hidden w-8 shrink-0 font-bold md:block" style={{ color: "var(--dim)" }}>
                {p?.rank ?? "—"}
              </span>
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left"
                onClick={() => setDetail(t.key)} aria-label={`Open ${t.name} market details`}>
                <TokenIcon tokenKey={t.key} size={40} />
                <span className="min-w-0">
                  <span className="block truncate font-bold">{t.name}
                    <span className="ml-1.5 text-sm font-semibold" style={{ color: "var(--dim)" }}>{t.symbol}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-xs" style={{ color: "var(--dim)" }}>
                    <NetworkIcon networkKey={t.networkKey} size={14} /> {net?.name}
                    <span className="md:hidden">· MCap {fmtCompact(p?.marketCap)}</span>
                  </span>
                </span>
              </button>
              <span className="text-right md:w-auto">
                <span className="num block font-extrabold">{p ? fmtPrice(p.priceUsd) : "—"}</span>
                {p && pkrPerUsd && (
                  <span className="num block text-xs" style={{ color: "var(--dim)" }}>
                    PKR {(p.priceUsd * pkrPerUsd).toLocaleString("en-PK", { maximumFractionDigits: p.priceUsd * pkrPerUsd < 100 ? 2 : 0 })}
                  </span>
                )}
                <span className="md:hidden"><ChangePill value={p?.change24h ?? null} /></span>
              </span>
              <span className="hidden text-right md:block"><ChangePill value={p?.change24h ?? null} /></span>
              <span className="num hidden text-right font-semibold md:block">{fmtCompact(p?.marketCap)}</span>
              <span className="num hidden text-right font-semibold md:block">{fmtCompact(p?.volume24h)}</span>
              <button type="button" className="btn-ghost !min-h-10 shrink-0 !px-2.5"
                aria-label={fav ? `Remove ${t.symbol} from favorites` : `Add ${t.symbol} to favorites`}
                onClick={() => favMut.mutate(t.key)}>
                <Star size={17} fill={fav ? "#f59e0b" : "none"} color={fav ? "#f59e0b" : "currentColor"} />
              </button>
            </div>
          );
        })}
      </div>
      <p className="flex items-center gap-1.5 text-xs" style={{ color: "var(--dim)" }}>
        <span className="live-dot" aria-hidden />
        Live prices, 24h change, market cap, volume and PKR equivalents from
        CoinGecko, auto-refreshing every 30 seconds
        {fetchedAt ? ` · last updated ${new Date(fetchedAt).toLocaleString("en-PK")}` : ""}.
        Tap a coin for its live chart, then Send, Receive, Buy or Exchange it.
      </p>
      {detail && (
        <TokenDetail tokenKey={detail} prices={prices} pkrPerUsd={pkrPerUsd}
          onClose={() => setDetail(null)} go={(pg, preset) => { setDetail(null); go(pg, preset); }} />
      )}
    </div>
  );
}

export { ArrowDownLeft };

// ---- Browser mainnet reads ----
// The server runtime cannot POST to public RPCs, so EVM/Solana balances are
// read here, directly from each mainnet's public RPC, with chain-ID
// verification before any balance is trusted.
async function browserRpc(url: string, method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (j.error) throw new Error(j.error.message ?? "RPC error");
  return j.result;
}
function units(raw: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${whole.toString()}${frac ? `.${frac}` : ""}`;
}
export async function readWalletBalances(
  networkKey: string, address: string,
): Promise<{ amount: string; amountNum: number; symbol: string; tokenKey: string }[]> {
  const net = networkByKey(networkKey);
  if (!net) throw new Error("Unknown network.");
  if (net.family === "evm") {
    let lastErr: Error = new Error("No RPC reachable.");
    for (const url of net.rpcs) {
      try {
        const chainHex = (await browserRpc(url, "eth_chainId", [])) as string;
        if (parseInt(chainHex, 16) !== net.chainId) {
          throw new Error(`Chain ID mismatch (got ${parseInt(chainHex, 16)}, expected ${net.chainId}).`);
        }
        const wei = BigInt((await browserRpc(url, "eth_getBalance", [address, "latest"])) as string);
        const native = TOKENS.find((t) => t.networkKey === networkKey && !t.contract);
        const out = [{
          amount: units(wei, 18), amountNum: Number(wei) / 1e18,
          symbol: net.native, tokenKey: native?.key ?? `${networkKey}:${net.native}`,
        }];
        for (const t of TOKENS.filter((x) => x.networkKey === networkKey && x.contract)) {
          try {
            const data = `0x70a08231000000000000000000000000${address.slice(2).toLowerCase()}`;
            const raw = BigInt((await browserRpc(url, "eth_call", [{ to: t.contract, data }, "latest"])) as string);
            out.push({
              amount: units(raw, t.decimals), amountNum: Number(raw) / 10 ** t.decimals,
              symbol: t.symbol, tokenKey: t.key,
            });
          } catch { /* keep native */ }
        }
        return out;
      } catch (e) { lastErr = e instanceof Error ? e : new Error(String(e)); }
    }
    throw lastErr;
  }
  if (net.family === "solana") {
    const r = (await browserRpc(net.rpcs[0] ?? "", "getBalance", [address])) as { value?: number };
    const lamports = r.value ?? 0;
    return [{ amount: units(BigInt(lamports), 9), amountNum: lamports / 1e9, symbol: "SOL", tokenKey: "solana:SOL" }];
  }
  // BTC / TRON / XRP: server GET APIs via checkBalance action.
  const r = await api.checkBalance({ networkKey, address });
  if (r.error) throw new Error(r.error);
  return r.balances;
}
export async function enrichWallets(wallets: Wallets): Promise<Wallets> {
  return Promise.all(wallets.map(async (w) => {
    try {
      const balances = await readWalletBalances(w.networkKey, w.address);
      return { ...w, balances, error: null };
    } catch (e) {
      // Fall back to whatever the server managed to read.
      if (w.balances.length) return w;
      return { ...w, error: e instanceof Error ? e.message : "Balance read failed." };
    }
  }));
}
export async function browserGasFee(networkKey: string): Promise<{ feeNative: string; symbol: string } | null> {
  const net = networkByKey(networkKey);
  if (!net || net.family !== "evm") return null;
  for (const url of net.rpcs) {
    try {
      const gp = BigInt((await browserRpc(url, "eth_gasPrice", [])) as string);
      return { feeNative: units(gp * 21000n, 18), symbol: net.native };
    } catch { /* try next */ }
  }
  return null;
}
