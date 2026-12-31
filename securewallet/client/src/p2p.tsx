import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft, ArrowUpRight, BadgeCheck, Landmark, MessageCircle, Pause,
  Pencil, Play, Plus, RefreshCw, Search, ShieldAlert, ShieldCheck, Star, Timer,
  Trash2, TriangleAlert, X,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  Avatar, BankLogo, Card, CopyBtn, Empty, ErrorNote, Field, IconSelect, Modal,
  NetworkIcon, OkNote, QrView, SectionTitle, StatusPill, TokenIcon, countryByCode, errText,
  fmtDate, fmtPKR,
} from "./ui";
import { priceMap, type Price } from "./crypto";
import { SetPinInline, type Me } from "./account";
import { showPaymentSuccess } from "./payment-success";

/**
 * Binance-style P2P trading for Pakistan: real users buy/sell USDT for PKR,
 * paying by local bank transfer, JazzCash or Easypaisa outside the app while
 * the seller's USDT sits in escrow from their real in-app balance.
 * No seeded ads, no fake balances: USDT is credited only by admin-verified
 * deposits or completed orders.
 */

type Home = ApiResponse<typeof api, "p2pHome">;
type Ad = Home["ads"][number];
type Order = Home["myOrders"][number];
type PayMethod = Home["paymentMethods"][number];

export const fmtUsdt = (micro: number) =>
  `${(micro / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 })} USDT`;
const toMicro = (usdt: number) => Math.round(usdt * 1_000_000);

export function PayMethodIcon({ type, bankKey, bankName, size = 34 }: {
  type: string; bankKey?: string; bankName?: string; size?: number;
}) {
  return <BankLogo type={type} bankKey={bankKey} bankName={bankName} size={size} />;
}
const methodLabel = (m: { type: string; bankName: string }) =>
  m.bankName || (m.type === "jazzcash" ? "JazzCash"
    : m.type === "easypaisa" ? "Easypaisa"
    : m.type === "wallet" ? "Mobile wallet" : "Bank transfer");
const methodKey = (m: { type: string; bankKey?: string }) => m.bankKey || m.type;

function useP2pHome(token: string) {
  return useQuery({
    queryKey: ["p2p-home", token],
    queryFn: () => api.p2pHome({ token }),
    refetchInterval: 10_000,
    retry: false,
  });
}
function invalidateP2p(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["p2p-home"] });
  qc.invalidateQueries({ queryKey: ["me"] });
  qc.invalidateQueries({ queryKey: ["txs"] });
  qc.invalidateQueries({ queryKey: ["notifications"] });
}

export function P2PPage({ token, me, prices, pkrPerUsd }: {
  token: string; me: Me; prices: Price[]; pkrPerUsd: number | null;
}) {
  const qc = useQueryClient();
  const home = useP2pHome(token);
  const [tab, setTab] = useState<"buy" | "sell" | "myads" | "orders">("buy");
  const [methodFilter, setMethodFilter] = useState("all");
  const [amountFilter, setAmountFilter] = useState("");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editAd, setEditAd] = useState<Ad | null>(null);
  const [orderAd, setOrderAd] = useState<Ad | null>(null);
  const [openOrderId, setOpenOrderId] = useState<number | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [methodsOpen, setMethodsOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const usdtPrice = priceMap(prices).get("tether")?.priceUsd ?? null;
  const refPkr = usdtPrice && pkrPerUsd ? usdtPrice * pkrPerUsd : null;
  const d = home.data;
  const activeOrders = d?.myOrders.filter(
    (o) => ["pending_payment", "paid", "disputed"].includes(o.status)).length ?? 0;

  const ads = useMemo(() => {
    if (!d) return [];
    const wantSide = tab === "buy" ? "sell" : "buy";
    const amtPaisa = Math.round(Number(amountFilter || 0) * 100);
    return d.ads
      .filter((a) => a.side === wantSide)
      .filter((a) => methodFilter === "all"
        || a.paymentMethods.some((m) => methodKey(m) === methodFilter))
      .filter((a) => !amtPaisa || (amtPaisa >= a.minPaisa && amtPaisa <= a.maxPaisa))
      .filter((a) => `${a.makerName} ${a.makerUsername}`.toLowerCase()
        .includes(search.toLowerCase()))
      .sort((a, b) => tab === "buy" ? a.pricePaisa - b.pricePaisa
        : b.pricePaisa - a.pricePaisa);
  }, [d, tab, methodFilter, amountFilter, search]);

  if (home.isPending) return <Empty text="Loading P2P market…" />;
  if (!d) return <ErrorNote text={errText(home.error)} />;

  return (
    <div className="rise space-y-4">
      {/* USDT balance */}
      <section className="vault rounded-3xl p-5" aria-label="Your USDT balance">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-white/75">
              <TokenIcon tokenKey="ethereum:USDT" size={22} /> P2P USDT balance
            </p>
            <p className="num mt-1 text-3xl font-extrabold">{fmtUsdt(d.usdt.availableMicro)}</p>
            <p className="num mt-1 text-sm text-white/75">
              In escrow: {fmtUsdt(d.usdt.escrowMicro)}
              {refPkr ? ` · 1 USDT ≈ PKR ${refPkr.toFixed(2)} (live market)` : ""}
            </p>
            <p className="mt-1 text-xs text-white/65">
              {d.stats.completedOrders} completed orders
              {d.stats.completionRate != null ? ` · ${d.stats.completionRate}% completion` : ""}
              {d.stats.avgRating != null ? ` · ★ ${d.stats.avgRating}` : ""}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button type="button" className="btn-primary !bg-white !text-[#0b3b8f]"
              aria-label="Deposit USDT" onClick={() => setDepositOpen(true)}>
              <span className="inline-flex items-center gap-1.5"><ArrowDownLeft size={16} /> Deposit USDT</span>
            </button>
            <button type="button" className="btn-ghost !border-white/40 !bg-white/10 !text-white"
              aria-label="Withdraw USDT" onClick={() => setWithdrawOpen(true)}>
              <span className="inline-flex items-center gap-1.5"><ArrowUpRight size={16} /> Withdraw</span>
            </button>
          </div>
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-2xl px-3.5 py-3 text-sm font-semibold"
        style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 10%, transparent)" }}>
        <ShieldAlert size={17} className="mt-0.5 shrink-0" />
        Trade safely: pay only to the exact name/account shown in your order, never
        release USDT before checking the money is in your own local bank/wallet,
        and keep all chat inside SecureWallet. Escrow protects both sides.
      </p>
      <ErrorNote text={err} /><OkNote text={msg} />

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="P2P sections">
        {([
          ["buy", "Buy USDT"], ["sell", "Sell USDT"], ["myads", "My Ads"],
          ["orders", `Orders${activeOrders ? ` (${activeOrders})` : ""}`],
        ] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k}
            className="chip !min-h-11 !px-5 text-sm font-extrabold" data-active={tab === k}
            onClick={() => setTab(k)}>{label}</button>
        ))}
        <span className="ml-auto flex gap-2">
          <button type="button" className="btn-ghost !min-h-11 text-sm"
            aria-label="Manage payment methods" onClick={() => setMethodsOpen(true)}>
            <span className="inline-flex items-center gap-1.5"><Landmark size={16} /> Payment methods</span>
          </button>
          <button type="button" className="btn-primary !min-h-11 text-sm"
            aria-label="Create P2P ad" onClick={() => setCreateOpen(true)}>
            <span className="inline-flex items-center gap-1.5"><Plus size={16} /> Create Ad</span>
          </button>
        </span>
      </div>

      {(tab === "buy" || tab === "sell") && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold">
              {tab === "buy" ? "Active sell ads" : "Active buy ads"}
              <span className="num ml-2 text-sm font-bold" style={{ color: "var(--dim)" }}>
                {ads.length} live
              </span>
            </h2>
            <span className="live-dot" aria-hidden />
            <button type="button" className="btn-ghost ml-auto !min-h-9 !px-3 text-sm"
              aria-label="Refresh active ads" disabled={home.isFetching}
              onClick={() => home.refetch()}>
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw size={15} className={home.isFetching ? "animate-spin" : undefined} />
                Refresh
              </span>
            </button>
          </div>
          <p className="-mt-2 text-sm" style={{ color: "var(--dim)" }}>
            {tab === "buy"
              ? "These are real sellers ready to sell USDT. Pick a payment method below, tap Buy USDT, pay PKR to the seller's local local bank/wallet, and their USDT — locked in escrow — is released into your account."
              : "These are real buyers ready to buy your USDT. Pick a payment method below, tap Sell USDT, and the buyer pays PKR into your local local bank/wallet while your USDT stays safe in escrow."}
          </p>
          <p className="text-sm font-bold">Payment method</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
              <input className="input" style={{ paddingLeft: 36 }} aria-label="Search traders" placeholder="Search trader…"
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <input className="input num" aria-label="Amount in PKR filter" inputMode="decimal"
              placeholder="Amount (PKR)" value={amountFilter}
              onChange={(e) => setAmountFilter(e.target.value)} />
            <div className="flex flex-wrap gap-1.5 sm:col-span-3" role="group" aria-label="Payment method filter">
              {(() => {
                const wantSide = tab === "buy" ? "sell" : "buy";
                const sideAds = d.ads.filter((a) => a.side === wantSide);
                const seen = new Map<string, { label: string; type: string; bankName: string; n: number }>();
                for (const a of sideAds) for (const m of a.paymentMethods) {
                  const k = methodKey(m);
                  const cur = seen.get(k);
                  if (cur) cur.n += 1;
                  else seen.set(k, { label: methodLabel(m), type: m.type, bankName: m.bankName, n: 1 });
                }
                const chips = [
                  { k: "all", label: "All methods", type: "bank", bankName: "", n: sideAds.length },
                  ...[...seen.entries()].map(([k, v]) => ({ k, ...v })),
                ];
                return chips.map((c) => (
                  <button key={c.k} type="button" className="chip !px-2.5 text-xs"
                    data-active={methodFilter === c.k} aria-label={`Show ads accepting ${c.label}`}
                    onClick={() => setMethodFilter(c.k)}>
                    <span className="inline-flex items-center gap-1.5">
                      {c.k !== "all" && <PayMethodIcon type={c.type} bankKey={c.k} bankName={c.bankName} size={18} />}
                      {c.label} ({c.n})
                    </span>
                  </button>
                ));
              })()}
            </div>
          </div>
          {refPkr && (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              Live reference: <b className="num" style={{ color: "var(--text)" }}>
                1 USDT ≈ PKR {refPkr.toFixed(2)}</b> (CoinGecko USDT × live USD/PKR).
              Ads below are posted by real SecureWallet users.
            </p>
          )}
          {ads.length === 0 && (
            <div className="space-y-3">
              <Empty text={
                (methodFilter !== "all" || amountFilter || search)
                  ? `No active ${tab === "buy" ? "sell" : "buy"} ads match your filters right now. Clear the filters to see every live ad.`
                  : tab === "buy"
                    ? "No sell ads yet. When a real user posts USDT for sale it appears here within seconds — or create your own buy ad and sellers will come to you."
                    : "No buy ads yet. Create a sell ad with your USDT balance, or wait for a buyer to post."} />
              {(methodFilter !== "all" || amountFilter || search) ? (
                <button type="button" className="btn-primary w-full"
                  aria-label="Clear P2P filters"
                  onClick={() => { setMethodFilter("all"); setAmountFilter(""); setSearch(""); }}>
                  Clear filters — show all active ads
                </button>
              ) : (
                <button type="button" className="btn-primary w-full" onClick={() => setCreateOpen(true)}>
                  Create the first ad
                </button>
              )}
            </div>
          )}
          <div className="space-y-2">
            {ads.map((a) => (
              <AdCard key={a.id} ad={a} actionLabel={tab === "buy" ? "Buy USDT" : "Sell USDT"}
                refPkr={refPkr} onAction={() => setOrderAd(a)} />
            ))}
          </div>
        </>
      )}

      {tab === "myads" && (
        <div className="space-y-2">
          {d.myAds.length === 0 && (
            <Empty text="You have no ads yet. Create an ad to buy or sell USDT at your own price." />
          )}
          {d.myAds.map((a) => (
            <MyAdCard key={a.id} token={token} ad={a}
              onEdit={() => setEditAd(a)}
              onError={setErr} onDone={() => invalidateP2p(qc)} />
          ))}
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-2">
          {d.myOrders.length === 0 && (
            <Empty text="No P2P orders yet. Buy or sell USDT from an ad and the order, escrow and chat will live here." />
          )}
          {d.myOrders.map((o) => (
            <button key={o.id} type="button" onClick={() => setOpenOrderId(o.id)}
              aria-label={`Open order ${o.ref}`}
              className="card flex w-full items-center gap-3 p-3.5 text-left">
              <TokenIcon tokenKey="ethereum:USDT" size={42} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">
                  {o.isBuyer ? "Buy" : "Sell"} {fmtUsdt(o.amountMicro)} · {fmtPKR(o.totalPaisa)}
                </span>
                <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                  {o.ref} · with {o.isBuyer ? o.sellerName : o.buyerName} · {fmtDate(o.createdAt)}
                </span>
              </span>
              <StatusPill status={o.status === "pending_payment" ? "pending"
                : o.status === "paid" ? "processing"
                : o.status === "completed" ? "confirmed"
                : o.status === "disputed" ? "pending_confirmation" : "rejected"} />
            </button>
          ))}
        </div>
      )}

      {d.usdtRequests.length > 0 && (
        <Card>
          <SectionTitle>USDT deposit / withdrawal requests</SectionTitle>
          <div className="space-y-2">
            {d.usdtRequests.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl p-3"
                style={{ background: "var(--surface2)" }}>
                <div className="min-w-0 text-sm">
                  <p className="font-bold capitalize">
                    {r.kind} · <span className="num">{fmtUsdt(r.amountMicro)}</span> · {r.network}
                  </p>
                  <p className="num truncate" style={{ color: "var(--dim)" }}>
                    {r.txHash || r.address} · {fmtDate(r.createdAt)}
                    {r.adminNote ? ` · ${r.adminNote}` : ""}
                  </p>
                </div>
                <StatusPill status={r.status} />
              </div>
            ))}
          </div>
        </Card>
      )}

      {createOpen && (
        <AdFormModal token={token} home={d} refPkr={refPkr} initialSide={tab === "sell" ? "sell" : "buy"}
          onClose={() => setCreateOpen(false)}
          onDeposit={() => { setCreateOpen(false); setDepositOpen(true); }}
          onDone={(m) => { setCreateOpen(false); setMsg(m); setTab("myads"); invalidateP2p(qc); }} />
      )}
      {editAd && (
        <AdFormModal token={token} home={d} refPkr={refPkr} edit={editAd}
          onClose={() => setEditAd(null)}
          onDeposit={() => { setEditAd(null); setDepositOpen(true); }}
          onDone={(m) => { setEditAd(null); setMsg(m); setTab("myads"); invalidateP2p(qc); }} />
      )}
      {orderAd && (
        <PlaceOrderModal token={token} home={d} ad={orderAd}
          onClose={() => setOrderAd(null)}
          onAddMethod={() => { setOrderAd(null); setMethodsOpen(true); }}
          onPlaced={(orderId) => {
            setOrderAd(null); setTab("orders"); setOpenOrderId(orderId);
            invalidateP2p(qc);
          }} />
      )}
      {openOrderId != null && (
        <OrderModal token={token} me={me} orderId={openOrderId}
          onClose={() => setOpenOrderId(null)} />
      )}
      {depositOpen && (
        <DepositModal token={token} home={d} onClose={() => setDepositOpen(false)}
          onDone={(m) => { setDepositOpen(false); setMsg(m); invalidateP2p(qc); }} />
      )}
      {withdrawOpen && (
        <WithdrawModal token={token} me={me} home={d} onClose={() => setWithdrawOpen(false)}
          onDone={(m) => { setWithdrawOpen(false); setMsg(m); invalidateP2p(qc); }} />
      )}
      {methodsOpen && (
        <PaymentMethodsModal token={token} methods={d.paymentMethods} country={me.user.country || "PK"}
          onClose={() => setMethodsOpen(false)} />
      )}
    </div>
  );
}

function TraderLine({ ad }: { ad: Ad }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" style={{ color: "var(--dim)" }}>
      <span className="inline-flex items-center gap-1 font-bold" style={{ color: "var(--text)" }}>
        <BadgeCheck size={13} style={{ color: "var(--accent2)" }} /> {ad.makerName}
      </span>
      <span>{ad.completedOrders} orders</span>
      {ad.completionRate != null && <span>{ad.completionRate}% completion</span>}
      {ad.avgRating != null && (
        <span className="inline-flex items-center gap-0.5">
          <Star size={12} style={{ color: "var(--warning)" }} /> {ad.avgRating}
        </span>
      )}
    </span>
  );
}

function AdCard({ ad, actionLabel, refPkr, onAction }: {
  ad: Ad; actionLabel: string; refPkr: number | null; onAction: () => void;
}) {
  const pricePkr = ad.pricePaisa / 100;
  const diff = refPkr ? ((pricePkr - refPkr) / refPkr) * 100 : null;
  return (
    <div className="card p-4">
      <div className="flex items-start gap-3">
        <Avatar name={ad.makerName} size={44} />
        <div className="min-w-0 flex-1">
          <TraderLine ad={ad} />
          <p className="num mt-1 text-2xl font-extrabold">
            PKR {pricePkr.toLocaleString("en-PK", { minimumFractionDigits: 2 })}
            <span className="ml-1 text-sm font-semibold" style={{ color: "var(--dim)" }}>/ USDT</span>
            {diff != null && Math.abs(diff) >= 0.05 && (
              <span className="ml-2 text-xs font-bold"
                style={{ color: diff > 0 ? "var(--error)" : "var(--success)" }}>
                {diff > 0 ? "+" : ""}{diff.toFixed(2)}% vs market
              </span>
            )}
          </p>
          <p className="num text-sm" style={{ color: "var(--dim)" }}>
            Available <b style={{ color: "var(--text)" }}>{fmtUsdt(ad.remainingMicro)}</b>
            {" · "}Limits {fmtPKR(ad.minPaisa)} – {fmtPKR(ad.maxPaisa)}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ad.paymentMethods.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-xs font-bold"
                style={{ background: "var(--surface2)" }}>
                <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} size={20} />
                {methodLabel(m)} <span className="num" style={{ color: "var(--dim)" }}>{m.masked}</span>
              </span>
            ))}
          </div>
          {ad.terms && (
            <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>{ad.terms}</p>
          )}
        </div>
        <button type="button" className="btn-primary shrink-0 !px-4"
          disabled={ad.isMine} aria-label={`${actionLabel} from ${ad.makerName}`}
          onClick={onAction}>
          {ad.isMine ? "Your ad" : actionLabel}
        </button>
      </div>
    </div>
  );
}

function MyAdCard({ token, ad, onEdit, onError, onDone }: {
  token: string; ad: Ad; onEdit: () => void;
  onError: (m: string) => void; onDone: () => void;
}) {
  const setStatus = useMutation({
    mutationFn: (status: "active" | "paused" | "closed") =>
      api.updateAd({ token, id: ad.id, status }),
    onSuccess: onDone,
    onError: (e) => onError(errText(e)),
  });
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <TokenIcon tokenKey="ethereum:USDT" size={42} />
        <div className="min-w-0 flex-1">
          <p className="font-extrabold capitalize">
            {ad.side === "sell" ? "Selling" : "Buying"} USDT ·{" "}
            <span className="num">PKR {(ad.pricePaisa / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}</span>
            <span className="ml-2"><StatusPill status={ad.status === "active" ? "active" : "pending"} /></span>
          </p>
          <p className="num text-sm" style={{ color: "var(--dim)" }}>
            Remaining {fmtUsdt(ad.remainingMicro)} of {fmtUsdt(ad.totalMicro)}
            {" · "}Limits {fmtPKR(ad.minPaisa)} – {fmtPKR(ad.maxPaisa)}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {ad.paymentMethods.map((m) => (
              <span key={m.id} className="inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-xs font-bold"
                style={{ background: "var(--surface2)" }}>
                <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} size={20} /> {methodLabel(m)}
              </span>
            ))}
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-sm font-bold"
            style={{ color: ad.status === "active" ? "var(--success)" : "var(--warning)" }}>
            <span className={ad.status === "active" ? "live-dot" : undefined} aria-hidden />
            {ad.status === "active"
              ? ad.side === "sell"
                ? "LIVE — other users see this ad in the Buy USDT tab"
                : "LIVE — other users see this ad in the Sell USDT tab"
              : ad.status === "paused"
                ? "Paused — hidden from other users until you activate it"
                : "Closed — not visible to other users"}
          </p>
          {ad.paymentMethods.length === 0 && (
            <p className="mt-1 text-sm font-bold" style={{ color: "var(--error)" }}>
              No payment method on this ad — edit it and select your local bank/wallet, otherwise buyers cannot pay you.
            </p>
          )}
        </div>
        <div className="flex gap-1.5">
          <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
            aria-label="Edit ad" onClick={onEdit}>
            <span className="inline-flex items-center gap-1"><Pencil size={14} /> Edit</span>
          </button>
          {ad.status === "active" ? (
            <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
              aria-label="Pause ad" disabled={setStatus.isPending}
              onClick={() => setStatus.mutate("paused")}>
              <span className="inline-flex items-center gap-1"><Pause size={14} /> Pause</span>
            </button>
          ) : (
            <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
              aria-label="Activate ad" disabled={setStatus.isPending}
              onClick={() => setStatus.mutate("active")}>
              <span className="inline-flex items-center gap-1"><Play size={14} /> Activate</span>
            </button>
          )}
          <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
            style={{ color: "var(--error)" }} aria-label="Close ad"
            disabled={setStatus.isPending} onClick={() => setStatus.mutate("closed")}>
            <span className="inline-flex items-center gap-1"><X size={14} /> Close</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function AdFormModal({ token, home, refPkr, initialSide, edit, onClose, onDeposit, onDone }: {
  token: string; home: Home; refPkr: number | null;
  initialSide?: "buy" | "sell"; edit?: Ad;
  onClose: () => void; onDeposit: () => void; onDone: (msg: string) => void;
}) {
  const [side, setSide] = useState<"buy" | "sell">(edit ? (edit.side === "buy" ? "buy" : "sell") : initialSide ?? "sell");
  const [price, setPrice] = useState(edit ? String(edit.pricePaisa / 100)
    : refPkr ? refPkr.toFixed(2) : "");
  const [total, setTotal] = useState(edit ? String(edit.totalMicro / 1_000_000) : "");
  const [min, setMin] = useState(edit ? String(edit.minPaisa / 100) : "1000");
  const [max, setMax] = useState(edit ? String(edit.maxPaisa / 100) : "100000");
  const [terms, setTerms] = useState(edit?.terms ?? "");
  const [methodIds, setMethodIds] = useState<number[]>(
    edit ? edit.paymentMethods.map((m) => m.id)
      : home.paymentMethods.map((m) => m.id));
  const [err, setErr] = useState("");
  const save = useMutation({
    mutationFn: async () => edit
      ? await api.updateAd({
          token, id: edit.id,
          pricePaisa: Math.round(Number(price) * 100),
          minPaisa: Math.round(Number(min) * 100),
          maxPaisa: Math.round(Number(max) * 100),
          paymentMethodIds: methodIds, terms,
        })
      : await api.createAd({
          token, side, pricePaisa: Math.round(Number(price) * 100),
          totalMicro: toMicro(Number(total)),
          minPaisa: Math.round(Number(min) * 100),
          maxPaisa: Math.round(Number(max) * 100),
          paymentMethodIds: methodIds, terms,
        }),
    onSuccess: () => onDone(edit
      ? "Ad updated — it is live for other users in the "
        + (side === "sell" ? "Buy USDT" : "Sell USDT") + " tab."
      : "Your ad is LIVE. Other users now see it in the "
        + (side === "sell" ? "Buy USDT" : "Sell USDT")
        + " tab under Active ads — check it in My Ads below."),
    onError: (e) => setErr(errText(e)),
  });
  const needDeposit = side === "sell" && !edit
    && toMicro(Number(total || 0)) > home.usdt.availableMicro;
  return (
    <Modal title={edit ? "Edit P2P ad" : "Create P2P ad"} onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} />
        {!edit && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Ad side">
            {(["sell", "buy"] as const).map((s) => (
              <button key={s} type="button" className="chip !min-h-11 font-extrabold"
                data-active={side === s} aria-label={s === "sell" ? "Sell USDT ad" : "Buy USDT ad"}
                onClick={() => setSide(s)}>
                {s === "sell" ? "Sell USDT" : "Buy USDT"}
              </button>
            ))}
          </div>
        )}
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          {side === "sell"
            ? `You sell USDT; buyers pay PKR to your local bank/wallet. Your available balance: ${fmtUsdt(home.usdt.availableMicro)}.`
            : "You buy USDT; sellers receive PKR into their own local bank/wallet from you."}
          {refPkr ? ` Live market ≈ PKR ${refPkr.toFixed(2)}.` : ""}
        </p>
        <p className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold"
          style={{ color: "var(--success)", background: "color-mix(in srgb, var(--success) 10%, transparent)" }}>
          <span className="live-dot" aria-hidden />
          {side === "sell"
            ? "This sell ad will show to other users in the Buy USDT tab (Active sell ads)."
            : "This buy ad will show to other users in the Sell USDT tab (Active buy ads)."}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Price (PKR per USDT)">
            <input className="input num" aria-label="Price PKR per USDT" inputMode="decimal"
              value={price} onChange={(e) => setPrice(e.target.value)} placeholder="280.00" />
          </Field>
          {!edit && (
            <Field label="Total USDT">
              <input className="input num" aria-label="Total USDT" inputMode="decimal"
                value={total} onChange={(e) => setTotal(e.target.value)} placeholder="100" />
            </Field>
          )}
          <Field label="Min per order (PKR)">
            <input className="input num" aria-label="Minimum PKR per order" inputMode="decimal"
              value={min} onChange={(e) => setMin(e.target.value)} />
          </Field>
          <Field label="Max per order (PKR)">
            <input className="input num" aria-label="Maximum PKR per order" inputMode="decimal"
              value={max} onChange={(e) => setMax(e.target.value)} />
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold">
            {side === "sell" ? "Receive PKR into" : "You pay from / accept"}
          </p>
          {home.paymentMethods.length === 0 && (
            <p className="rounded-xl px-3 py-2 text-sm font-semibold"
              style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
              Add your local bank or wallet account first (Payment methods button),
              then create the ad. Account details stay masked until an order is active.
            </p>
          )}
          <div className="space-y-2">
            {home.paymentMethods.map((m) => (
              <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-2xl p-3"
                style={{ background: "var(--surface2)" }}>
                <input type="checkbox" className="h-5 w-5" aria-label={`Use ${methodLabel(m)}`}
                  checked={methodIds.includes(m.id)}
                  onChange={(e) => setMethodIds(e.target.checked
                    ? [...methodIds, m.id] : methodIds.filter((x) => x !== m.id))} />
                <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{methodLabel(m)}</span>
                  <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                    {m.accountTitle} · ••••{m.accountNumber.replace(/\s/g, "").slice(-4)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
        <Field label="Terms (optional)">
          <textarea {...FIELDS.createAd.terms} className="input" aria-label="Ad terms" rows={2} value={terms}
            onChange={(e) => setTerms(e.target.value)}
            placeholder="e.g. Payment within 15 minutes, same-name account only." />
        </Field>
        {needDeposit && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
            <span className="flex-1">
              Deposit USDT first: this ad needs {total || 0} USDT but you have{" "}
              {fmtUsdt(home.usdt.availableMicro)} available.
            </span>
            <button type="button" className="btn-primary !min-h-9 !px-3 text-sm"
              aria-label="Deposit USDT now" onClick={onDeposit}>Deposit USDT</button>
          </div>
        )}
        <button type="button" className="btn-primary w-full"
          disabled={save.isPending || !(Number(price) > 0) || methodIds.length === 0
            || (!edit && !(Number(total) > 0))}
          onClick={() => { setErr(""); save.mutate(); }}>
          {save.isPending ? "Saving…" : edit ? "Save ad" : "Publish ad"}
        </button>
      </div>
    </Modal>
  );
}

function PlaceOrderModal({ token, home, ad, onClose, onAddMethod, onPlaced }: {
  token: string; home: Home; ad: Ad;
  onClose: () => void; onAddMethod: () => void; onPlaced: (orderId: number) => void;
}) {
  const buying = ad.side === "sell";
  const [pkrAmt, setPkrAmt] = useState(String(Math.max(ad.minPaisa / 100, 1000)));
  const [methodId, setMethodId] = useState<number>(
    buying ? (ad.paymentMethods[0]?.id ?? 0) : (home.paymentMethods[0]?.id ?? 0));
  const [err, setErr] = useState("");
  const pricePkr = ad.pricePaisa / 100;
  const usdtAmt = Number(pkrAmt) > 0 ? Number(pkrAmt) / pricePkr : 0;
  const place = useMutation({
    mutationFn: () => api.placeOrder({
      token, adId: ad.id, amountMicro: toMicro(usdtAmt), paymentMethodId: methodId,
    }),
    onSuccess: (r) => onPlaced(r.order.id),
    onError: (e) => setErr(errText(e)),
  });
  const overLimits = Number(pkrAmt) * 100 < ad.minPaisa || Number(pkrAmt) * 100 > ad.maxPaisa;
  const overAvail = toMicro(usdtAmt) > ad.remainingMicro;
  const myBalanceShort = !buying && toMicro(usdtAmt) > home.usdt.availableMicro;
  return (
    <Modal title={buying ? `Buy USDT from ${ad.makerName}` : `Sell USDT to ${ad.makerName}`}
      onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} />
        <div className="flex items-center gap-3">
          <Avatar name={ad.makerName} size={46} />
          <div>
            <TraderLine ad={ad} />
            <p className="num font-extrabold">
              PKR {pricePkr.toLocaleString("en-PK", { minimumFractionDigits: 2 })} / USDT
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (PKR)" hint={`Limits ${fmtPKR(ad.minPaisa)} – ${fmtPKR(ad.maxPaisa)}`}>
            <input className="input num" aria-label="Order amount PKR" inputMode="decimal"
              value={pkrAmt} onChange={(e) => setPkrAmt(e.target.value)} />
          </Field>
          <Field label="You receive / sell (USDT)" hint={`Available ${fmtUsdt(ad.remainingMicro)}`}>
            <input className="input num" aria-label="Order amount USDT" inputMode="decimal"
              value={usdtAmt ? usdtAmt.toFixed(6) : ""}
              onChange={(e) => setPkrAmt(String(Number(e.target.value || 0) * pricePkr))} />
          </Field>
        </div>
        {overLimits && Number(pkrAmt) > 0 && (
          <ErrorNote text={`This ad accepts ${fmtPKR(ad.minPaisa)} to ${fmtPKR(ad.maxPaisa)} per order.`} />
        )}
        {overAvail && <ErrorNote text={`Only ${fmtUsdt(ad.remainingMicro)} is left on this ad.`} />}
        {myBalanceShort && (
          <ErrorNote text={`You have ${fmtUsdt(home.usdt.availableMicro)} available. Deposit USDT first, or sell a smaller amount.`} />
        )}
        <div>
          <p className="mb-1.5 text-sm font-semibold">
            {buying ? "Pay the seller via" : "Buyer pays into your"}
          </p>
          {buying ? (
            <div className="space-y-2">
              {ad.paymentMethods.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-2xl p-3"
                  style={{ background: "var(--surface2)" }}>
                  <input type="radio" name="pay-method" className="h-5 w-5"
                    aria-label={`Pay via ${methodLabel(m)}`}
                    checked={methodId === m.id} onChange={() => setMethodId(m.id)} />
                  <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} />
                  <span className="font-bold">{methodLabel(m)}</span>
                  <span className="num text-sm" style={{ color: "var(--dim)" }}>{m.masked}</span>
                </label>
              ))}
              <p className="text-xs" style={{ color: "var(--dim)" }}>
                Full account details appear inside the order after you place it.
              </p>
            </div>
          ) : home.paymentMethods.length === 0 ? (
            <div className="space-y-2">
              <p className="rounded-xl px-3 py-2 text-sm font-semibold"
                style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
                Add your local bank/wallet account so the buyer can pay you PKR.
              </p>
              <button type="button" className="btn-primary w-full" onClick={onAddMethod}>
                Add payment method
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {home.paymentMethods.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-2xl p-3"
                  style={{ background: "var(--surface2)" }}>
                  <input type="radio" name="pay-method" className="h-5 w-5"
                    aria-label={`Receive via ${methodLabel(m)}`}
                    checked={methodId === m.id} onChange={() => setMethodId(m.id)} />
                  <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{methodLabel(m)}</span>
                    <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                      {m.accountTitle} · {m.accountNumber}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        <p className="flex items-start gap-2 text-sm" style={{ color: "var(--dim)" }}>
          <ShieldCheck size={16} className="mt-0.5 shrink-0" style={{ color: "var(--accent2)" }} />
          {buying
            ? "The seller's USDT is locked in escrow the moment you place the order. Pay PKR within 30 minutes, mark paid with your payment reference, and the seller releases USDT after checking their account."
            : "Your USDT is locked in escrow when you place the order. The buyer pays PKR to your account; only confirm receipt after the money is in your account."}
        </p>
        <button type="button" className="btn-primary w-full"
          disabled={place.isPending || overLimits || overAvail || myBalanceShort
            || !(usdtAmt > 0) || !methodId}
          onClick={() => { setErr(""); place.mutate(); }}>
          {place.isPending ? "Placing order…"
            : buying ? `Buy ${usdtAmt.toFixed(4)} USDT for ${fmtPKR(Math.round(Number(pkrAmt) * 100))}`
            : `Sell ${usdtAmt.toFixed(4)} USDT for ${fmtPKR(Math.round(Number(pkrAmt) * 100))}`}
        </button>
      </div>
    </Modal>
  );
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(expiresAt).getTime() - now);
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
  return (
    <span className="num inline-flex items-center gap-1 font-extrabold"
      style={{ color: left < 5 * 60000 ? "var(--error)" : "var(--warning)" }}>
      <Timer size={15} /> {mm}:{String(ss).padStart(2, "0")} left to pay
    </span>
  );
}

export function OrderModal({ token, me, orderId, onClose }: {
  token: string; me: Me; orderId: number; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [payRef, setPayRef] = useState("");
  const [pin, setPin] = useState("");
  const [pinSetup, setPinSetup] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [chat, setChat] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const q = useQuery({
    queryKey: ["p2p-order", token, orderId],
    queryFn: () => api.orderDetail({ token, orderId }),
    refetchInterval: 6_000,
    retry: false,
  });
  const act = useMutation({
    mutationFn: (a: "mark_paid" | "confirm_receipt" | "cancel" | "dispute") =>
      api.orderAction({
        token, orderId, action: a,
        payReference: payRef, reason,
        pin: a === "confirm_receipt" ? pin : undefined,
      }),
    onSuccess: (r, a) => {
      if (a === "confirm_receipt") {
        const ord = q.data?.order;
        showPaymentSuccess({
          amount: ord ? fmtUsdt(ord.amountMicro) : undefined,
          detail: "Escrow released — USDT sent to the buyer",
          reference: ord?.ref,
        });
      }
      setMsg(r.message); setErr(""); setDisputeOpen(false);
      qc.invalidateQueries({ queryKey: ["p2p-order"] });
      invalidateP2p(qc);
    },
    onError: (e) => setErr(errText(e)),
  });
  const sendChat = useMutation({
    mutationFn: () => api.sendOrderMessage({ token, orderId, body: chat.trim() }),
    onSuccess: () => {
      setChat("");
      qc.invalidateQueries({ queryKey: ["p2p-order"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  const rate = useMutation({
    mutationFn: (rating: number) => api.rateOrder({ token, orderId, rating }),
    onSuccess: () => {
      setMsg("Thanks — rating saved.");
      qc.invalidateQueries({ queryKey: ["p2p-order"] });
      invalidateP2p(qc);
    },
    onError: (e) => setErr(errText(e)),
  });

  const o: Order | undefined = q.data?.order;
  const prevStatus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!o) return;
    if (prevStatus.current && prevStatus.current !== "completed"
      && o.status === "completed" && o.isBuyer) {
      showPaymentSuccess({
        amount: fmtUsdt(o.amountMicro),
        detail: "Seller released escrow — USDT received in your wallet",
        reference: o.ref,
      });
    }
    prevStatus.current = o.status;
  }, [o]);
  const steps = ["pending_payment", "paid", "completed"];
  const stepIdx = o ? steps.indexOf(o.status) : -1;
  const myRating = o ? (o.isBuyer ? o.buyerRating : o.sellerRating) : null;

  return (
    <Modal title={o ? `Order ${o.ref}` : "P2P order"} onClose={onClose}>
      {q.isPending && <Empty text="Loading order…" />}
      {q.error && <ErrorNote text={errText(q.error)} />}
      {o && (
        <div className="space-y-4 text-sm">
          <ErrorNote text={err} /><OkNote text={msg} />
          <div className="flex items-center gap-3">
            <TokenIcon tokenKey="ethereum:USDT" size={48} />
            <div className="flex-1">
              <p className="text-base font-extrabold">
                {o.isBuyer ? "Buying" : "Selling"} {fmtUsdt(o.amountMicro)}
              </p>
              <p style={{ color: "var(--dim)" }}>
                {o.isBuyer ? `Seller: ${o.sellerName}` : `Buyer: ${o.buyerName}`} ·{" "}
                PKR {(o.pricePaisa / 100).toLocaleString("en-PK", { minimumFractionDigits: 2 })}/USDT
              </p>
            </div>
            <span className="num text-lg font-extrabold">{fmtPKR(o.totalPaisa)}</span>
          </div>

          {stepIdx >= 0 && (
            <div className="flex items-center gap-1" aria-label={`Order status ${o.status}`}>
              {["Pay PKR", "Seller confirms", "USDT released"].map((label, i) => (
                <span key={label} className="flex flex-1 items-center gap-1">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                    style={{ background: i <= stepIdx ? "var(--success)" : "var(--dim)" }}>
                    {i + 1}
                  </span>
                  <span className="text-xs font-bold" style={{ color: i <= stepIdx ? "var(--text)" : "var(--dim)" }}>
                    {label}
                  </span>
                  {i < 2 && <span className="h-0.5 flex-1 rounded" style={{ background: "var(--border)" }} />}
                </span>
              ))}
            </div>
          )}
          {["pending_payment", "paid"].includes(o.status) && (
            <p className="flex items-start gap-2 rounded-xl px-3 py-2.5 font-bold"
              style={{ color: "var(--accent)", background: "color-mix(in srgb, var(--accent) 10%, transparent)" }}>
              <ShieldCheck size={17} className="mt-0.5 shrink-0" />
              {fmtUsdt(o.amountMicro)} is locked in SecureWallet escrow.
              {o.isBuyer
                ? " Pay PKR to the seller below, mark paid, and the USDT is released into your account."
                : " When the buyer pays PKR into your account and you confirm, the USDT is released to the buyer."}
            </p>
          )}
          {o.status === "pending_payment" && <Countdown expiresAt={o.expiresAt} />}
          {o.status === "disputed" && (
            <p className="rounded-xl px-3 py-2 font-semibold"
              style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
              Dispute with admin — escrow stays locked until decided.
              {o.disputeReason ? ` Reason: ${o.disputeReason}` : ""}
            </p>
          )}
          {(o.status === "cancelled" || o.status === "refunded") && (
            <p className="rounded-xl px-3 py-2 font-semibold"
              style={{ color: "var(--dim)", background: "var(--surface2)" }}>
              This order {o.status}. Escrow was returned to the seller; no USDT moved.
            </p>
          )}
          {o.status === "completed" && (
            <p className="rounded-xl px-3 py-2 font-semibold"
              style={{ color: "var(--success)", background: "color-mix(in srgb, var(--success) 12%, transparent)" }}>
              Completed — {fmtUsdt(o.amountMicro)} released from escrow to the buyer.
            </p>
          )}

          {/* Payment details */}
          <div className="rounded-2xl p-4" style={{ background: "var(--surface2)" }}>
            <p className="mb-2 flex items-center gap-2 font-extrabold">
              <PayMethodIcon type={o.paymentMethod.type} bankKey={o.paymentMethod.bankKey} bankName={o.paymentMethod.bankName} size={28} />
              {o.isBuyer ? "Pay PKR to the seller" : "Buyer pays PKR into"}
            </p>
            {[
              ["Method", methodLabel(o.paymentMethod)],
              ["Account title", o.paymentMethod.accountTitle],
              ["Account / IBAN / number", o.paymentMethod.accountNumber],
              ["Exact amount", fmtPKR(o.totalPaisa)],
              ...(o.payReference ? [["Payment reference", o.payReference] as [string, string]] : []),
            ].map(([k, v]) => (
              <p key={k} className="flex items-center justify-between gap-3 py-0.5">
                <span style={{ color: "var(--dim)" }}>{k}</span>
                <span className="flex items-center gap-1.5">
                  <b className="num break-all text-right">{v}</b>
                  <CopyBtn value={v ?? ""} label={`Copy ${k}`} />
                </span>
              </p>
            ))}
            <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold" style={{ color: "var(--warning)" }}>
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              {o.isBuyer
                ? "Pay only to this exact name and account. Anyone asking you to pay elsewhere in chat is a scammer."
                : "Never confirm receipt before checking the money is in your own account — a screenshot is not proof."}
            </p>
          </div>

          {/* Actions */}
          {o.isBuyer && o.status === "pending_payment" && (
            <div className="space-y-3">
              <Field label="Your payment reference (local bank/wallet transaction ID)">
                <input {...FIELDS.orderAction.payReference} className="input num" aria-label="Payment reference" value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. FT261231123456" />
              </Field>
              <button type="button" className="btn-primary w-full"
                disabled={payRef.trim().length < 3 || act.isPending}
                onClick={() => { setErr(""); act.mutate("mark_paid"); }}>
                I have paid {fmtPKR(o.totalPaisa)}
              </button>
              <button type="button" className="btn-ghost w-full" disabled={act.isPending}
                aria-label="Cancel order" onClick={() => act.mutate("cancel")}>
                Cancel order (escrow returns to seller)
              </button>
            </div>
          )}
          {o.isBuyer && o.status === "paid" && (
            <p className="font-semibold" style={{ color: "var(--dim)" }}>
              Payment marked. The seller is checking their account and will release
              your USDT. If it takes too long, message them below or open a dispute.
            </p>
          )}
          {!o.isBuyer && o.status === "pending_payment" && (
            <p className="font-semibold" style={{ color: "var(--dim)" }}>
              Waiting for the buyer to pay {fmtPKR(o.totalPaisa)} into your account
              and mark it paid. Your {fmtUsdt(o.amountMicro)} is locked in escrow.
            </p>
          )}
          {!o.isBuyer && o.status === "paid" && (
            <div className="space-y-3">
              <p className="font-semibold">
                Buyer marked paid (ref <span className="num">{o.payReference}</span>).
                Check your {methodLabel(o.paymentMethod)} account now — release only
                if {fmtPKR(o.totalPaisa)} is really there.
              </p>
              {me.user.hasPin ? (
                <>
                  <Field label="Transaction PIN to release escrow">
                    <input className="input num text-center text-lg tracking-[0.35em]"
                      aria-label="Transaction PIN" type="password" inputMode="numeric"
                      value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="••••" />
                  </Field>
                  <button type="button" className="btn-primary w-full"
                    disabled={pin.length < 4 || act.isPending}
                    onClick={() => { setErr(""); act.mutate("confirm_receipt"); }}>
                    I received PKR — release {fmtUsdt(o.amountMicro)}
                  </button>
                </>
              ) : (
                <button type="button" className="btn-primary w-full"
                  aria-label="Set PIN to release escrow" onClick={() => setPinSetup(true)}>
                  Set transaction PIN to release escrow
                </button>
              )}
            </div>
          )}
          {pinSetup && (
            <Modal title="Set transaction PIN" onClose={() => setPinSetup(false)}>
              <SetPinInline token={token} onDone={() => setPinSetup(false)}
                onCancel={() => setPinSetup(false)} />
            </Modal>
          )}
          {["pending_payment", "paid"].includes(o.status) && (
            disputeOpen ? (
              <div className="space-y-2">
                <Field label="What went wrong? (admin reads this + the chat)">
                  <textarea {...FIELDS.orderAction.reason} className="input" aria-label="Dispute reason" rows={3}
                    value={reason} onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Paid at 9:40pm, ref FT123, seller not releasing." />
                </Field>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary flex-1"
                    disabled={reason.trim().length < 5 || act.isPending}
                    onClick={() => act.mutate("dispute")}>
                    Open dispute
                  </button>
                  <button type="button" className="btn-ghost flex-1"
                    onClick={() => setDisputeOpen(false)}>Back</button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn-ghost w-full"
                style={{ color: "var(--warning)" }} aria-label="Open dispute / appeal"
                onClick={() => setDisputeOpen(true)}>
                Problem? Open dispute / appeal to admin
              </button>
            )
          )}
          {o.status === "completed" && (
            <div className="flex items-center gap-2">
              <span className="font-bold">Rate {o.isBuyer ? o.sellerName : o.buyerName}:</span>
              {[1, 2, 3, 4, 5].map((r) => (
                <button key={r} type="button" aria-label={`Rate ${r} stars`}
                  disabled={rate.isPending} onClick={() => rate.mutate(r)}
                  className="p-1">
                  <Star size={24} style={{
                    color: myRating != null && r <= myRating ? "var(--warning)" : "var(--dim)",
                    fill: myRating != null && r <= myRating ? "var(--warning)" : "none",
                  }} />
                </button>
              ))}
            </div>
          )}

          {/* Chat */}
          <div>
            <p className="mb-2 flex items-center gap-1.5 font-extrabold">
              <MessageCircle size={16} style={{ color: "var(--accent)" }} /> Order chat
            </p>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-2xl p-3"
              style={{ background: "var(--surface2)" }}>
              {(q.data?.messages.length ?? 0) === 0 && (
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  No messages yet. Keep all communication here — never move to
                  WhatsApp or share OTPs/PINs.
                </p>
              )}
              {q.data?.messages.map((m) => (
                <div key={m.id} className={m.mine ? "text-right" : "text-left"}>
                  <span className="inline-block max-w-[85%] rounded-2xl px-3 py-2 text-left"
                    style={{
                      background: m.mine ? "var(--accent)" : "var(--surface)",
                      color: m.mine ? "#fff" : "var(--text)",
                    }}>
                    <span className="block text-xs font-bold opacity-75">
                      {m.mine ? "You" : m.senderName} · {fmtDate(m.createdAt)}
                    </span>
                    <span className="break-words">{m.body}</span>
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input {...FIELDS.sendOrderMessage.body} className="input flex-1" aria-label="Chat message" value={chat}
                onChange={(e) => setChat(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && chat.trim()) sendChat.mutate(); }}
                placeholder="Message your counterparty…" />
              <button type="button" className="btn-primary"
                disabled={!chat.trim() || sendChat.isPending}
                aria-label="Send chat message" onClick={() => sendChat.mutate()}>
                Send
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

const NETWORKS_USDT = [
  { key: "tron", label: "TRON (TRC20)", sub: "Lowest fees — most used in Pakistan", iconKey: "tron" },
  { key: "bsc", label: "BNB Smart Chain (BEP20)", sub: "Fast, low fee", iconKey: "bsc" },
  { key: "ethereum", label: "Ethereum (ERC20)", sub: "Higher network fee", iconKey: "ethereum" },
] as const;

function DepositModal({ token, home, onClose, onDone }: {
  token: string; home: Home; onClose: () => void; onDone: (m: string) => void;
}) {
  const [network, setNetwork] = useState<"tron" | "ethereum" | "bsc">("tron");
  const [amount, setAmount] = useState("");
  const [txHash, setTxHash] = useState("");
  const [err, setErr] = useState("");
  const address = home.depositAddresses[network];
  const submit = useMutation({
    mutationFn: () => api.usdtDepositRequest({
      token, amountMicro: toMicro(Number(amount)), network, txHash: txHash.trim(),
    }),
    onSuccess: (r) => onDone(r.message),
    onError: (e) => setErr(errText(e)),
  });
  return (
    <Modal title="Deposit USDT" onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} />
        <Field label="Network">
          <IconSelect label="Deposit network" value={network} searchable={false}
            options={NETWORKS_USDT.map((n) => ({
              value: n.key, label: n.label, sub: n.sub,
              icon: <NetworkIcon networkKey={n.iconKey} size={32} />,
            }))}
            onChange={(v) => setNetwork(v as typeof network)} />
        </Field>
        {address ? (
          <div className="text-center">
            <QrView value={address} size={190} />
            <p className="mt-2 text-sm font-bold">
              Send USDT on {NETWORKS_USDT.find((n) => n.key === network)?.label} only to:
            </p>
            <p className="num break-all rounded-xl p-3 text-sm font-bold"
              style={{ background: "var(--surface2)" }}>{address}</p>
            <div className="mt-2"><CopyBtn value={address} label="Copy deposit address" /></div>
            <p className="mt-2 flex items-start justify-center gap-1.5 text-xs font-semibold"
              style={{ color: "var(--warning)" }}>
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              Wrong network = lost funds. Send a small test amount first if unsure.
            </p>
          </div>
        ) : (
          <p className="rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
            The admin has not set the {network.toUpperCase()} deposit address yet
            (set by the platform operator). Do not send USDT
            anywhere until the official address appears here.
          </p>
        )}
        <Field label="Amount sent (USDT)">
          <input className="input num" aria-label="Deposit amount USDT" inputMode="decimal"
            value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100" />
        </Field>
        <Field label="Transaction hash (from your sending wallet/explorer)">
          <input {...FIELDS.usdtDepositRequest.txHash} className="input num" aria-label="Transaction hash" value={txHash}
            onChange={(e) => setTxHash(e.target.value)} placeholder="Paste tx hash after sending" />
        </Field>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          After sending, submit the hash. The admin verifies it on the blockchain
          explorer and credits your balance — usually the same day. Nothing is
          credited from this screen alone.
        </p>
        <button type="button" className="btn-primary w-full"
          disabled={submit.isPending || !(Number(amount) > 0) || txHash.trim().length < 20}
          onClick={() => { setErr(""); submit.mutate(); }}>
          {submit.isPending ? "Submitting…" : "Submit deposit for verification"}
        </button>
      </div>
    </Modal>
  );
}

function WithdrawModal({ token, me, home, onClose, onDone }: {
  token: string; me: Me; home: Home; onClose: () => void; onDone: (m: string) => void;
}) {
  const [network, setNetwork] = useState<"tron" | "ethereum" | "bsc">("tron");
  const [amount, setAmount] = useState("");
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState("");
  const [pinSetup, setPinSetup] = useState(false);
  const [err, setErr] = useState("");
  const submit = useMutation({
    mutationFn: () => api.usdtWithdrawRequest({
      token, amountMicro: toMicro(Number(amount)), network,
      address: address.trim(), pin,
    }),
    onSuccess: (r) => onDone(r.message),
    onError: (e) => setErr(errText(e)),
  });
  const over = toMicro(Number(amount || 0)) > home.usdt.availableMicro;
  return (
    <Modal title="Withdraw USDT" onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} />
        <p className="num text-sm" style={{ color: "var(--dim)" }}>
          Available: <b style={{ color: "var(--text)" }}>{fmtUsdt(home.usdt.availableMicro)}</b>
        </p>
        <Field label="Network">
          <IconSelect label="Withdrawal network" value={network} searchable={false}
            options={NETWORKS_USDT.map((n) => ({
              value: n.key, label: n.label, sub: n.sub,
              icon: <NetworkIcon networkKey={n.iconKey} size={32} />,
            }))}
            onChange={(v) => setNetwork(v as typeof network)} />
        </Field>
        <Field label="Your USDT address on this network">
          <input {...FIELDS.usdtWithdrawRequest.address} className="input num" aria-label="Withdrawal address" value={address}
            onChange={(e) => setAddress(e.target.value)} placeholder="Paste your wallet address" />
        </Field>
        <Field label="Amount (USDT)">
          <input className="input num" aria-label="Withdrawal amount USDT" inputMode="decimal"
            value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        {over && Number(amount) > 0 && (
          <ErrorNote text={`Insufficient USDT: you have ${fmtUsdt(home.usdt.availableMicro)} available.`} />
        )}
        {me.user.hasPin ? (
          <Field label="Transaction PIN">
            <input className="input num text-center text-lg tracking-[0.35em]"
              aria-label="Transaction PIN" type="password" inputMode="numeric" value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••" />
          </Field>
        ) : (
          <button type="button" className="btn-ghost w-full" aria-label="Set transaction PIN"
            onClick={() => setPinSetup(true)}>
            Set transaction PIN to continue
          </button>
        )}
        {pinSetup && (
          <Modal title="Set transaction PIN" onClose={() => setPinSetup(false)}>
            <SetPinInline token={token} onDone={() => setPinSetup(false)}
              onCancel={() => setPinSetup(false)} />
          </Modal>
        )}
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          The amount is held in escrow while the admin sends it on-chain to your
          address. Double-check the address and network — blockchain transfers
          cannot be reversed.
        </p>
        <button type="button" className="btn-primary w-full"
          disabled={submit.isPending || over || !(Number(amount) > 0)
            || address.trim().length < 20 || pin.length < 4}
          onClick={() => { setErr(""); submit.mutate(); }}>
          {submit.isPending ? "Submitting…" : "Request withdrawal"}
        </button>
      </div>
    </Modal>
  );
}

function PaymentMethodsModal({ token, methods, country, onClose }: {
  token: string; methods: PayMethod[]; country: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const countryEntry = countryByCode(country);
  const [editing, setEditing] = useState<PayMethod | null>(null);
  const [bankKey, setBankKey] = useState(countryEntry.banks[0]?.key ?? "");
  const [customBank, setCustomBank] = useState("");
  const [title, setTitle] = useState("");
  const [number, setNumber] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const selected = countryEntry.banks.find((x) => x.key === bankKey);
  const reset = () => {
    setEditing(null); setBankKey(countryEntry.banks[0]?.key ?? "");
    setCustomBank(""); setTitle(""); setNumber("");
  };
  const save = useMutation({
    mutationFn: () => api.savePaymentMethod({
      token, id: editing?.id,
      type: bankKey === "__other" ? "bank" as const
        : selected?.key === "jazzcash" ? "jazzcash" as const
        : selected?.key === "easypaisa" ? "easypaisa" as const
        : selected?.kind === "wallet" ? "wallet" as const : "bank" as const,
      bankName: bankKey === "__other" ? customBank.trim() : selected?.name ?? "",
      bankKey: bankKey === "__other" ? "" : bankKey,
      accountTitle: title, accountNumber: number,
    }),
    onSuccess: () => {
      setMsg(editing ? "Payment method updated." : "Payment method added — it can now be selected on your ads.");
      setErr(""); reset(); invalidateP2p(qc);
    },
    onError: (e) => setErr(errText(e)),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deletePaymentMethod({ token, id }),
    onSuccess: () => { setMsg("Payment method removed."); setErr(""); invalidateP2p(qc); },
    onError: (e) => setErr(errText(e)),
  });
  return (
    <Modal title="Payment methods" onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} /><OkNote text={msg} />
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          {countryEntry.flag} {countryEntry.name} local banks &amp; wallets
          ({countryEntry.banks.length} listed). Your details are masked on ads
          and shown in full only to your counterparty during an active order.
          Wrong country? Change it in Profile &amp; Security.
        </p>
        <div className="space-y-2">
          {methods.length === 0 && <Empty text="No payment methods yet. Add one below." />}
          {methods.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-2xl p-3"
              style={{ background: "var(--surface2)" }}>
              <PayMethodIcon type={m.type} bankKey={m.bankKey} bankName={m.bankName} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{methodLabel(m)}</span>
                <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                  {m.accountTitle} · {m.accountNumber}
                </span>
              </span>
              <button type="button" className="btn-ghost !min-h-9 !px-2.5" aria-label={`Edit ${methodLabel(m)}`}
                onClick={() => {
                  setEditing(m);
                  setBankKey(m.bankKey && countryEntry.banks.some((x) => x.key === m.bankKey)
                    ? m.bankKey : "__other");
                  setCustomBank(m.bankKey ? "" : m.bankName);
                  setTitle(m.accountTitle); setNumber(m.accountNumber);
                }}>
                <Pencil size={15} />
              </button>
              <button type="button" className="btn-ghost !min-h-9 !px-2.5"
                style={{ color: "var(--error)" }} aria-label={`Delete ${methodLabel(m)}`}
                onClick={() => del.mutate(m.id)}>
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
        <div className="space-y-3 rounded-2xl border border-dashed p-4"
          style={{ borderColor: "var(--border)" }}>
          <p className="font-extrabold">{editing ? "Edit payment method" : "Add payment method"}</p>
          <Field label={`${countryEntry.flag} ${countryEntry.name} bank / wallet`}>
            <IconSelect label="Select your local bank or wallet" value={bankKey}
              options={[
                ...countryEntry.banks.map((x) => ({
                  value: x.key,
                  label: x.name,
                  sub: x.kind === "wallet" ? "Mobile wallet" : "Bank account",
                  keywords: x.short,
                  icon: <BankLogo bankKey={x.key} bankName={x.name} size={34} />,
                })),
                {
                  value: "__other", label: "Other local bank",
                  sub: "Type the bank name yourself",
                  icon: <PayMethodIcon type="bank" size={34} />,
                },
              ]}
              onChange={setBankKey} />
          </Field>
          {bankKey === "__other" && (
            <Field label="Bank name">
              <input {...FIELDS.savePaymentMethod.bankName} className="input" aria-label="Other bank name" value={customBank}
                onChange={(e) => setCustomBank(e.target.value)} placeholder="Your bank's full name" />
            </Field>
          )}
          <Field label="Account title (exact name on account)">
            <input {...FIELDS.savePaymentMethod.accountTitle} className="input" aria-label="Account title" value={title}
              onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Muhammad Ali" />
          </Field>
          <Field label={selected?.kind === "wallet" ? "Mobile wallet number" : "IBAN / account number"}>
            <input {...FIELDS.savePaymentMethod.accountNumber} className="input num" aria-label="Account number" value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder={selected?.kind === "wallet"
                ? `${countryEntry.dial} 300 1234567`
                : countryEntry.code === "PK" ? "PK00XXXX0000000000000000" : "Account number / IBAN"} />
          </Field>
          <div className="flex gap-2">
            <button type="button" className="btn-primary flex-1"
              disabled={save.isPending || title.trim().length < 2 || number.trim().length < 5
                || (bankKey === "__other" && !customBank.trim())}
              onClick={() => { setErr(""); save.mutate(); }}>
              {save.isPending ? "Saving…" : editing ? "Save changes" : "Add payment method"}
            </button>
            {editing && (
              <button type="button" className="btn-ghost" onClick={reset}>Cancel edit</button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Admin P2P ----------------
export function AdminP2P({ token }: { token: string }) {
  const qc = useQueryClient();
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [openOrder, setOpenOrder] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["admin-p2p", token],
    queryFn: () => api.adminP2p({ token }),
    refetchInterval: 20_000,
    retry: false,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-p2p"] });
    invalidateP2p(qc);
  };
  const resolve = useMutation({
    mutationFn: (a: { orderId: number; decision: "release" | "refund" }) =>
      api.adminResolveOrder({
        token, orderId: a.orderId, decision: a.decision,
        reason: reasons[a.orderId] ?? "",
      }),
    onSuccess: (r) => { setMsg(`Order ${r.status}.`); setErr(""); refresh(); },
    onError: (e) => setErr(errText(e)),
  });
  const decide = useMutation({
    mutationFn: (a: { requestId: number; approve: boolean }) =>
      api.adminDecideUsdt({
        token, requestId: a.requestId, approve: a.approve,
        note: reasons[-a.requestId] ?? "",
      }),
    onSuccess: (r) => { setMsg(`Request ${r.status}.`); setErr(""); refresh(); },
    onError: (e) => setErr(errText(e)),
  });
  const adStatus = useMutation({
    mutationFn: (a: { id: number; status: "active" | "paused" | "closed" }) =>
      api.adminSetAdStatus({ token, ...a }),
    onSuccess: refresh,
    onError: (e) => setErr(errText(e)),
  });
  if (q.isPending) return <Empty text="Loading P2P admin…" />;
  if (!q.data) return <ErrorNote text={errText(q.error)} />;
  const d = q.data;
  const explorer: Record<string, string> = {
    tron: "https://tronscan.org/#/transaction/",
    ethereum: "https://etherscan.io/tx/",
    bsc: "https://bscscan.com/tx/",
  };
  return (
    <div className="space-y-4">
      <ErrorNote text={err} /><OkNote text={msg} />
      <Card>
        <SectionTitle>USDT deposit / withdrawal requests</SectionTitle>
        <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
          Verify deposits on the explorer before approving — approval credits the
          user's real P2P balance. For withdrawals, send on-chain first, then approve.
        </p>
        <div className="space-y-2">
          {d.usdtRequests.length === 0 && <Empty text="No USDT requests yet." />}
          {d.usdtRequests.map((r) => (
            <div key={r.id} className="rounded-2xl p-3" style={{ background: "var(--surface2)" }}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="capitalize">{r.kind} · {fmtUsdt(r.amountMicro)}</b>
                <span className="text-sm" style={{ color: "var(--dim)" }}>
                  {r.userLabel} · {r.network} · {fmtDate(r.createdAt)}
                </span>
                <span className="ml-auto"><StatusPill status={r.status} /></span>
              </div>
              <p className="num mt-1 break-all text-sm" style={{ color: "var(--dim)" }}>
                {r.txHash || r.address}
                {r.txHash && explorer[r.network] && (
                  <>
                    {" · "}
                    <a className="font-bold" style={{ color: "var(--accent)" }}
                      href={`${explorer[r.network]}${r.txHash}`} target="_blank" rel="noreferrer">
                      Verify on explorer
                    </a>
                  </>
                )}
              </p>
              {r.status === "pending" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input {...FIELDS.adminDecideUsdt.note} className="input !min-h-10 flex-1" aria-label={`Note for request ${r.id}`}
                    placeholder="Note (optional)" value={reasons[-r.id] ?? ""}
                    onChange={(e) => setReasons({ ...reasons, [-r.id]: e.target.value })} />
                  <button type="button" className="btn-primary !min-h-10"
                    aria-label={`Approve request ${r.id}`} disabled={decide.isPending}
                    onClick={() => decide.mutate({ requestId: r.id, approve: true })}>
                    Approve
                  </button>
                  <button type="button" className="btn-ghost !min-h-10"
                    style={{ color: "var(--error)" }} aria-label={`Reject request ${r.id}`}
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ requestId: r.id, approve: false })}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle>P2P orders & disputes</SectionTitle>
        <div className="space-y-2">
          {d.orders.length === 0 && <Empty text="No P2P orders yet." />}
          {d.orders.map((o) => (
            <div key={o.id} className="rounded-2xl p-3"
              style={{
                background: o.status === "disputed"
                  ? "color-mix(in srgb, var(--warning) 12%, transparent)" : "var(--surface2)",
              }}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="num">{o.ref}</b>
                <span className="num font-bold">{fmtUsdt(o.amountMicro)} · {fmtPKR(o.totalPaisa)}</span>
                <StatusPill status={o.status === "pending_payment" ? "pending"
                  : o.status === "paid" ? "processing"
                  : o.status === "completed" ? "confirmed"
                  : o.status === "disputed" ? "pending_confirmation" : "rejected"} />
                <span className="text-sm" style={{ color: "var(--dim)" }}>
                  Buyer {o.buyerLabel} · Seller {o.sellerLabel}
                </span>
                <button type="button" className="btn-ghost ml-auto !min-h-9 !px-3 text-sm"
                  aria-label={`View order ${o.ref} and chat`}
                  onClick={() => setOpenOrder(o.id)}>
                  View + chat
                </button>
              </div>
              {o.disputeReason && (
                <p className="mt-1 text-sm font-semibold" style={{ color: "var(--warning)" }}>
                  Dispute: {o.disputeReason}
                </p>
              )}
              {o.payReference && (
                <p className="num mt-0.5 text-sm" style={{ color: "var(--dim)" }}>
                  Payment ref: {o.payReference}
                </p>
              )}
              {["disputed", "paid", "pending_payment"].includes(o.status) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input {...FIELDS.adminResolveOrder.reason} className="input !min-h-10 flex-1" aria-label={`Decision reason for ${o.ref}`}
                    placeholder="Decision reason (required, audited)"
                    value={reasons[o.id] ?? ""}
                    onChange={(e) => setReasons({ ...reasons, [o.id]: e.target.value })} />
                  <button type="button" className="btn-primary !min-h-10"
                    aria-label={`Release escrow to buyer ${o.ref}`}
                    disabled={resolve.isPending || (reasons[o.id] ?? "").trim().length < 3}
                    onClick={() => resolve.mutate({ orderId: o.id, decision: "release" })}>
                    Release to buyer
                  </button>
                  <button type="button" className="btn-ghost !min-h-10"
                    aria-label={`Refund escrow to seller ${o.ref}`}
                    disabled={resolve.isPending || (reasons[o.id] ?? "").trim().length < 3}
                    onClick={() => resolve.mutate({ orderId: o.id, decision: "refund" })}>
                    Refund seller
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle>Ad moderation</SectionTitle>
        <div className="space-y-2">
          {d.ads.length === 0 && <Empty text="No ads yet." />}
          {d.ads.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-2xl p-3"
              style={{ background: "var(--surface2)" }}>
              <Avatar name={a.makerName} size={36} />
              <span className="min-w-0 flex-1">
                <b className="capitalize">{a.side} USDT</b>{" "}
                <span className="num">PKR {(a.pricePaisa / 100).toFixed(2)}</span>
                <span className="block text-sm" style={{ color: "var(--dim)" }}>
                  {a.makerName} (@{a.makerUsername}) · remaining {fmtUsdt(a.remainingMicro)} · {a.status}
                </span>
              </span>
              {a.status === "active" ? (
                <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                  aria-label={`Pause ad ${a.id}`}
                  onClick={() => adStatus.mutate({ id: a.id, status: "paused" })}>Pause</button>
              ) : a.status === "paused" ? (
                <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                  aria-label={`Activate ad ${a.id}`}
                  onClick={() => adStatus.mutate({ id: a.id, status: "active" })}>Activate</button>
              ) : null}
              {a.status !== "closed" && (
                <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                  style={{ color: "var(--error)" }} aria-label={`Close ad ${a.id}`}
                  onClick={() => adStatus.mutate({ id: a.id, status: "closed" })}>Close</button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {openOrder != null && (
        <AdminOrderView token={token} orderId={openOrder}
          onClose={() => setOpenOrder(null)} />
      )}
    </div>
  );
}

function AdminOrderView({ token, orderId, onClose }: {
  token: string; orderId: number; onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ["p2p-order-admin", token, orderId],
    queryFn: () => api.orderDetail({ token, orderId }),
    retry: false,
  });
  const o = q.data?.order;
  return (
    <Modal title={o ? `Order ${o.ref} (admin view)` : "Order"} onClose={onClose}>
      {q.isPending && <Empty text="Loading order…" />}
      {q.error && <ErrorNote text={errText(q.error)} />}
      {o && (
        <div className="space-y-3 text-sm">
          {[
            ["Status", o.status.replace(/_/g, " ")],
            ["Buyer", o.buyerName], ["Seller", o.sellerName],
            ["Amount", `${fmtUsdt(o.amountMicro)} for ${fmtPKR(o.totalPaisa)}`],
            ["Payment method", `${methodLabel(o.paymentMethod)} · ${o.paymentMethod.accountTitle} · ${o.paymentMethod.accountNumber}`],
            ["Payment reference", o.payReference || "—"],
            ["Dispute reason", o.disputeReason || "—"],
            ["Created", fmtDate(o.createdAt)],
          ].map(([k, v]) => (
            <p key={k} className="flex justify-between gap-4">
              <span style={{ color: "var(--dim)" }}>{k}</span>
              <b className="num break-all text-right">{v}</b>
            </p>
          ))}
          <p className="font-extrabold">Chat</p>
          <div className="max-h-72 space-y-2 overflow-y-auto rounded-2xl p-3"
            style={{ background: "var(--surface2)" }}>
            {(q.data?.messages.length ?? 0) === 0 && (
              <p style={{ color: "var(--dim)" }}>No messages.</p>
            )}
            {q.data?.messages.map((m) => (
              <p key={m.id}>
                <b>{m.senderName}</b>{" "}
                <span style={{ color: "var(--dim)" }}>{fmtDate(m.createdAt)}</span>
                <span className="block break-words">{m.body}</span>
              </p>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
