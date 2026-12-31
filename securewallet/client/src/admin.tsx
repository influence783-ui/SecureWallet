import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban, CheckCircle2, Coins, FileClock, LayoutDashboard, Megaphone, Network, Rocket,
  ScrollText, Search, Settings2, ShieldAlert, Snowflake, Sun, Users, Wallet,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  Card, Empty, ErrorNote, Field, Modal, NetworkIcon, OkNote, SectionTitle, StatusPill,
  TokenIcon, errText, fmtDate, fmtPKR, shortAddr,
} from "./ui";
import { NETWORKS, TOKENS, networkByKey } from "../../server/src/catalog";
import { AdminP2P } from "./p2p";

type Tab = "overview" | "users" | "requests" | "transactions" | "p2p" | "networks" | "tokens" | "logs" | "settings" | "golive";

export function AdminPanel({ token }: { token: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <LayoutDashboard size={17} /> },
    { key: "users", label: "Users & Wallets", icon: <Users size={17} /> },
    { key: "requests", label: "Deposits / Withdrawals", icon: <Wallet size={17} /> },
    { key: "transactions", label: "Transactions", icon: <FileClock size={17} /> },
    { key: "p2p", label: "P2P Trading & Disputes", icon: <Users size={17} /> },
    { key: "networks", label: "Networks", icon: <Network size={17} /> },
    { key: "tokens", label: "Token Directory", icon: <Coins size={17} /> },
    { key: "logs", label: "Audit & Fraud", icon: <ScrollText size={17} /> },
    { key: "settings", label: "System Settings", icon: <Settings2 size={17} /> },
    { key: "golive", label: "Go-Live / Configuration", icon: <Rocket size={17} /> },
  ];
  return (
    <div className="rise">
      <div className="mb-4 flex flex-wrap gap-1.5 pb-1" role="tablist" aria-label="Admin sections">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className="chip inline-flex items-center gap-1.5" data-active={tab === t.key}
            onClick={() => setTab(t.key)}>
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      {tab === "overview" && <Overview token={token} go={setTab} />}
      {tab === "users" && <UsersTab token={token} />}
      {tab === "requests" && <RequestsTab token={token} />}
      {tab === "transactions" && <TxTab token={token} />}
      {tab === "p2p" && <AdminP2P token={token} />}
      {(tab === "networks" || tab === "tokens" || tab === "settings") && <SettingsTab token={token} focus={tab} />}
      {tab === "logs" && <LogsTab token={token} />}
      {tab === "golive" && <GoLiveTab token={token} />}
    </div>
  );
}

function Overview({ token, go }: { token: string; go: (t: Tab) => void }) {
  const q = useQuery({ queryKey: ["admin-overview", token], queryFn: () => api.adminOverview({ token }) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const broadcast = useMutation({
    mutationFn: () => api.adminBroadcast({ token, title, body }),
    onSuccess: (r) => { setMsg(`Announcement sent to ${r.sent} user(s).`); setTitle(""); setBody(""); },
    onError: (e) => setErr(errText(e)),
  });
  if (q.isPending) return <Empty text="Loading platform totals…" />;
  if (q.error) return <ErrorNote text={errText(q.error)} />;
  const d = q.data;
  const cards: { label: string; value: string; tab?: Tab }[] = [
    { label: "Total users", value: String(d.totalUsers), tab: "users" },
    { label: "Active users", value: String(d.activeUsers), tab: "users" },
    { label: "Suspended", value: String(d.suspendedUsers), tab: "users" },
    { label: "Frozen wallets", value: String(d.frozenWallets), tab: "users" },
    { label: "Total user balances", value: fmtPKR(d.totalBalancePaisa) },
    { label: "Treasury (ledger)", value: fmtPKR(d.treasuryPaisa) },
    { label: "Fees collected", value: fmtPKR(d.feesPaisa) },
    { label: "Fiat transactions", value: String(d.fiatTxCount), tab: "transactions" },
    { label: "Crypto transactions", value: String(d.cryptoTxCount), tab: "transactions" },
    { label: "Pending deposits", value: String(d.pendingDeposits), tab: "requests" },
    { label: "Pending withdrawals", value: String(d.pendingWithdrawals), tab: "requests" },
    { label: "Security flags (7d)", value: String(d.securityFlags), tab: "logs" },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <button key={c.label} type="button" className="card p-4 text-left"
            onClick={() => c.tab && go(c.tab)} aria-label={`${c.label}: ${c.value}`}>
            <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--dim)" }}>{c.label}</p>
            <p className="num mt-1 text-xl font-extrabold">{c.value}</p>
          </button>
        ))}
      </div>
      <Card>
        <SectionTitle right={<Megaphone size={18} style={{ color: "var(--accent)" }} />}>
          Broadcast announcement
        </SectionTitle>
        <div className="space-y-3">
          <ErrorNote text={err} /><OkNote text={msg} />
          <Field label="Title">
            <input {...FIELDS.adminBroadcast.title} className="input" aria-label="Announcement title" value={title}
              onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Message">
            <textarea {...FIELDS.adminBroadcast.body} className="input" aria-label="Announcement message" value={body}
              onChange={(e) => setBody(e.target.value)} rows={3} />
          </Field>
          <button type="button" className="btn-primary" disabled={!title.trim() || broadcast.isPending}
            onClick={() => broadcast.mutate()}>
            Send to all users
          </button>
        </div>
      </Card>
    </div>
  );
}

function UsersTab({ token }: { token: string }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState("");
  const q = useQuery({
    queryKey: ["admin-users", token, query],
    queryFn: () => api.adminUsers({ token, query }),
  });
  const act = useMutation({
    mutationFn: (a: { userId: number; action: "suspend" | "activate" | "freeze" | "unfreeze" | "credit" | "debit" | "make_admin" | "make_user" }) =>
      api.adminUserAction({
        token, userId: a.userId, action: a.action, reason,
        amountPaisa: amount ? Math.round(Number(amount) * 100) : undefined,
      }),
    onSuccess: (r) => {
      setMsg(r.message); setErr(""); setReason(""); setAmount("");
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  const user = q.data?.users.find((u) => u.id === selected);
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
        <input {...FIELDS.adminUsers.query} className="input pl-10" aria-label="Search users" placeholder="Search name, email, username, wallet ID…"
          value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <ErrorNote text={err} /><OkNote text={msg} />
      {q.isPending && <Empty text="Loading users…" />}
      {q.data?.users.length === 0 && <Empty text="No users match." />}
      <div className="space-y-2">
        {q.data?.users.map((u) => (
          <button key={u.id} type="button" className="card flex w-full items-center gap-3 p-4 text-left"
            onClick={() => setSelected(u.id)} aria-label={`Manage ${u.name}`}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-extrabold text-white"
              style={{ background: "linear-gradient(135deg,#2563eb,#10b981)" }}>
              {u.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold">{u.name}
                {u.role === "admin" && <span className="ml-2 rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: "var(--accent)" }}>ADMIN</span>}
              </span>
              <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>
                @{u.username} · {u.walletId} · {u.email}
              </span>
            </span>
            <span className="text-right">
              <span className="num block font-extrabold">{fmtPKR(u.balancePaisa)}</span>
              <StatusPill status={u.walletFrozen ? "pending" : u.status} />
            </span>
          </button>
        ))}
      </div>
      {user && (
        <Modal title={`${user.name} — ${user.walletId}`} onClose={() => setSelected(null)}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <p><span style={{ color: "var(--dim)" }}>Email</span><br /><b className="break-all">{user.email}</b></p>
              <p><span style={{ color: "var(--dim)" }}>Balance</span><br /><b className="num">{fmtPKR(user.balancePaisa)}</b></p>
              <p><span style={{ color: "var(--dim)" }}>Joined</span><br /><b>{fmtDate(user.createdAt)}</b></p>
              <p><span style={{ color: "var(--dim)" }}>Last login</span><br /><b>{user.lastLoginAt ? fmtDate(user.lastLoginAt) : "—"}</b></p>
              <p><span style={{ color: "var(--dim)" }}>2FA</span><br /><b>{user.totpEnabled ? "Enabled" : "Off"}</b></p>
              <p><span style={{ color: "var(--dim)" }}>Wallet</span><br /><b>{user.walletFrozen ? `Frozen: ${user.freezeReason ?? ""}` : "Normal"}</b></p>
            </div>
            <Field label="Reason (required for freeze / credit / debit — saved to audit log)">
              <input {...FIELDS.adminUserAction.reason} className="input" aria-label="Reason" value={reason}
                onChange={(e) => setReason(e.target.value)} />
            </Field>
            <Field label="Amount PKR (for credit / debit)">
              <input className="input num" aria-label="Amount in PKR" inputMode="decimal" value={amount}
                onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-ghost inline-flex items-center justify-center gap-2"
                disabled={act.isPending} onClick={() => act.mutate({ userId: user.id, action: "credit" })}>
                <CheckCircle2 size={16} /> Credit
              </button>
              <button type="button" className="btn-ghost inline-flex items-center justify-center gap-2"
                disabled={act.isPending} onClick={() => act.mutate({ userId: user.id, action: "debit" })}>
                <Ban size={16} /> Debit
              </button>
              {user.walletFrozen ? (
                <button type="button" className="btn-ghost inline-flex items-center justify-center gap-2"
                  disabled={act.isPending} onClick={() => act.mutate({ userId: user.id, action: "unfreeze" })}>
                  <Sun size={16} /> Unfreeze wallet
                </button>
              ) : (
                <button type="button" className="btn-ghost inline-flex items-center justify-center gap-2"
                  disabled={act.isPending} onClick={() => act.mutate({ userId: user.id, action: "freeze" })}>
                  <Snowflake size={16} /> Freeze wallet
                </button>
              )}
              {user.status === "active" ? (
                <button type="button" className="btn-ghost" disabled={act.isPending}
                  onClick={() => act.mutate({ userId: user.id, action: "suspend" })}>Suspend account</button>
              ) : (
                <button type="button" className="btn-ghost" disabled={act.isPending}
                  onClick={() => act.mutate({ userId: user.id, action: "activate" })}>Activate account</button>
              )}
              {user.role === "user" ? (
                <button type="button" className="btn-ghost col-span-2" disabled={act.isPending}
                  onClick={() => act.mutate({ userId: user.id, action: "make_admin" })}>Make admin</button>
              ) : (
                <button type="button" className="btn-ghost col-span-2" disabled={act.isPending}
                  onClick={() => act.mutate({ userId: user.id, action: "make_user" })}>Remove admin role</button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function RequestsTab({ token }: { token: string }) {
  const qc = useQueryClient();
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const q = useQuery({ queryKey: ["admin-requests", token], queryFn: () => api.adminRequests({ token }) });
  const decide = useMutation({
    mutationFn: (a: { requestId: number; decision: "approved" | "rejected" }) =>
      api.adminDecideRequest({ token, requestId: a.requestId, decision: a.decision, note: notes[a.requestId] ?? "" }),
    onSuccess: (r) => {
      setMsg(r.message); setErr("");
      qc.invalidateQueries({ queryKey: ["admin-requests"] });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  return (
    <div className="space-y-3">
      <ErrorNote text={err} /><OkNote text={msg} />
      <p className="text-sm" style={{ color: "var(--dim)" }}>
        No payment provider is connected. Approve only after you have verified the real
        payment/payout yourself — approval moves the ledger immediately.
      </p>
      {q.isPending && <Empty text="Loading requests…" />}
      {q.data?.requests.length === 0 && <Empty text="No deposit or withdrawal requests yet." />}
      {q.data?.requests.map((r) => (
        <Card key={r.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-bold">{r.kind === "deposit" ? "Deposit" : "Withdrawal"} · <span className="num">{fmtPKR(r.amountPaisa)}</span></p>
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                {r.userLabel} · {r.method} · {fmtDate(r.createdAt)}
              </p>
              {r.details && <p className="mt-1 break-words text-sm">{r.details}</p>}
              {r.adminNote && <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>Admin note: {r.adminNote}</p>}
            </div>
            <StatusPill status={r.status} />
          </div>
          {r.status === "pending" && (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input {...FIELDS.adminDecideRequest.note} className="input flex-1" aria-label={`Decision note for request ${r.id}`}
                placeholder="Note (e.g. bank transfer verified)"
                value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              <button type="button" className="btn-primary" disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: r.id, decision: "approved" })}>Approve</button>
              <button type="button" className="btn-ghost" disabled={decide.isPending}
                onClick={() => decide.mutate({ requestId: r.id, decision: "rejected" })}>Reject</button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function TxTab({ token }: { token: string }) {
  const [filter, setFilter] = useState("all");
  const q = useQuery({
    queryKey: ["admin-tx", token, filter],
    queryFn: () => api.adminTransactions({ token, filter }),
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5 pb-1">
        {[["all", "All"], ["fiat", "Fiat"], ["crypto", "Crypto"], ["p2p", "P2P / QR"],
          ["deposits", "Deposits"], ["withdrawals", "Withdrawals"]].map(([k, label]) => (
          <button key={k} type="button" className="chip" data-active={filter === k}
            onClick={() => setFilter(k ?? "all")}>{label}</button>
        ))}
      </div>
      {q.isPending && <Empty text="Loading transactions…" />}
      {q.data?.transactions.length === 0 && <Empty text="No transactions in this category yet." />}
      {q.data?.transactions.map((t) => (
        <Card key={t.id} className="!p-4">
          <div className="flex flex-wrap justify-between gap-2">
            {(() => {
              const net = NETWORKS.find((n) => n.name === t.network);
              const tok = TOKENS.find((x) => x.symbol === t.asset && (!net || x.networkKey === net.key));
              return tok && t.asset !== "PKR"
                ? <TokenIcon tokenKey={tok.key} size={40} />
                : net ? <NetworkIcon networkKey={net.key} size={40} /> : null;
            })()}
            <div className="min-w-0 flex-1">
              <p className="font-bold">{t.type.replace(/_/g, " ")} · <span className="num">{t.amountText}</span></p>
              <p className="truncate text-sm" style={{ color: "var(--dim)" }}>
                {t.userLabel} → {t.counterpartyLabel || "—"} · {t.network} · {fmtDate(t.createdAt)}
              </p>
              <p className="num text-xs" style={{ color: "var(--dim)" }}>
                {t.ref}{t.hash ? ` · ${shortAddr(t.hash)}` : ""}{t.note ? ` · ${t.note}` : ""}
              </p>
            </div>
            <StatusPill status={t.status} />
          </div>
        </Card>
      ))}
    </div>
  );
}

function SettingsTab({ token, focus }: { token: string; focus: "networks" | "tokens" | "settings" }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-settings", token], queryFn: () => api.adminSettings({ token }) });
  const [feeBps, setFeeBps] = useState<string | null>(null);
  const [limitPkr, setLimitPkr] = useState<string | null>(null);
  const [disabledNetworks, setDisabledNetworks] = useState<string[] | null>(null);
  const [disabledTokens, setDisabledTokens] = useState<string[] | null>(null);
  const [depTron, setDepTron] = useState<string | null>(null);
  const [depEth, setDepEth] = useState<string | null>(null);
  const [depBsc, setDepBsc] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const save = useMutation({
    mutationFn: () => api.adminSaveSettings({
      token,
      p2pFeeBps: Number(feeBps ?? q.data?.p2pFeeBps ?? 0),
      dailyLimitPaisa: Math.round(Number(limitPkr ?? (q.data?.dailyLimitPaisa ?? 0) / 100) * 100),
      disabledNetworks: disabledNetworks ?? q.data?.disabledNetworks ?? [],
      disabledTokens: disabledTokens ?? q.data?.disabledTokens ?? [],
      usdtDepositTron: depTron ?? q.data?.usdtDepositTron ?? "",
      usdtDepositEthereum: depEth ?? q.data?.usdtDepositEthereum ?? "",
      usdtDepositBsc: depBsc ?? q.data?.usdtDepositBsc ?? "",
    }),
    onSuccess: () => {
      setMsg("Settings saved."); setErr("");
      qc.invalidateQueries({ queryKey: ["admin-settings"] });
      qc.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  if (q.isPending) return <Empty text="Loading settings…" />;
  if (!q.data) return <ErrorNote text="Could not load settings." />;
  const dn = disabledNetworks ?? q.data.disabledNetworks;
  const dt = disabledTokens ?? q.data.disabledTokens;
  const toggle = (list: string[], key: string, set: (v: string[]) => void) =>
    set(list.includes(key) ? list.filter((x) => x !== key) : [...list, key]);
  return (
    <div className="space-y-4">
      <ErrorNote text={err} /><OkNote text={msg} />
      {(focus === "settings") && (
        <Card>
          <SectionTitle>Transfer settings</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="P2P fee (basis points, 100 = 1%)">
              <input {...FIELDS.adminSaveSettings.p2pFeeBps} className="input num" aria-label="P2P fee basis points" inputMode="numeric"
                value={feeBps ?? String(q.data.p2pFeeBps)} onChange={(e) => setFeeBps(e.target.value)} />
            </Field>
            <Field label="Daily transfer limit (PKR per user)">
              <input className="input num" aria-label="Daily limit PKR" inputMode="decimal"
                value={limitPkr ?? String(q.data.dailyLimitPaisa / 100)} onChange={(e) => setLimitPkr(e.target.value)} />
            </Field>
          </div>
          <div className="mt-5 space-y-3">
            <h3 className="font-extrabold">P2P USDT deposit addresses (your official receiving wallets)</h3>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              Users send USDT here for P2P trading; you verify each transaction hash
              in Admin → P2P Trading and approve to credit their balance. Leave blank
              until your real wallet address is ready — users are told not to send.
            </p>
            <Field label="USDT TRC20 (TRON) deposit address">
              <input {...FIELDS.adminSaveSettings.usdtDepositTron} className="input num" aria-label="USDT TRON deposit address"
                value={depTron ?? q.data.usdtDepositTron}
                onChange={(e) => setDepTron(e.target.value)} placeholder="T…" />
            </Field>
            <Field label="USDT ERC20 (Ethereum) deposit address">
              <input {...FIELDS.adminSaveSettings.usdtDepositEthereum} className="input num" aria-label="USDT Ethereum deposit address"
                value={depEth ?? q.data.usdtDepositEthereum}
                onChange={(e) => setDepEth(e.target.value)} placeholder="0x…" />
            </Field>
            <Field label="USDT BEP20 (BNB Smart Chain) deposit address">
              <input {...FIELDS.adminSaveSettings.usdtDepositBsc} className="input num" aria-label="USDT BSC deposit address"
                value={depBsc ?? q.data.usdtDepositBsc}
                onChange={(e) => setDepBsc(e.target.value)} placeholder="0x…" />
            </Field>
          </div>
        </Card>
      )}
      {focus === "networks" && (
        <Card>
          <SectionTitle>Supported networks</SectionTitle>
          <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
            Toggle a network off to hide it from users. “Not configured” networks have no
            verified production RPC yet and are never shown as live.
          </p>
          <div className="space-y-2">
            {NETWORKS.map((n) => (
              <label key={n.key} className="flex cursor-pointer items-center gap-3 rounded-xl p-3"
                style={{ background: "var(--surface2)" }}>
                <input type="checkbox" className="h-5 w-5" aria-label={`Enable ${n.name}`}
                  checked={!dn.includes(n.key)} onChange={() => toggle(dn, n.key, setDisabledNetworks)} />
                <NetworkIcon networkKey={n.key} size={34} />
                <span className="flex-1">
                  <b>{n.name}</b> <span style={{ color: "var(--dim)" }}>· {n.native}
                  {n.chainId ? ` · chain ${n.chainId}` : ""}</span>
                </span>
                <span className="text-xs font-bold" style={{ color: n.verified ? "var(--success)" : "var(--warning)" }}>
                  {n.verified ? "Live verified" : n.configured ? "Verification pending" : "Not configured"}
                </span>
              </label>
            ))}
          </div>
        </Card>
      )}
      {focus === "tokens" && (
        <Card>
          <SectionTitle>Token directory</SectionTitle>
          <div className="space-y-2">
            {TOKENS.map((t) => (
              <label key={t.key} className="flex cursor-pointer items-center gap-3 rounded-xl p-3"
                style={{ background: "var(--surface2)" }}>
                <input type="checkbox" className="h-5 w-5" aria-label={`Enable ${t.symbol} on ${t.networkKey}`}
                  checked={!dt.includes(t.key)} onChange={() => toggle(dt, t.key, setDisabledTokens)} />
                <TokenIcon tokenKey={t.key} size={34} />
                <span className="flex-1">
                  <b>{t.name} ({t.symbol})</b>
                  <span className="flex items-center gap-1.5 break-all text-xs" style={{ color: "var(--dim)" }}>
                    <NetworkIcon networkKey={t.networkKey} size={14} />
                    {networkByKey(t.networkKey)?.name ?? t.networkKey}{t.contract ? ` · ${t.contract}` : " · native"}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </Card>
      )}
      <button type="button" className="btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "Saving…" : "Save settings"}
      </button>
    </div>
  );
}

function LogsTab({ token }: { token: string }) {
  const [view, setView] = useState<"audit" | "security">("security");
  const q = useQuery({ queryKey: ["admin-logs", token], queryFn: () => api.adminLogs({ token }) });
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <button type="button" className="chip inline-flex items-center gap-1.5" data-active={view === "security"}
          onClick={() => setView("security")}><ShieldAlert size={15} /> Fraud & security</button>
        <button type="button" className="chip inline-flex items-center gap-1.5" data-active={view === "audit"}
          onClick={() => setView("audit")}><ScrollText size={15} /> Audit log</button>
      </div>
      {q.isPending && <Empty text="Loading logs…" />}
      {view === "security" && (
        q.data?.security.length === 0
          ? <Empty text="No security events yet. Failed logins, lockouts, wrong PINs and large transfers will appear here." />
          : q.data?.security.map((r) => (
            <Card key={r.id} className="!p-4">
              <p className="font-bold">{r.kind.replace(/_/g, " ")}</p>
              <p className="text-sm" style={{ color: "var(--dim)" }}>{r.user} · {fmtDate(r.createdAt)}</p>
              <p className="mt-1 text-sm">{r.detail}</p>
            </Card>
          ))
      )}
      {view === "audit" && (
        q.data?.audit.length === 0
          ? <Empty text="No audit entries yet." />
          : q.data?.audit.map((r) => (
            <Card key={r.id} className="!p-4">
              <p className="font-bold">{r.action.replace(/_/g, " ")}</p>
              <p className="text-sm" style={{ color: "var(--dim)" }}>{r.actor} · {fmtDate(r.createdAt)}</p>
              <p className="mt-1 break-words text-sm">{r.detail}</p>
            </Card>
          ))
      )}
    </div>
  );
}

interface ConfigItem {
  name: string; status: "configured" | "partial" | "not_configured";
  unlocks: string; arrange: string; need: string;
}
const CONFIG_ITEMS: ConfigItem[] = [
  { name: "Live market data — CoinGecko (public API)", status: "partial",
    unlocks: "Markets prices, 24h change, market cap, volume, charts, PKR rate — already live.",
    arrange: "For higher rate limits: create a free account at coingecko.com → Developer Dashboard → API Keys (Demo plan), or a paid Pro plan.",
    need: "Optional CoinGecko API key, added to server configuration only." },
  { name: "Blockchain balance reads — public mainnet RPCs / explorers", status: "partial",
    unlocks: "Real balance reads + tx verification. 5 networks passed a real mainnet read test (Ethereum, Avalanche, Mantle, Bitcoin, XRP); others use public RPCs from the browser.",
    arrange: "For production reliability: Alchemy (alchemy.com) or Infura (infura.io) for EVM chains; Helius (helius.dev) for Solana. Create a project/app there and copy its RPC URL/key.",
    need: "RPC URLs/keys per network, stored server-side." },
  { name: "Email OTP / verification — Resend or SendGrid", status: "not_configured",
    unlocks: "Email verification at signup, email OTP login, password-reset emails (today: recovery code only).",
    arrange: "Sign up at resend.com (or sendgrid.com), verify your sending domain (DNS records they show you), then create an API key in their dashboard.",
    need: "API key + verified sender domain/address." },
  { name: "Pakistan fiat gateway — Safepay or PayFast Pakistan", status: "not_configured",
    unlocks: "Instant PKR deposits and bank withdrawals (today: admin-verified manual requests).",
    arrange: "Apply for a merchant account at safepay.pk or payfast.pk (business details + bank account + CNIC/NTN as they require); after approval they issue sandbox + live API keys and a webhook secret.",
    need: "Merchant API key/secret + webhook secret." },
  { name: "JazzCash / Easypaisa merchant", status: "not_configured",
    unlocks: "Mobile-wallet deposit and payout for Pakistani users.",
    arrange: "Apply through JazzCash Business (jazzcash.com.pk/business) and Easypaisa Business (easypaisa.com.pk) merchant onboarding; they issue merchant ID + integration credentials after KYC.",
    need: "Merchant ID, password/integrity salt per provider." },
  { name: "Buy-crypto on-ramp — MoonPay or Transak", status: "not_configured",
    unlocks: "Buy Crypto checkout with card/bank (today: live-price estimate only, execution disabled).",
    arrange: "Apply as a partner at moonpay.com/business or transak.com (company/KYC review); approved partners get a publishable key + secret key and webhook signing secret.",
    need: "Partner API keys + webhook secret." },
  { name: "Swap / Exchange aggregator — 1inch, 0x or Jupiter", status: "not_configured",
    unlocks: "Real Exchange execution with DEX quotes and routes (today: live-rate estimate only).",
    arrange: "Create a developer account at 1inch.dev (Developer Portal) or 0x.org (0x Dashboard); for Solana use Jupiter (station.jup.ag). Generate an API key in the dashboard.",
    need: "Aggregator API key, server-side only." },
  { name: "WalletConnect / Reown project ID", status: "not_configured",
    unlocks: "QR wallet connection for MetaMask/Trust Wallet mobile apps and the in-app Discover DApp browser (today: official DApp sites open externally; browser wallet provider + paste-address for signing).",
    arrange: "Create a free project at cloud.reown.com (WalletConnect Cloud), register the app, and copy the Project ID.",
    need: "Reown/WalletConnect Project ID." },
  { name: "Sell / fiat off-ramp — MoonPay or Transak + PKR payout rail", status: "not_configured",
    unlocks: "Sell Crypto checkout with PKR bank/mobile-wallet payout (today: live-price estimate only, execution disabled).",
    arrange: "Apply as a partner at moonpay.com/business or transak.com (KYC review) for API keys + webhook secret; arrange PKR payout via Safepay (safepay.pk) / PayFast Pakistan (payfast.pk) merchant account or JazzCash/Easypaisa merchant onboarding.",
    need: "Off-ramp API keys + webhook secret, and payout-rail merchant credentials." },
  { name: "Earn / staking provider — Lido, Rocket Pool, Everstake or Figment", status: "not_configured",
    unlocks: "Real staking with provider-quoted APY and on-chain stake/unstake (today: real balances + live prices shown, no APY invented, staking disabled).",
    arrange: "Lido (lido.fi) or Rocket Pool (rocketpool.net) for ETH liquid staking; Everstake (everstake.one) or Figment (figment.io) for multi-chain staking APIs. Partner/API access per network.",
    need: "Staking provider API access + per-network validator/contract configuration." },
  { name: "NFT indexer — Alchemy, Moralis or OpenSea API", status: "not_configured",
    unlocks: "NFT gallery with images for connected addresses (today: connected addresses listed with explorer links; no fake NFTs).",
    arrange: "Alchemy (dashboard.alchemy.com → Apps → Create new app → enable Ethereum Mainnet + NFT API → copy API Key, new keys start with alch_), Moralis (moralis.io), or OpenSea developer API keys (opensea.io).",
    need: "NFT API key, server-side only." },
  { name: "Camera QR scanning — bundled jsQR decoder", status: "configured",
    unlocks: "Real camera QR scanning in Chrome, Safari, Firefox and Edge (rear camera, torch, camera switch, scan-from-image, paste fallback). No provider or key needed; browsers require HTTPS + camera permission.",
    arrange: "Nothing to arrange. If a user sees a permission error, they allow Camera in browser site settings (the app shows the exact steps).",
    need: "Nothing — already live." },
  { name: "Biometric unlock — WebAuthn (device fingerprint/face)", status: "configured",
    unlocks: "Fingerprint/face app unlock on devices with a platform authenticator, with PIN/password fallback and auto-lock timer (Profile & Security).",
    arrange: "Nothing to arrange; each user enables it on their own device. Devices without fingerprint/face show an honest unsupported state.",
    need: "Nothing — already live." },
];

interface ProviderField {
  provider: string; label: string; secret: boolean;
  steps: string[]; alsoNeeds?: string; placeholder?: string;
}
interface ProviderGroup {
  title: string; unlocks: string; fields: ProviderField[];
}
const PROVIDER_GROUPS: ProviderGroup[] = [
  {
    title: "NFT gallery + RPC — Alchemy / Moralis / OpenSea",
    unlocks: "Real NFT gallery scanning connected addresses (images, collection, token ID).",
    fields: [
      { provider: "alchemy", label: "Alchemy API key", secret: true,
        placeholder: "Paste Alchemy API key (alch_…) or the full HTTPS endpoint URL",
        steps: [
        "Go to dashboard.alchemy.com and sign up (free).",
        "Apps → Create new app → enable Ethereum Mainnet and the NFT API service.",
        "Open the app → copy the API Key shown top-right (new keys start with alch_). Pasting the full HTTPS endpoint URL from the Endpoints tab also works — only the key part is saved.",
        "Paste here and tap Save & Test. A key from Etherscan or another site will be rejected by Alchemy (401) — it must be this app's Alchemy key."] },
      { provider: "moralis", label: "Moralis API key (alternative)", secret: true, steps: [
        "Go to moralis.io → sign up → Admin → Web3 APIs → copy the API key.",
        "Paste here, Save, Test. Used if no Alchemy key is saved."] },
      { provider: "opensea", label: "OpenSea API key (alternative)", secret: true, steps: [
        "Go to opensea.io → Settings → Developer → request/copy an API key.",
        "Paste here, Save, Test. Used if no Alchemy/Moralis key is saved."] },
    ],
  },
  {
    title: "Email OTP — Resend or SendGrid",
    unlocks: "Real email verification codes (signup/profile) with 10-minute expiry.",
    fields: [
      { provider: "resend", label: "Resend API key", secret: true, steps: [
        "Go to resend.com → sign up → verify your sending domain (add the DNS records they show).",
        "API Keys → Create API Key → copy it (starts with re_).",
        "Paste here, Save, Test. Also save the From address below."] },
      { provider: "sendgrid", label: "SendGrid API key (alternative)", secret: true, steps: [
        "Go to sendgrid.com → sign up → verify a sender/domain.",
        "Settings → API Keys → Create → copy the key.",
        "Paste here, Save, Test. Also save the From address below."] },
      { provider: "email_from", label: "From address (verified sender)", secret: false, steps: [
        "Type the verified sender, e.g. SecureWallet <noreply@yourdomain.com> or just the email.",
        "It must belong to the domain/sender you verified at Resend/SendGrid, or emails will be rejected."] },
    ],
  },
  {
    title: "Buy / Sell — MoonPay",
    unlocks: "Real MoonPay checkout (card/bank buy, sell to bank) with server-signed URLs.",
    fields: [
      { provider: "moonpay", label: "MoonPay publishable key (pk_…)", secret: false, steps: [
        "Apply as a partner at moonpay.com/business (company + KYC review).",
        "After approval: MoonPay dashboard → Developers → API Keys → copy the Publishable key.",
        "Paste here and Save."] ,
        alsoNeeds: "Partner approval + secret key + webhook secret (below). Money settles through MoonPay; SecureWallet never touches card data." },
      { provider: "moonpay_secret", label: "MoonPay secret key (sk_…)", secret: true, steps: [
        "Same MoonPay dashboard page → copy the Secret key.",
        "Paste here, Save. It signs checkout URLs on the server and is never shown again."] },
      { provider: "moonpay_webhook", label: "MoonPay webhook secret", secret: true, steps: [
        "MoonPay dashboard → Webhooks → create endpoint → copy the signing secret.",
        "Paste here, Save. Used to verify MoonPay payment notifications."] },
    ],
  },
  {
    title: "Buy / Sell — Transak",
    unlocks: "Real Transak checkout for buy/sell (PKR supported where Transak offers it).",
    fields: [
      { provider: "transak", label: "Transak partner API key", secret: true, steps: [
        "Apply as a partner at transak.com (KYC review).",
        "Partner dashboard → API Keys → copy the API Key.",
        "Paste here, Save, Test."],
        alsoNeeds: "Partner approval; save the API secret + webhook secret below for order verification." },
      { provider: "transak_secret", label: "Transak API secret", secret: true, steps: [
        "Same partner dashboard → copy the API Secret. Paste here, Save."] },
      { provider: "transak_webhook", label: "Transak webhook secret", secret: true, steps: [
        "Partner dashboard → Webhooks → copy the secret. Paste here, Save."] },
    ],
  },
  {
    title: "Swap / Exchange — 1inch / 0x / Jupiter",
    unlocks: "Real DEX quotes and swap transactions your own wallet signs. Never simulated.",
    fields: [
      { provider: "oneinch", label: "1inch API key", secret: true, steps: [
        "Go to 1inch.dev → sign up → create an API key in the Developer Portal.",
        "Paste here, Save, Test. Exchange then quotes + builds real swap transactions (EVM)."] },
      { provider: "zerox", label: "0x API key (alternative)", secret: true,
        placeholder: "Paste 0x API key (UUID format xxxxxxxx-xxxx-…)",
        steps: [
        "Go to 0x.org → Dashboard → create app → copy the API key (UUID format).",
        "Paste here, Save & Test."] },
      { provider: "jupiter", label: "Jupiter API key (Solana)", secret: true, steps: [
        "Go to station.jup.ag → create API key.",
        "Paste here, Save, Test. Enables real Solana swap quotes."] },
    ],
  },
  {
    title: "WalletConnect — Reown Project ID",
    unlocks: "WalletConnect connection for MetaMask/Trust Wallet mobile apps in Discover.",
    fields: [
      { provider: "reown", label: "Reown Project ID", secret: false,
        placeholder: "Paste Reown Project ID (32 hex characters)",
        steps: [
        "Go to cloud.reown.com → sign up (free) → Create Project (name: SecureWallet).",
        "Copy the Project ID from the project page (32 hex characters, no dashes).",
        "Paste here, Save & Test."],
        alsoNeeds: "Note: the WalletConnect session library could not be bundled in this build (package dependency conflict). The Project ID is saved + tested; until the library ships, Discover opens each DApp's official site where users connect their own wallet, and browser-wallet signing works in Send Crypto." },
    ],
  },
  {
    title: "Instant PKR deposit — Safepay",
    unlocks: "Real Safepay checkout sessions for PKR deposits (bank/cards). Credited only on verified confirmation.",
    fields: [
      { provider: "safepay", label: "Safepay merchant API key", secret: false, steps: [
        "Apply for a merchant account at safepay.pk (business details, bank account, CNIC/NTN).",
        "After approval: Safepay dashboard → Developers/API → copy the API key (client ID).",
        "Paste here, Save."],
        alsoNeeds: "Merchant approval + secret below. Deposits credit only after Safepay confirms (webhook/admin verification)." },
      { provider: "safepay_secret", label: "Safepay merchant secret", secret: true, steps: [
        "Same dashboard page → copy the Merchant Secret. Paste here, Save."] },
    ],
  },
  {
    title: "Instant PKR deposit — PayFast Pakistan",
    unlocks: "Real PayFast checkout for PKR deposits. Credited only on verified confirmation.",
    fields: [
      { provider: "payfast", label: "PayFast Merchant ID", secret: false, steps: [
        "Apply for a merchant account at payfast.pk.",
        "After approval they issue your Merchant ID — paste it here, Save."],
        alsoNeeds: "Merchant approval + Secured Key below. JazzCash/Easypaisa: apply via JazzCash Business (jazzcash.com.pk/business) and Easypaisa Business merchant onboarding; until then users pay via P2P Trading with JazzCash/Easypaisa directly." },
      { provider: "payfast_secret", label: "PayFast Secured Key", secret: true, steps: [
        "Copy the Secured Key issued with your merchant account. Paste here, Save."] },
    ],
  },
  {
    title: "Market data — CoinGecko API key (optional)",
    unlocks: "Higher CoinGecko rate limits for Markets/prices (already live on the public API).",
    fields: [
      { provider: "coingecko", label: "CoinGecko API key", secret: true, steps: [
        "Go to coingecko.com → Developer Dashboard → API Keys → create a Demo/Pro key.",
        "Paste here, Save, Test. Prices automatically use your key."] },
    ],
  },
];

function ProviderKeyField({ token, field, status }: {
  token: string; field: ProviderField;
  status?: { configured: boolean; last4: string | null; updatedAt: string | null };
}) {
  const qc = useQueryClient();
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["provider-keys"] });
    qc.invalidateQueries({ queryKey: ["provider-status"] });
    qc.invalidateQueries({ queryKey: ["my-nfts"] });
  };
  const save = useMutation({
    mutationFn: () => api.adminSaveProviderKey({
      token, provider: field.provider as never, key: value.trim(),
    }),
    onSuccess: (r) => {
      setValue("");
      // Save already ran the real provider test server-side; show its verdict.
      if (r.testOk) { setMsg(r.message); setErr(""); }
      else { setErr(r.message); setMsg(""); }
      refresh();
    },
    onError: (e) => setErr(errText(e)),
  });
  const test = useMutation({
    mutationFn: () => api.adminTestProviderKey({ token, provider: field.provider as never }),
    onSuccess: (r) => { if (r.ok) { setMsg(r.message); setErr(""); } else { setErr(r.message); setMsg(""); } },
    onError: (e) => setErr(errText(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.adminRemoveProviderKey({ token, provider: field.provider as never }),
    onSuccess: () => { setMsg("Key removed."); setErr(""); refresh(); },
    onError: (e) => setErr(errText(e)),
  });
  return (
    <div className="rounded-2xl p-3.5" style={{ background: "var(--surface2)" }}>
      <div className="flex flex-wrap items-center gap-2">
        <b>{field.label}</b>
        {status?.configured ? (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ color: "var(--success)", background: "color-mix(in srgb, var(--success) 14%, transparent)" }}>
            Configured ••••{status.last4}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 14%, transparent)" }}>
            Not Configured
          </span>
        )}
        {status?.updatedAt && (
          <span className="text-xs" style={{ color: "var(--dim)" }}>
            saved {fmtDate(status.updatedAt)}
          </span>
        )}
      </div>
      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm" style={{ color: "var(--dim)" }}>
        {field.steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      {field.alsoNeeds && (
        <p className="mt-1.5 text-sm font-semibold" style={{ color: "var(--warning)" }}>
          Also needed: {field.alsoNeeds}
        </p>
      )}
      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
        <input {...FIELDS.adminSaveProviderKey.key} className="input num flex-1" aria-label={field.label}
          type={field.secret ? "password" : "text"} autoComplete="off"
          placeholder={field.placeholder
            ?? (status?.configured ? "Paste a new value to replace the saved one" : `Paste ${field.label} here`)}
          value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="flex gap-2">
          <button type="button" className="btn-primary !min-h-11"
            aria-label={`Save and test ${field.label}`}
            disabled={value.trim().length < 8 || save.isPending}
            onClick={() => { setMsg(""); setErr(""); save.mutate(); }}>
            {save.isPending ? "Saving & testing…" : "Save & Test"}
          </button>
          <button type="button" className="btn-ghost !min-h-11"
            aria-label={`Test ${field.label} connection`}
            disabled={!status?.configured || test.isPending}
            onClick={() => { setMsg(""); setErr(""); test.mutate(); }}>
            {test.isPending ? "Testing…" : "Test Connection"}
          </button>
          {status?.configured && (
            <button type="button" className="btn-ghost !min-h-11"
              style={{ color: "var(--error)" }} aria-label={`Remove ${field.label}`}
              disabled={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </button>
          )}
        </span>
      </div>
      <div className="mt-2 space-y-2">
        <ErrorNote text={err} /><OkNote text={msg} />
      </div>
    </div>
  );
}

function GoLiveTab({ token }: { token: string }) {
  const q = useQuery({
    queryKey: ["provider-keys", token],
    queryFn: () => api.adminProviderKeys({ token }),
    retry: false,
  });
  const badge = (st: ConfigItem["status"]) => {
    const map = {
      configured: ["Configured", "var(--success)"],
      partial: ["Live (public) — key optional", "var(--accent2)"],
      not_configured: ["Not Configured", "var(--warning)"],
    } as const;
    const [label, color] = map[st];
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
        style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> {label}
      </span>
    );
  };
  return (
    <div className="space-y-3">
      <Card>
        <SectionTitle right={<Rocket size={18} style={{ color: "var(--accent)" }} />}>
          Configuration / Go-Live checklist
        </SectionTitle>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          Paste each provider key <b>only in the fields below</b> — never in chat.
          Keys go straight to the server over your admin session, are stored
          encrypted, and are never shown again (only ••••last4). Save &amp; Test
          verifies each key with a real provider call in the same tap (Test
          Connection re-checks a saved key). Features
          activate as soon as their key is saved and tested; partner-account
          items also need the provider's approval, noted under each field.
        </p>
        {q.error && <div className="mt-2"><ErrorNote text={errText(q.error)} /></div>}
      </Card>
      {PROVIDER_GROUPS.map((g) => (
        <Card key={g.title}>
          <h3 className="font-extrabold">{g.title}</h3>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            <b style={{ color: "var(--text)" }}>Unlocks:</b> {g.unlocks}
          </p>
          <div className="mt-3 space-y-3">
            {g.fields.map((f) => (
              <ProviderKeyField key={f.provider} token={token} field={f}
                status={q.data?.providers.find((p) => p.provider === f.provider)} />
            ))}
          </div>
        </Card>
      ))}
      {CONFIG_ITEMS.map((item) => (
        <Card key={item.name}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-extrabold">{item.name}</h3>
            {badge(item.status)}
          </div>
          <div className="mt-2 space-y-1.5 text-sm">
            <p><b>Unlocks:</b> <span style={{ color: "var(--dim)" }}>{item.unlocks}</span></p>
            <p><b>Where to arrange:</b> <span style={{ color: "var(--dim)" }}>{item.arrange}</span></p>
            <p><b>You will receive:</b> <span style={{ color: "var(--dim)" }}>{item.need}</span></p>
          </div>
        </Card>
      ))}
    </div>
  );
}
