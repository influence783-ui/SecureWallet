import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft, ArrowUpRight, Bell, CheckCheck, Download, Eye, EyeOff, Fingerprint, LockKeyhole,
  History, KeyRound, Landmark, MonitorSmartphone, QrCode, RefreshCw, Search, Share2,
  ShieldCheck, UserRound, Wallet,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import {
  Avatar, Card, CopyBtn, CountrySelect, Empty, ErrorNote, Field, IconSelect, Logo, Modal, NetworkIcon, countryByCode,
  NotConfigured, OkNote, PasswordInput, QrView, SectionTitle, StatusPill, TokenIcon, errText,
  fmtDate, fmtPKR, shortAddr,
} from "./ui";
import { NETWORKS, TOKENS, networkByKey } from "../../server/src/catalog";
import { QrScan } from "./qr";
import { biometricErrorText, biometricSupported, enrollBiometric } from "./lock";
import {
  paymentSoundEnabled, setPaymentSoundEnabled, showPaymentSuccess,
} from "./payment-success";

export { QrScan };

export type Me = ApiResponse<typeof api, "me">;
export type Tx = ApiResponse<typeof api, "myTransactions">["transactions"][number];

export function TxList({ token, compact = false }: { token: string; compact?: boolean }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("all");
  const [detail, setDetail] = useState<Tx | null>(null);
  const [msg, setMsg] = useState("");
  const q = useQuery({
    queryKey: ["txs", token, filter],
    queryFn: () => api.myTransactions({ token, filter: compact ? "all" : filter, limit: compact ? 6 : 100 }),
  });
  const verify = useMutation({
    mutationFn: (txId: number) => api.verifyCryptoTx({ token, txId }),
    onSuccess: (r) => {
      setMsg(r.detail); setDetail(r.tx);
      qc.invalidateQueries({ queryKey: ["txs"] });
    },
    onError: (e) => setMsg(errText(e)),
  });
  const downloadReceipt = (t: Tx) => {
    const text = [
      "SecureWallet — Transaction Receipt", "================================",
      `Reference: ${t.ref}`, `Type: ${t.type}`, `Status: ${t.status}`,
      `Asset: ${t.asset}`, `Network: ${t.network}`, `Amount: ${t.amountText}`,
      t.feePaisa ? `Fee: ${fmtPKR(t.feePaisa)}` : "",
      `Counterparty: ${t.counterpartyLabel || "-"}`,
      t.hash ? `Blockchain hash: ${t.hash}` : "",
      `Date: ${fmtDate(t.createdAt)}`, t.note ? `Note: ${t.note}` : "",
    ].filter(Boolean).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url; a.download = `securewallet-${t.ref}.txt`; a.click();
    URL.revokeObjectURL(url);
  };
  const icon = (t: Tx) => {
    const net = NETWORKS.find((n) => n.name === t.network);
    const tok = TOKENS.find((x) => x.symbol === t.asset && (!net || x.networkKey === net.key))
      ?? TOKENS.find((x) => x.symbol === t.asset);
    if (tok && t.asset !== "PKR") return <TokenIcon tokenKey={tok.key} size={42} />;
    if (net) return <NetworkIcon networkKey={net.key} size={42} />;
    return (
      <span className="relative inline-flex shrink-0">
        <Logo size={42} />
        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full text-white"
          style={{ background: (t.amountPaisa ?? 0) > 0 ? "var(--success)" : "var(--accent)", boxShadow: "0 0 0 2px var(--surface)" }}>
          {(t.amountPaisa ?? 0) > 0 ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
        </span>
      </span>
    );
  };
  return (
    <div className="space-y-3">
      {!compact && (
        <div className="flex flex-wrap gap-1.5 pb-1" role="group" aria-label="Transaction filters">
          {[["all", "All"], ["completed", "Completed"], ["pending", "Pending"], ["failed", "Failed"],
            ["deposits", "Deposits"], ["withdrawals", "Withdrawals"], ["transfers", "Transfers"],
            ["crypto", "Crypto"]].map(([k, label]) => (
            <button key={k} type="button" className="chip" data-active={filter === k}
              onClick={() => setFilter(k ?? "all")}>{label}</button>
          ))}
        </div>
      )}
      {q.isPending && <Empty text="Loading transactions…" />}
      {q.data?.transactions.length === 0 && (
        <Empty text="No transactions yet. Your real activity will appear here." />
      )}
      <div className="space-y-2">
        {q.data?.transactions.map((t) => (
          <button key={t.id} type="button" className="card flex w-full items-center gap-3 p-3.5 text-left"
            onClick={() => { setDetail(t); setMsg(""); }} aria-label={`Transaction ${t.ref}`}>
            {icon(t)}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold capitalize">
                {t.type.replace(/_/g, " ")}{t.counterpartyLabel ? ` · ${t.counterpartyLabel}` : ""}
              </span>
              <span className="flex items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
                {fmtDate(t.createdAt)} ·
                {NETWORKS.find((n) => n.name === t.network)
                  ? <><NetworkIcon networkKey={NETWORKS.find((n) => n.name === t.network)!.key} size={15} /> {t.network}</>
                  : t.network}
              </span>
            </span>
            <span className="text-right">
              <span className="num block font-extrabold"
                style={{ color: (t.amountPaisa ?? 0) > 0 ? "var(--success)" : undefined }}>
                {(t.amountPaisa ?? 0) > 0 ? "+" : (t.amountPaisa ?? 0) < 0 ? "−" : ""}{t.amountText}
              </span>
              <StatusPill status={t.status} />
            </span>
          </button>
        ))}
      </div>
      {detail && (
        <Modal title="Transaction details" onClose={() => setDetail(null)}>
          <div className="space-y-3 text-sm">
            <OkNote text={msg} />
            <div className="flex items-center gap-3">
              {icon(detail)}
              <div>
                <p className="text-base font-extrabold capitalize">{detail.type.replace(/_/g, " ")}</p>
                <p className="num font-bold">{detail.amountText}</p>
              </div>
              <span className="ml-auto"><StatusPill status={detail.status} /></span>
            </div>
            {[
              ["Reference", detail.ref],
              ["Type", detail.type.replace(/_/g, " ")],
              ["Status", detail.status.replace(/_/g, " ")],
              ["Asset", detail.asset],
              ["Network", detail.network],
              ["Amount", detail.amountText],
              ...(detail.feePaisa ? [["Fee", fmtPKR(detail.feePaisa)] as [string, string]] : []),
              ["Counterparty", detail.counterpartyLabel || "—"],
              ["Date & time", fmtDate(detail.createdAt)],
              ...(detail.hash ? [["Blockchain hash", detail.hash] as [string, string]] : []),
              ...(detail.note ? [["Note", detail.note] as [string, string]] : []),
            ].map(([k, v]) => (
              <p key={k} className="flex justify-between gap-4">
                <span style={{ color: "var(--dim)" }}>{k}</span>
                <b className="num break-all text-right">{v}</b>
              </p>
            ))}
            <div className="flex flex-col gap-2 pt-1 sm:flex-row">
              <button type="button" className="btn-ghost flex-1 inline-flex items-center justify-center gap-2"
                onClick={() => downloadReceipt(detail)}>
                <Download size={16} /> Download receipt
              </button>
              {detail.hash && (() => {
                const net = NETWORKS.find((n) => n.name === detail.network);
                return net ? (
                  <a className="btn-ghost flex-1 text-center" target="_blank" rel="noreferrer"
                    href={`${net.explorer}${net.explorerTx}${detail.hash}`}>
                    View on explorer
                  </a>
                ) : null;
              })()}
              {detail.hash && detail.status === "pending_confirmation" && (
                <button type="button" className="btn-primary flex-1" disabled={verify.isPending}
                  onClick={() => verify.mutate(detail.id)}>
                  <span className="inline-flex items-center gap-2"><RefreshCw size={15} /> Re-verify on-chain</span>
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Inline set-PIN flow: create + confirm with strength rules, no dead end. */
export function SetPinInline({ token, onDone, onCancel }: {
  token: string; onDone: () => void; onCancel?: () => void;
}) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const weak = /^(\d)\1+$/.test(pin) || "0123456789".includes(pin) && pin.length >= 4
    || "9876543210".includes(pin) && pin.length >= 4;
  const save = useMutation({
    mutationFn: async () => {
      const r = await api.setPin({ token, password, pin });
      if (!r.ok) throw new Error(r.error ?? "PIN could not be saved. Please try again.");
      return r;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["me"] });
      setDone(true);
      setErr("");
    },
    onError: (e) => setErr(errText(e)),
  });
  const valid = password.length >= 1 && pin.length >= 4 && pin === confirm && !weak;
  if (done) {
    return (
      <div className="space-y-4">
        <OkNote text="Transaction PIN set successfully. Use this PIN to confirm payments and unlock the app." />
        <button type="button" className="btn-primary w-full" onClick={onDone}>
          Continue
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 text-sm" style={{ color: "var(--dim)" }}>
        <ShieldCheck size={17} className="mt-0.5 shrink-0" style={{ color: "var(--accent2)" }} />
        Your transaction PIN confirms every payment. Set it now — it takes a few
        seconds and you will continue exactly where you were.
      </p>
      <ErrorNote text={err} />
      <Field label="Account password">
        <PasswordInput {...FIELDS.setPin.password} aria-label="Account password"
          autoComplete="current-password" value={password}
          onChange={(e) => setPassword(e.target.value)} placeholder="Your login password" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Create PIN (4–6 digits)">
          <input {...FIELDS.setPin.pin} className="input num text-center text-lg tracking-[0.35em]"
            aria-label="Create PIN" type="password" inputMode="numeric" value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="••••" />
        </Field>
        <Field label="Confirm PIN">
          <input className="input num text-center text-lg tracking-[0.35em]"
            aria-label="Confirm PIN" type="password" inputMode="numeric" value={confirm}
            onChange={(e) => setConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="••••" />
        </Field>
      </div>
      <ul className="space-y-1 text-sm" style={{ color: "var(--dim)" }}>
        <li>{pin.length >= 4 ? "✓" : "•"} 4–6 digits</li>
        <li>{pin.length >= 4 && !weak ? "✓" : "•"} Not a repeat or sequence (1111, 1234, 4321)</li>
        <li>{confirm.length >= 4 && pin === confirm ? "✓" : "•"} Both PINs match</li>
      </ul>
      {confirm.length >= 4 && pin !== confirm && (
        <ErrorNote text="PINs do not match. Type the same PIN in both boxes." />
      )}
      <button type="button" className="btn-primary w-full" disabled={!valid || save.isPending}
        onClick={() => { setErr(""); save.mutate(); }}>
        {save.isPending ? "Saving PIN…" : "Set PIN and continue"}
      </button>
      {onCancel && (
        <button type="button" className="btn-ghost w-full" onClick={onCancel}>Not now</button>
      )}
    </div>
  );
}

/** Wallet-home security checklist with progress; hides when complete. */
export function SecurityChecklist({ token, me, go }: {
  token: string; me: Me; go: (p: string, preset?: string) => void;
}) {
  const prefs = parsePrefs(me.user.prefs);
  const [pinOpen, setPinOpen] = useState(false);
  const items = [
    {
      key: "pin", label: "Set transaction PIN", done: me.user.hasPin,
      sub: "Required to send money and release P2P escrow",
      action: () => setPinOpen(true), cta: "Set PIN",
    },
    {
      key: "2fa", label: "Enable 2FA (authenticator)", done: me.user.totpEnabled,
      sub: "Protects login with a one-time code",
      action: () => go("profile"), cta: "Enable 2FA",
    },
    {
      key: "lock", label: "Turn on app lock", done: (prefs.autoLockMinutes ?? 0) > 0,
      sub: "Auto-lock with PIN, password or fingerprint/face",
      action: () => go("profile"), cta: "Set up",
    },
  ];
  const doneCount = items.filter((i) => i.done).length;
  if (doneCount === items.length) return null;
  return (
    <Card>
      <SectionTitle right={
        <span className="text-sm font-extrabold" style={{ color: "var(--accent)" }}>
          {doneCount}/{items.length}
        </span>
      }>
        Secure your wallet
      </SectionTitle>
      <div className="mb-3 h-2 overflow-hidden rounded-full" style={{ background: "var(--surface2)" }}
        role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={items.length}
        aria-label="Security setup progress">
        <div className="h-full rounded-full transition-all"
          style={{ width: `${(doneCount / items.length) * 100}%`, background: "linear-gradient(90deg,#2563eb,#0ea47a)" }} />
      </div>
      <div className="space-y-2">
        {items.map((i) => (
          <div key={i.key} className="flex items-center gap-3 rounded-2xl p-3"
            style={{ background: "var(--surface2)" }}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
              style={{ background: i.done ? "var(--success)" : "var(--warning)" }}>
              {i.done ? <CheckCheck size={17} /> : <ShieldCheck size={17} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{i.label}{i.done ? " — done" : ""}</span>
              <span className="block text-sm" style={{ color: "var(--dim)" }}>{i.sub}</span>
            </span>
            {!i.done && (
              <button type="button" className="btn-primary shrink-0 !min-h-9 !px-3 text-sm"
                aria-label={i.label} onClick={i.action}>{i.cta}</button>
            )}
          </div>
        ))}
      </div>
      {pinOpen && (
        <Modal title="Set transaction PIN" onClose={() => setPinOpen(false)}>
          <SetPinInline token={token} onDone={() => setPinOpen(false)}
            onCancel={() => setPinOpen(false)} />
        </Modal>
      )}
    </Card>
  );
}

interface RecipientHit { name: string; username: string; walletId: string; isSelf?: boolean }

export function P2PSend({ token, me, presetRecipient, presetAmount, viaQr, onDone, go }: {
  token: string; me: Me; presetRecipient?: string; presetAmount?: string;
  viaQr?: boolean; onDone?: () => void; go?: (p: string, preset?: string) => void;
}) {
  const qc = useQueryClient();
  const [recipient, setRecipient] = useState(presetRecipient ?? "");
  const [selected, setSelected] = useState<RecipientHit | null>(null);
  const [amount, setAmount] = useState(presetAmount ?? "");
  const [note, setNote] = useState("");
  const [pin, setPin] = useState("");
  const [review, setReview] = useState(false);
  const [pinSetup, setPinSetup] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [idem, setIdem] = useState(() => `p2p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  const query = recipient.trim();
  const searchQ = useQuery({
    queryKey: ["recipient-search", token, query],
    queryFn: () => api.searchRecipients({ token, query }),
    enabled: !selected && query.length >= 2,
    staleTime: 15_000,
    retry: false,
  });
  const recentQ = useQuery({
    queryKey: ["recent-recipients", token],
    queryFn: () => api.recentRecipients({ token }),
    staleTime: 60_000,
    retry: false,
  });
  useEffect(() => {
    if (!presetRecipient || selected) return;
    const hit = searchQ.data?.results.find(
      (r) => r.walletId.toLowerCase() === presetRecipient.toLowerCase()
        || r.username.toLowerCase() === presetRecipient.toLowerCase());
    if (hit && !hit.isSelf) setSelected(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQ.data, presetRecipient]);

  const send = useMutation({
    // Hard 25s ceiling: if the connection stalls, the modal must recover
    // with a clear message instead of sitting unresponsive on "Sending…".
    // The same idempotency key is kept, so tapping Send again can never
    // double-pay — the server returns the original transaction.
    mutationFn: () => Promise.race([
      api.p2pSend({
        token, recipient: selected?.walletId ?? query,
        amountPaisa: Math.round(Number(amount) * 100),
        pin, note, viaQr: !!viaQr, idempotencyKey: idem,
      }),
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error(
        "The payment is taking longer than usual — your connection may have stalled. "
        + "Check History first: if the payment is there, it went through. "
        + "If not, tap Send again; the same reference is reused, so you cannot be charged twice.",
      )), 25_000)),
    ]),
    onSuccess: (r) => {
      showPaymentSuccess({
        amount: r.tx.amountText,
        detail: `Sent to ${selected?.name ?? query} · New balance ${fmtPKR(r.balancePaisa)}`,
        reference: r.tx.ref,
      });
      setMsg(`Sent ${r.tx.amountText} to ${selected?.name ?? query}. Ref ${r.tx.ref}. New balance ${fmtPKR(r.balancePaisa)}.`);
      setReview(false); setPin(""); setAmount("");
      setIdem(`p2p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["txs"] });
      qc.invalidateQueries({ queryKey: ["recent-recipients"] });
      onDone?.();
    },
    onError: (e) => setErr(errText(e)),
  });

  const amt = Number(amount);
  const amtPaisa = Math.round(amt * 100);
  const overBalance = amt > 0 && amtPaisa > me.balancePaisa;
  const results = searchQ.data?.results ?? [];
  const selfHit = results.find((r) => r.isSelf);
  const noMatch = !selected && query.length >= 2 && searchQ.isSuccess
    && results.filter((r) => !r.isSelf).length === 0;
  const inviteText = `Join me on SecureWallet and send/receive PKR instantly. `
    + `My wallet ID is ${me.user.walletId} (${me.user.name}). `
    + `After creating your account, search my wallet ID in Send Money to pay me.`;
  const shareInvite = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "SecureWallet invite", text: inviteText });
      else {
        await navigator.clipboard.writeText(inviteText);
        setMsg("Invite copied — paste it to your friend on WhatsApp or SMS.");
      }
    } catch { /* user cancelled share */ }
  };
  const pick = (r: RecipientHit) => {
    if (r.isSelf) {
      setErr("That is your own account — you cannot send money to yourself. Pick another recipient.");
      return;
    }
    setSelected(r); setRecipient(r.walletId); setErr("");
  };
  const startReview = () => {
    setErr("");
    if (!me.user.hasPin) { setPinSetup(true); return; }
    setReview(true);
  };

  const recipientRow = (r: RecipientHit) => (
    <button key={r.walletId} type="button" onClick={() => pick(r)}
      aria-label={r.isSelf ? `${r.name}, your own account` : `Send to ${r.name}, ${r.walletId}`}
      className="flex w-full items-center gap-3 rounded-2xl p-3 text-left"
      style={{ background: "var(--surface2)", opacity: r.isSelf ? 0.65 : 1 }}>
      <Avatar name={r.name} size={44} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">
          {r.name}{r.isSelf ? " (you)" : ""}
        </span>
        <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
          @{r.username} · {r.walletId}
        </span>
      </span>
      {r.isSelf
        ? <span className="shrink-0 text-xs font-bold" style={{ color: "var(--warning)" }}>Your account</span>
        : <CheckCheck size={18} className="shrink-0" style={{ color: "var(--accent2)" }} />}
    </button>
  );

  return (
    <Card>
      <SectionTitle>{viaQr ? "QR payment" : "Send money (P2P)"}</SectionTitle>
      <div className="space-y-4">
        <ErrorNote text={err} /><OkNote text={msg} />
        {me.user.walletFrozen && (
          <p className="rounded-xl px-3 py-2 text-sm font-bold"
            style={{ color: "var(--error)", background: "color-mix(in srgb, var(--error) 12%, transparent)" }}>
            Your wallet is frozen{me.user.freezeReason ? `: ${me.user.freezeReason}` : ""}.
            Sending is blocked — contact the administrator to unfreeze it.
          </p>
        )}
        {!selected ? (
          <>
            <Field label="Search recipient by name, username, wallet ID or email">
              <div className="relative">
                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2"
                  style={{ color: "var(--dim)" }} />
                <input {...FIELDS.p2pSend.recipient} className="input pl-10"
                  aria-label="Search recipient" value={recipient} autoComplete="off"
                  onChange={(e) => { setRecipient(e.target.value); setErr(""); }}
                  placeholder="Type a name, @username or SW…" />
              </div>
            </Field>
            {query.length >= 2 && searchQ.isFetching && (
              <p className="text-sm" style={{ color: "var(--dim)" }}>Searching SecureWallet accounts…</p>
            )}
            {results.length > 0 && (
              <div className="space-y-2" role="listbox" aria-label="Matching SecureWallet accounts">
                {results.map(recipientRow)}
              </div>
            )}
            {selfHit && results.length === 1 && (
              <ErrorNote text="That is your own account — you cannot send money to yourself. Search for the other person instead." />
            )}
            {noMatch && (
              <div className="space-y-3 rounded-2xl p-4" style={{ background: "var(--surface2)" }}>
                <p className="font-bold">No SecureWallet account for “{query}” yet</p>
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  This person has not registered. Invite them — once they create an
                  account, they will appear here instantly. You can also share your
                  own wallet ID and QR so they can pay you.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary inline-flex items-center gap-2"
                    aria-label="Invite this person to SecureWallet" onClick={shareInvite}>
                    <Share2 size={16} /> Invite / share
                  </button>
                  <CopyBtn value={inviteText} label="Copy invite" />
                  <CopyBtn value={me.user.walletId} label="Copy my wallet ID" />
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <QrView value={`securewallet:pay?to=${me.user.walletId}&name=${encodeURIComponent(me.user.name)}`} size={96} />
                  <p className="text-sm" style={{ color: "var(--dim)" }}>
                    Your receiving QR<br />
                    <b className="num" style={{ color: "var(--accent)" }}>{me.user.walletId}</b>
                  </p>
                </div>
              </div>
            )}
            {query.length < 2 && (recentQ.data?.results.length ?? 0) > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-bold" style={{ color: "var(--dim)" }}>Recent recipients</p>
                {recentQ.data?.results.map(recipientRow)}
              </div>
            )}
            {query.length < 2 && (
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                Only real registered SecureWallet accounts appear here. Your own
                wallet ID is <b className="num" style={{ color: "var(--accent)" }}>{me.user.walletId}</b> —
                share it from Receive so others can pay you.
              </p>
            )}
          </>
        ) : (
          <div className="flex items-center gap-3 rounded-2xl p-3"
            style={{ background: "color-mix(in srgb, var(--success) 10%, transparent)" }}>
            <Avatar name={selected.name} size={48} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-extrabold">{selected.name}</span>
              <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                @{selected.username} · {selected.walletId}
              </span>
            </span>
            <button type="button" className="btn-ghost shrink-0 !min-h-9 !px-3 text-sm"
              aria-label="Change recipient"
              onClick={() => { setSelected(null); setRecipient(""); }}>
              Change
            </button>
          </div>
        )}

        <Field label="Amount (PKR)" hint={`Your balance: ${fmtPKR(me.balancePaisa)}`}>
          <input className="input num" aria-label="Amount in PKR" inputMode="decimal" value={amount}
            onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        {overBalance && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ color: "var(--error)", background: "color-mix(in srgb, var(--error) 12%, transparent)" }}
            role="alert">
            <span className="flex-1">
              Insufficient balance: you have {fmtPKR(me.balancePaisa)} but entered {fmtPKR(amtPaisa)}.
            </span>
            {go && (
              <button type="button" className="btn-primary !min-h-9 !px-3 text-sm"
                aria-label="Add money to your PKR wallet" onClick={() => go("deposit")}>
                Add money
              </button>
            )}
          </div>
        )}
        <Field label="Note (optional)">
          <input {...FIELDS.p2pSend.note} className="input" aria-label="Note" value={note}
            onChange={(e) => setNote(e.target.value)} placeholder="What is this for?" />
        </Field>
        {!me.user.hasPin && (
          <p className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ color: "var(--warning)", background: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
            <ShieldCheck size={16} className="shrink-0" />
            First send? You will set your transaction PIN right here — no need to leave this screen.
          </p>
        )}
        <button type="button" className="btn-primary w-full"
          disabled={!selected || !(amt > 0) || overBalance || me.user.walletFrozen}
          onClick={startReview}>
          {me.user.hasPin ? "Review transfer" : "Set PIN & review transfer"}
        </button>
      </div>

      {pinSetup && (
        <Modal title="Set transaction PIN" onClose={() => setPinSetup(false)}>
          <SetPinInline token={token}
            onDone={() => { setPinSetup(false); setReview(true); }}
            onCancel={() => setPinSetup(false)} />
        </Modal>
      )}
      {review && selected && (
        <Modal title="Confirm with PIN" onClose={() => { if (!send.isPending) setReview(false); }}>
          <div className="space-y-4 text-sm">
            <ErrorNote text={err} />
            <div className="flex items-center gap-3">
              <Avatar name={selected.name} size={48} />
              <div>
                <p className="text-base font-extrabold">{selected.name}</p>
                <p className="num" style={{ color: "var(--dim)" }}>
                  @{selected.username} · {selected.walletId}
                </p>
              </div>
            </div>
            {[
              ["Amount", fmtPKR(amtPaisa)],
              ["Your balance after", fmtPKR(me.balancePaisa - amtPaisa)],
              ...(note ? [["Note", note] as [string, string]] : []),
            ].map(([k, v]) => (
              <p key={k} className="flex justify-between gap-4">
                <span style={{ color: "var(--dim)" }}>{k}</span><b className="num text-right">{v}</b>
              </p>
            ))}
            <Field label="Transaction PIN">
              <input className="input num text-center text-xl tracking-[0.4em]" aria-label="Transaction PIN"
                inputMode="numeric" type="password" value={pin} autoFocus
                disabled={send.isPending}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && pin.length >= 4 && !send.isPending) {
                    setErr(""); send.mutate();
                  }
                }}
                placeholder="••••" />
            </Field>
            <button type="button" className="btn-primary w-full"
              disabled={pin.length < 4 || send.isPending}
              onClick={() => { setErr(""); send.mutate(); }}>
              {send.isPending ? "Sending… please wait" : `Send ${fmtPKR(amtPaisa)}`}
            </button>
            <button type="button" className="btn-ghost w-full" disabled={send.isPending}
              onClick={() => setReview(false)}>
              {send.isPending ? "Payment in progress — do not close" : "Cancel"}
            </button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function ReceiveMoney({ me }: { me: Me }) {
  const [requestAmount, setRequestAmount] = useState("");
  const amt = Number(requestAmount);
  const payload = `securewallet:pay?to=${me.user.walletId}&name=${encodeURIComponent(me.user.name)}`
    + (amt > 0 ? `&amount=${amt}` : "");
  return (
    <Card>
      <SectionTitle>Receive money</SectionTitle>
      <div className="text-center">
        <QrView value={payload} />
        <p className="mt-3 text-lg font-extrabold">{me.user.name}</p>
        <p className="num font-bold" style={{ color: "var(--accent)" }}>{me.user.walletId}</p>
        {amt > 0 && (
          <p className="num mt-1 font-extrabold" style={{ color: "var(--accent2)" }}>
            Requesting PKR {amt.toLocaleString("en-PK", { minimumFractionDigits: 2 })}
          </p>
        )}
        <p className="mx-auto mt-2 max-w-sm text-sm" style={{ color: "var(--dim)" }}>
          Anyone with SecureWallet can scan this QR or enter your wallet ID to send you PKR instantly.
        </p>
        <div className="mx-auto mt-4 max-w-xs text-left">
          <Field label="Request a specific amount (optional, PKR)">
            <input className="input num" aria-label="Requested amount in PKR" inputMode="decimal"
              value={requestAmount} onChange={(e) => setRequestAmount(e.target.value)}
              placeholder="0.00" />
          </Field>
        </div>
        <div className="mx-auto mt-4 max-w-sm rounded-2xl p-3" style={{ background: "var(--surface2)" }}>
          <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--dim)" }}>
            Your wallet ID — share this to get paid
          </p>
          <p className="num mt-1 text-2xl font-extrabold tracking-wide" style={{ color: "var(--accent)" }}>
            {me.user.walletId}
          </p>
          <p className="text-sm" style={{ color: "var(--dim)" }}>@{me.user.username}</p>
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <CopyBtn value={me.user.walletId} label="Copy wallet ID" />
          <CopyBtn value={payload} label="Copy payment link" />
          <button type="button" className="btn-ghost inline-flex items-center gap-2"
            aria-label="Share my wallet ID"
            onClick={async () => {
              const text = `Pay me on SecureWallet — wallet ID ${me.user.walletId} (${me.user.name}). Search it in Send Money.`;
              try {
                if (navigator.share) await navigator.share({ title: "My SecureWallet ID", text });
                else await navigator.clipboard.writeText(text);
              } catch { /* cancelled */ }
            }}>
            <Share2 size={16} /> Share my ID
          </button>
        </div>
      </div>
    </Card>
  );
}

export function MoneyRequestForm({ token, me, kind, go }: { token: string; me: Me; kind: "deposit" | "withdrawal"; go?: (p: string, preset?: string) => void }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState(kind === "deposit" ? "Bank transfer" : "Bank account");
  const [details, setDetails] = useState("");
  const [pin, setPin] = useState("");
  const [pinSetup, setPinSetup] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const submit = useMutation({
    mutationFn: () => api.createMoneyRequest({
      token, kind, amountPaisa: Math.round(Number(amount) * 100),
      method, details, pin: kind === "withdrawal" ? pin : undefined,
    }),
    onSuccess: (r) => {
      setMsg(r.message); setErr(""); setAmount(""); setDetails(""); setPin("");
      qc.invalidateQueries({ queryKey: ["my-requests"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  const mine = useQuery({
    queryKey: ["my-requests", token],
    queryFn: () => api.myMoneyRequests({ token }),
  });
  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle>{kind === "deposit" ? "Add money (deposit)" : "Withdraw money"}</SectionTitle>
        <div className="space-y-4">
          <NotConfigured
            title={kind === "deposit" ? "Instant deposit" : "Instant withdrawal"}
            missing={[
              "A payment provider / bank payout integration with API credentials and webhooks",
              kind === "deposit"
                ? "Until then: submit a request below; the operator verifies your real payment and credits your wallet."
                : "Until then: submit a request below; the operator reviews, pays out, and only then is your balance deducted.",
            ]}
          />
          <ErrorNote text={err} /><OkNote text={msg} />
          {kind === "deposit" && (
            <InstantDeposit token={token} amount={amount}
              onError={setErr} onMsg={setMsg} />
          )}
          <Field label="Amount (PKR)" hint={kind === "withdrawal" ? `Available: ${fmtPKR(me.balancePaisa)}` : undefined}>
            <input className="input num" aria-label="Amount in PKR" inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
          <Field label={kind === "deposit" ? "How will you pay?" : "Payout method"}>
            <IconSelect label="Method" value={method} searchable={false}
              options={(kind === "deposit"
                ? ["Bank transfer", "Mobile wallet transfer", "Cash deposit"]
                : ["Bank account", "Mobile wallet"]
              ).map((m) => ({
                value: m, label: m,
                sub: m.includes("Bank") ? "Any Pakistani bank / IBAN"
                  : m.includes("Mobile") ? "JazzCash / Easypaisa number" : "Verified by operator",
                icon: <span className="flex h-9 w-9 items-center justify-center rounded-full text-white"
                  style={{ background: m.includes("Bank") ? "#2563eb" : m.includes("Mobile") ? "#0ea47a" : "#d97706" }}>
                  {m.includes("Bank") ? <Landmark size={17} /> : m.includes("Mobile") ? <MonitorSmartphone size={17} /> : <Wallet size={17} />}
                </span>,
              }))}
              onChange={setMethod} />
          </Field>
          <Field label={kind === "deposit" ? "Payment reference / details" : "Account details for payout"}>
            <textarea {...FIELDS.createMoneyRequest.details} className="input" aria-label="Details" value={details} rows={3}
              onChange={(e) => setDetails(e.target.value)}
              placeholder={kind === "deposit"
                ? "e.g. Sent from my bank, ref TXN123, on 31 Dec"
                : "Bank name, account title, IBAN / account number"} />
          </Field>
          {kind === "withdrawal" && Number(amount) > 0
            && Math.round(Number(amount) * 100) > me.balancePaisa && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold"
              style={{ color: "var(--error)", background: "color-mix(in srgb, var(--error) 12%, transparent)" }}
              role="alert">
              <span className="flex-1">
                Insufficient balance: you have {fmtPKR(me.balancePaisa)} available to withdraw.
              </span>
              {go && (
                <button type="button" className="btn-primary !min-h-9 !px-3 text-sm"
                  aria-label="Add money instead" onClick={() => go("deposit")}>Add money</button>
              )}
            </div>
          )}
          {kind === "withdrawal" && (me.user.hasPin ? (
            <Field label="Transaction PIN">
              <input className="input num" aria-label="Transaction PIN" type="password" inputMode="numeric"
                value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••" />
            </Field>
          ) : (
            <button type="button" className="btn-ghost w-full" aria-label="Set transaction PIN"
              onClick={() => setPinSetup(true)}>
              <span className="inline-flex items-center gap-2">
                <ShieldCheck size={16} /> Set transaction PIN to continue
              </span>
            </button>
          ))}
          {pinSetup && (
            <Modal title="Set transaction PIN" onClose={() => setPinSetup(false)}>
              <SetPinInline token={token} onDone={() => setPinSetup(false)}
                onCancel={() => setPinSetup(false)} />
            </Modal>
          )}
          <button type="button" className="btn-primary w-full"
            disabled={!(Number(amount) > 0) || submit.isPending || (kind === "withdrawal" && pin.length < 4)}
            onClick={() => submit.mutate()}>
            {submit.isPending ? "Submitting…" : `Submit ${kind} request`}
          </button>
        </div>
      </Card>
      <Card>
        <SectionTitle>Your requests</SectionTitle>
        {mine.data?.requests.length === 0 && <Empty text="No requests yet." />}
        <div className="space-y-2">
          {mine.data?.requests.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl p-3"
              style={{ background: "var(--surface2)" }}>
              <div>
                <p className="font-bold capitalize">{r.kind} · <span className="num">{fmtPKR(r.amountPaisa)}</span></p>
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  {r.method} · {fmtDate(r.createdAt)}{r.adminNote ? ` · ${r.adminNote}` : ""}
                </p>
              </div>
              <StatusPill status={r.status} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}


function InstantDeposit({ token, amount, onError, onMsg }: {
  token: string; amount: string;
  onError: (m: string) => void; onMsg: (m: string) => void;
}) {
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const checkout = useMutation({
    mutationFn: (provider: "safepay" | "payfast") => api.fiatCheckout({
      token, provider, amountPaisa: Math.round(Number(amount) * 100),
    }),
    onSuccess: (r) => {
      onMsg(r.message);
      if (r.url) window.open(r.url, "_blank", "noopener");
    },
    onError: (e) => onError(errText(e)),
  });
  if (!statusQ.data?.safepay && !statusQ.data?.payfast) return null;
  return (
    <div className="space-y-2 rounded-2xl p-3.5" style={{ background: "var(--surface2)" }}>
      <p className="font-extrabold">Instant deposit</p>
      <p className="text-sm" style={{ color: "var(--dim)" }}>
        Enter the amount below, then pay through the provider checkout. Balance
        credits only after the provider confirms payment.
      </p>
      <div className="flex flex-wrap gap-2">
        {statusQ.data?.safepay && (
          <button type="button" className="btn-primary" aria-label="Deposit instantly with Safepay"
            disabled={checkout.isPending || !(Number(amount) >= 100)}
            onClick={() => checkout.mutate("safepay")}>
            {checkout.isPending ? "Opening Safepay…" : "Pay with Safepay"}
          </button>
        )}
        {statusQ.data?.payfast && (
          <button type="button" className="btn-primary" aria-label="Deposit instantly with PayFast"
            disabled={checkout.isPending || !(Number(amount) >= 100)}
            onClick={() => checkout.mutate("payfast")}>
            {checkout.isPending ? "Opening PayFast…" : "Pay with PayFast"}
          </button>
        )}
      </div>
    </div>
  );
}

function EmailOtpCard({ token, me }: { token: string; me: Me }) {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const request = useMutation({
    mutationFn: () => api.requestEmailOtp({ token }),
    onSuccess: (r) => { setMsg(r.message); setErr(""); },
    onError: (e) => setErr(errText(e)),
  });
  const verify = useMutation({
    mutationFn: () => api.verifyEmailOtp({ token, code }),
    onSuccess: (r) => {
      setMsg(r.message); setErr(""); setCode("");
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => setErr(errText(e)),
  });
  return (
    <Card>
      <SectionTitle right={<ShieldCheck size={18} style={{ color: "var(--accent2)" }} />}>
        Email verification (OTP)
      </SectionTitle>
      <div className="space-y-3">
        <ErrorNote text={err} /><OkNote text={msg} />
        {me.user.emailVerified ? (
          <p className="text-sm font-semibold" style={{ color: "var(--success)" }}>
            {me.user.email} is verified.
          </p>
        ) : statusQ.data?.emailOtp ? (
          <>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              We email a 6-digit code to {me.user.email}. It expires in 10 minutes.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className="btn-primary" aria-label="Send email verification code"
                disabled={request.isPending} onClick={() => request.mutate()}>
                {request.isPending ? "Sending…" : "Send code to my email"}
              </button>
              <input className="input num flex-1 text-center text-lg tracking-[0.35em]"
                aria-label="Email verification code" inputMode="numeric" value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456" />
              <button type="button" className="btn-ghost" aria-label="Verify email code"
                disabled={code.length !== 6 || verify.isPending}
                onClick={() => verify.mutate()}>
                Verify
              </button>
            </div>
          </>
        ) : (
          <NotConfigured title="Email OTP" missing={[
            "A connected email provider (Resend or SendGrid) with a verified sender domain — configured by the platform operator",
            "Until then, password reset uses your one-time recovery code",
            "Until then your recovery code (shown at signup) protects password reset — keep it safe",
          ]} />
        )}
      </div>
    </Card>
  );
}

export function NotificationsPage({ token }: { token: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["notifications", token],
    queryFn: () => api.notifications({ token }),
  });
  const mark = useMutation({
    mutationFn: () => api.markNotificationsRead({ token }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: () => undefined,
  });
  return (
    <div className="rise space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
          {q.data?.notifications.filter((n) => !n.isRead).length ?? 0} unread
        </p>
        <button type="button" className="btn-ghost !min-h-9 inline-flex items-center gap-1.5 !px-3 text-sm"
          onClick={() => mark.mutate()}>
          <CheckCheck size={15} /> Mark all read
        </button>
      </div>
      {q.isPending && <Empty text="Loading notifications…" />}
      {q.data?.notifications.length === 0 && <Empty text="No notifications yet." />}
      {q.data?.notifications.map((n) => (
        <Card key={n.id} className="!p-4">
          <div className="flex gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
              style={{
                color: n.isRead ? "var(--dim)" : "var(--accent)",
                background: "color-mix(in srgb, var(--accent) 12%, transparent)",
              }}>
              <Bell size={17} />
            </span>
            <div className="min-w-0">
              <p className="font-bold">{n.title}{!n.isRead && <span className="ml-2 rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: "var(--accent)" }}>NEW</span>}</p>
              <p className="break-words text-sm" style={{ color: "var(--dim)" }}>{n.body}</p>
              <p className="mt-0.5 text-xs" style={{ color: "var(--dim)" }}>{fmtDate(n.createdAt)}</p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export interface Prefs {
  theme?: "system" | "light" | "dark";
  language?: "en" | "ur";
  currency?: "PKR" | "USD";
  hideBalance?: boolean;
  notifyMoney?: boolean;
  notifySecurity?: boolean;
  notifyAnnouncements?: boolean;
  autoLockMinutes?: number; // 0 = off
  paymentSound?: boolean; // success popup sound, default on
}
export function parsePrefs(json: string): Prefs {
  try { return JSON.parse(json) as Prefs; } catch { return {}; }
}

export function ProfilePage({ token, me, onLogout, onLockNow }: {
  token: string; me: Me; onLogout: (all: boolean) => void; onLockNow?: () => void;
}) {
  const qc = useQueryClient();
  const prefs = parsePrefs(me.user.prefs);
  const [name, setName] = useState(me.user.name);
  const [country, setCountry] = useState(me.user.country || "PK");
  const [phone, setPhone] = useState(me.user.phone || "");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [curPass, setCurPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [pinPass, setPinPass] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinErr, setPinErr] = useState("");
  const [pinMsg, setPinMsg] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpUrl, setTotpUrl] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [totpErr, setTotpErr] = useState("");
  const [totpMsg, setTotpMsg] = useState("");
  const [disablePass, setDisablePass] = useState("");
  const [passErr, setPassErr] = useState("");
  const [passMsg, setPassMsg] = useState("");
  const invalidateMe = () => qc.invalidateQueries({ queryKey: ["me"] });
  const savePrefs = useMutation({
    mutationFn: (next: Prefs) => api.updateProfile({
      token,
      // A half-typed name must never block saving app-lock/theme prefs.
      name: name.trim().length >= 2 ? name : me.user.name,
      prefs: JSON.stringify({ ...prefs, ...next }),
      country, phone: phone.trim(),
    }),
    onSuccess: () => { setMsg("Preferences saved."); invalidateMe(); },
    onError: (e) => setErr(errText(e)),
  });
  const changePass = useMutation({
    mutationFn: () => api.changePassword({ token, currentPassword: curPass, newPassword: newPass }),
    onSuccess: () => { setPassMsg("Password changed. Other sessions were logged out."); setPassErr(""); setCurPass(""); setNewPass(""); },
    onError: (e) => { setPassErr(errText(e)); setPassMsg(""); },
  });
  const setPin = useMutation({
    mutationFn: async () => {
      const r = await api.setPin({ token, password: pinPass, pin: newPin });
      if (!r.ok) throw new Error(r.error ?? "PIN could not be saved. Please try again.");
      return r;
    },
    onSuccess: () => {
      setPinMsg("Transaction PIN set successfully. Use it to confirm payments and unlock the app.");
      setPinErr(""); setPinPass(""); setNewPin(""); setConfirmPin(""); invalidateMe();
    },
    onError: (e) => { setPinErr(errText(e)); setPinMsg(""); },
  });
  const setupTotp = useMutation({
    mutationFn: () => api.setupTotp({ token }),
    onSuccess: (r) => {
      setTotpSecret(r.secret); setTotpUrl(r.otpauthUrl);
      setTotpCode(""); setTotpErr(""); setTotpMsg("");
    },
    onError: (e) => { setTotpErr(errText(e)); setTotpMsg(""); },
  });
  const enableTotp = useMutation({
    mutationFn: () => api.enableTotp({ token, code: totpCode }),
    onSuccess: () => {
      setTotpMsg("Two-factor authentication is ON. Next login will ask for the authenticator code.");
      setTotpErr(""); setTotpSecret(""); setTotpUrl(""); setTotpCode(""); invalidateMe();
    },
    onError: (e) => { setTotpErr(errText(e)); setTotpMsg(""); },
  });
  const disableTotp = useMutation({
    mutationFn: () => api.disableTotp({ token, password: disablePass }),
    onSuccess: () => {
      setTotpMsg("Two-factor authentication disabled."); setTotpErr("");
      setDisablePass(""); invalidateMe();
    },
    onError: (e) => { setTotpErr(errText(e)); setTotpMsg(""); },
  });
  const sessions = useQuery({
    queryKey: ["sessions", token],
    queryFn: () => api.mySessions({ token }),
  });
  const revoke = useMutation({
    mutationFn: (sessionId: number) => api.revokeSession({ token, sessionId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
    onError: (e) => setErr(errText(e)),
  });

  return (
    <div className="rise space-y-4">
      <ErrorNote text={err} /><OkNote text={msg} />
      <Card>
        <SectionTitle right={<UserRound size={18} style={{ color: "var(--accent)" }} />}>Profile</SectionTitle>
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-full text-xl font-extrabold text-white"
              style={{ background: "linear-gradient(135deg,#2563eb,#10b981)" }}>
              {me.user.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="text-sm">
              <p className="text-base font-extrabold">{me.user.name}
                
              </p>
              <p style={{ color: "var(--dim)" }}>@{me.user.username} · {me.user.email}</p>
              <p className="num font-bold" style={{ color: "var(--accent)" }}>Wallet ID {me.user.walletId}</p>
              <p style={{ color: "var(--dim)" }}>
                {countryByCode(me.user.country || "PK").flag} {countryByCode(me.user.country || "PK").name}
                {me.user.phone ? ` · ${me.user.phone}` : ""} ·
                Email {me.user.emailVerified ? "verified" : "not verified (email provider not configured)"} ·
                joined {fmtDate(me.user.createdAt)}
              </p>
            </div>
          </div>
          <Field label="Full name">
            <input {...FIELDS.updateProfile.name} className="input" aria-label="Full name" value={name}
              onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Country" hint="Decides which local banks show in P2P trading.">
              <CountrySelect value={country} onChange={setCountry} label="Select your country" />
            </Field>
            <Field label="Phone number (optional)" hint="Kept for future verification.">
              <input {...FIELDS.updateProfile.phone} className="input num" aria-label="Phone number optional" type="tel" value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={`${countryByCode(country).dial} 300 1234567`} autoComplete="tel" />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Theme">
              <IconSelect label="Theme" value={prefs.theme ?? "system"} searchable={false}
                options={[
                  { value: "system", label: "System", sub: "Follow device", icon: <MonitorSmartphone size={20} /> },
                  { value: "light", label: "Light", icon: <Eye size={20} /> },
                  { value: "dark", label: "Dark", icon: <EyeOff size={20} /> },
                ]}
                onChange={(v) => savePrefs.mutate({ theme: v as Prefs["theme"] })} />
            </Field>
            <Field label="Language">
              <IconSelect label="Language" value={prefs.language ?? "en"} searchable={false}
                options={[
                  { value: "en", label: "English", icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#2563eb" }}>EN</span> },
                  { value: "ur", label: "Roman Urdu", sub: "Labels", icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#0a7a42" }}>UR</span> },
                ]}
                onChange={(v) => savePrefs.mutate({ language: v as Prefs["language"] })} />
            </Field>
            <Field label="Display currency">
              <IconSelect label="Display currency" value={prefs.currency ?? "PKR"} searchable={false}
                options={[
                  { value: "PKR", label: "PKR", sub: "Pakistani Rupee", icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#0a7a42" }}>Rs</span> },
                  { value: "USD", label: "USD", sub: "US Dollar", icon: <span className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold text-white" style={{ background: "#2563eb" }}>$</span> },
                ]}
                onChange={(v) => savePrefs.mutate({ currency: v as Prefs["currency"] })} />
            </Field>
          </div>
          <div className="space-y-2 text-sm font-semibold">
            {([
              ["notifyMoney", "Money notifications"],
              ["notifySecurity", "Security alerts"],
              ["notifyAnnouncements", "Announcements"],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" className="h-5 w-5" checked={prefs[key] !== false}
                  onChange={(e) => savePrefs.mutate({ [key]: e.target.checked })} />
                {label}
              </label>
            ))}
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-5 w-5" aria-label="Payment success sound"
                checked={prefs.paymentSound !== false && paymentSoundEnabled()}
                onChange={(e) => {
                  setPaymentSoundEnabled(e.target.checked);
                  savePrefs.mutate({ paymentSound: e.target.checked });
                }} />
              Payment success sound
            </label>
            <button type="button" className="btn-ghost w-fit"
              aria-label="Preview payment success popup and sound"
              onClick={() => showPaymentSuccess({
                detail: "This is how the popup looks when a payment completes.",
                preview: true,
              })}>
              Preview success popup &amp; sound
            </button>
          </div>
          <button type="button" className="btn-primary" disabled={savePrefs.isPending}
            onClick={() => savePrefs.mutate({})}>
            Save profile
          </button>
        </div>
      </Card>

      <Card>
        <SectionTitle right={<ShieldCheck size={18} style={{ color: "var(--accent2)" }} />}>
          Security settings
        </SectionTitle>
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="font-bold">
              Transaction PIN{" "}
              <span style={{ color: me.user.hasPin ? "var(--success)" : "var(--warning)" }}>
                {me.user.hasPin ? "— set ✓" : "— not set yet"}
              </span>
            </h3>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              4–6 digits. Confirms payments and unlocks the app. Avoid repeats
              and sequences like 1111, 1234, 4321 — those are rejected.
            </p>
            <ErrorNote text={pinErr} /><OkNote text={pinMsg} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Account password">
                <PasswordInput {...FIELDS.setPin.password} aria-label="Password for PIN" value={pinPass}
                  onChange={(e) => setPinPass(e.target.value)} autoComplete="current-password"
                  placeholder="Your login password" />
              </Field>
              <Field label="New PIN (4–6 digits)">
                <input {...FIELDS.setPin.pin} className="input num" aria-label="New PIN" type="password" inputMode="numeric"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••" />
              </Field>
              <Field label="Confirm PIN">
                <input className="input num" aria-label="Confirm new PIN" type="password" inputMode="numeric"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="••••" />
              </Field>
            </div>
            {confirmPin.length >= 4 && newPin !== confirmPin && (
              <ErrorNote text="PINs do not match. Type the same PIN in both PIN boxes." />
            )}
            <button type="button" className="btn-primary"
              disabled={!pinPass || newPin.length < 4 || newPin !== confirmPin || setPin.isPending}
              onClick={() => { setPinErr(""); setPinMsg(""); setPin.mutate(); }}>
              <span className="inline-flex items-center gap-2">
                <KeyRound size={15} /> {setPin.isPending ? "Saving PIN…" : me.user.hasPin ? "Change PIN" : "Set PIN"}
              </span>
            </button>
          </div>

          <div className="space-y-3">
            <h3 className="font-bold">
              Two-factor authentication (2FA){" "}
              <span style={{ color: me.user.totpEnabled ? "var(--success)" : "var(--warning)" }}>
                {me.user.totpEnabled ? "— on ✓" : "— off"}
              </span>
            </h3>
            <ErrorNote text={totpErr} /><OkNote text={totpMsg} />
            {!me.user.totpEnabled && !totpSecret && (
              <>
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  Protect login with a 6-digit code from Google Authenticator,
                  Authy, or any authenticator app.
                </p>
                <button type="button" className="btn-primary" disabled={setupTotp.isPending}
                  onClick={() => { setTotpErr(""); setTotpMsg(""); setupTotp.mutate(); }}>
                  {setupTotp.isPending ? "Preparing…" : "Set up authenticator app (2FA)"}
                </button>
              </>
            )}
            {totpSecret && !me.user.totpEnabled && (
              <div className="space-y-3">
                <ol className="list-decimal space-y-1 pl-5 text-sm" style={{ color: "var(--dim)" }}>
                  <li>Open Google Authenticator / Authy → tap + → Scan QR code.</li>
                  <li>Scan this QR code (or type the secret key below manually).</li>
                  <li>Enter the current 6-digit code from the app and tap Enable 2FA.</li>
                </ol>
                <div className="text-center">
                  <QrView value={totpUrl} size={180} />
                  <p className="num mt-2 break-all text-sm font-bold">
                    {totpSecret.replace(/(.{4})/g, "$1 ").trim()}
                  </p>
                  <div className="mt-2 flex justify-center">
                    <CopyBtn value={totpSecret} label="Copy secret key" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <input {...FIELDS.enableTotp.code} className="input num flex-1 text-center text-lg tracking-[0.3em]"
                    aria-label="Authenticator code"
                    inputMode="numeric" autoComplete="one-time-code" value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="123456" />
                  <button type="button" className="btn-primary"
                    disabled={totpCode.length !== 6 || enableTotp.isPending}
                    onClick={() => { setTotpErr(""); enableTotp.mutate(); }}>
                    {enableTotp.isPending ? "Checking…" : "Enable 2FA"}
                  </button>
                </div>
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  Code changes every 30 seconds. Do not tap setup again after
                  scanning — a new QR code makes the scanned one stop working.
                </p>
              </div>
            )}
            {me.user.totpEnabled && (
              <div className="space-y-3">
                <p className="text-sm" style={{ color: "var(--dim)" }}>
                  Login asks for the authenticator code. To turn 2FA off, enter
                  your account password here:
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <span className="min-w-0 flex-1"><PasswordInput {...FIELDS.disableTotp.password} aria-label="Password to disable 2FA"
                    autoComplete="current-password" value={disablePass}
                    onChange={(e) => setDisablePass(e.target.value)}
                    placeholder="Account password" /></span>
                  <button type="button" className="btn-ghost" style={{ color: "var(--error)" }}
                    disabled={!disablePass || disableTotp.isPending}
                    onClick={() => { setTotpErr(""); setTotpMsg(""); disableTotp.mutate(); }}>
                    {disableTotp.isPending ? "Disabling…" : "Disable 2FA"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h3 className="font-bold">Change password</h3>
            <ErrorNote text={passErr} /><OkNote text={passMsg} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Current password">
                <PasswordInput {...FIELDS.changePassword.currentPassword} aria-label="Current password" value={curPass}
                  onChange={(e) => setCurPass(e.target.value)} autoComplete="current-password" />
              </Field>
              <Field label="New password">
                <PasswordInput {...FIELDS.changePassword.newPassword} aria-label="New password" value={newPass}
                  onChange={(e) => setNewPass(e.target.value)} autoComplete="new-password" />
              </Field>
            </div>
            <button type="button" className="btn-ghost"
              disabled={!curPass || newPass.length < 8 || changePass.isPending}
              onClick={() => { setPassErr(""); setPassMsg(""); changePass.mutate(); }}>
              {changePass.isPending ? "Changing…" : "Change password"}
            </button>
          </div>
        </div>
      </Card>

      <AppLockCard token={token} me={me} prefs={prefs}
        onSavePrefs={(next) => savePrefs.mutateAsync(next)} onLockNow={onLockNow} />

      <EmailOtpCard token={token} me={me} />

      <SecurityActivity token={token} />

      <Card>
        <SectionTitle right={<MonitorSmartphone size={18} style={{ color: "var(--accent)" }} />}>
          Active sessions & devices
        </SectionTitle>
        {sessions.data?.sessions.length === 0 && <Empty text="No active sessions found." />}
        <div className="space-y-2">
          {sessions.data?.sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl p-3"
              style={{ background: "var(--surface2)" }}>
              <div className="min-w-0 text-sm">
                <p className="truncate font-bold">{s.current ? "This device" : s.device}</p>
                <p style={{ color: "var(--dim)" }}>
                  Since {fmtDate(s.createdAt)} · expires {fmtDate(s.expiresAt)}
                </p>
              </div>
              {!s.current && (
                <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                  aria-label={`Revoke session ${s.id}`} onClick={() => revoke.mutate(s.id)}>
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" className="btn-ghost flex-1" onClick={() => onLogout(false)}>
            Log out
          </button>
          <button type="button" className="btn-ghost flex-1" style={{ color: "var(--error)" }}
            onClick={() => onLogout(true)}>
            Log out from all devices
          </button>
        </div>
      </Card>
    </div>
  );
}

function AppLockCard({ token, me, prefs, onSavePrefs, onLockNow }: {
  token: string; me: Me; prefs: Prefs;
  onSavePrefs: (next: Prefs) => Promise<unknown>; onLockNow?: () => void;
}) {
  const qc = useQueryClient();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const autoLock = prefs.autoLockMinutes ?? 0;
  const [choice, setChoice] = useState(autoLock);
  const [saving, setSaving] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  useEffect(() => { setChoice(autoLock); }, [autoLock]);
  useEffect(() => { void biometricSupported().then(setSupported); }, []);
  const devices = useQuery({
    queryKey: ["biometrics", token],
    queryFn: () => api.myBiometrics({ token }),
  });
  const enroll = useMutation({
    mutationFn: async () => {
      const credentialId = await enrollBiometric(me.user.email,
        devices.data?.devices.map((d) => d.credentialId) ?? []);
      return api.registerBiometric({
        token, credentialId,
        label: navigator.userAgent.includes("Android") ? "Android device"
          : /iPhone|iPad/.test(navigator.userAgent) ? "iPhone / iPad" : "This device",
      });
    },
    onSuccess: () => {
      setMsg("Biometric unlock enabled on this device.");
      setErr("");
      qc.invalidateQueries({ queryKey: ["biometrics"] });
    },
    onError: (e) => setErr(biometricErrorText(e, "enrollment")),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removeBiometric({ token, id }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["biometrics"] }),
    onError: (e) => setErr(errText(e)),
  });
  const saveLock = async () => {
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      await onSavePrefs({ autoLockMinutes: choice });
      setMsg(choice > 0
        ? `App lock is ON. SecureWallet locks after ${choice} minute${choice === 1 ? "" : "s"} of inactivity, when reopened, and after time in the background. Unlock with your ${me.user.hasPin ? "PIN, password" : "password"}${(devices.data?.devices.length ?? 0) > 0 ? " or fingerprint/face" : ""}. Tap “Lock now” to test it.`
        : "App lock is OFF. The app will stay open until you log out.");
    } catch (e) {
      setErr(`App lock could not be saved: ${errText(e)}`);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <SectionTitle right={<LockKeyhole size={18} style={{ color: "var(--accent)" }} />}>
        App lock & biometric unlock
      </SectionTitle>
      <div className="space-y-4">
        <p className="font-bold">
          App lock{" "}
          <span style={{ color: autoLock > 0 ? "var(--success)" : "var(--warning)" }}>
            {autoLock > 0 ? `— ON, locks after ${autoLock} min ✓` : "— off"}
          </span>
        </p>
        <ErrorNote text={err} /><OkNote text={msg} />
        {!me.user.hasPin && (
          <div className="rounded-2xl p-3.5" style={{ background: "var(--surface2)" }}>
            <p className="text-sm font-semibold">
              Set a transaction PIN first for quick unlock — otherwise the
              lock screen asks for your full password every time.
            </p>
            <button type="button" className="btn-primary mt-2.5" onClick={() => setPinOpen(true)}>
              Set transaction PIN
            </button>
            {pinOpen && (
              <Modal title="Set transaction PIN" onClose={() => setPinOpen(false)}>
                <SetPinInline token={token} onDone={() => setPinOpen(false)}
                  onCancel={() => setPinOpen(false)} />
              </Modal>
            )}
          </div>
        )}
        <Field label="Auto-lock after inactivity"
          hint="Choose a time, then tap Save app lock. The lock also applies when you reopen SecureWallet.">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Auto-lock after inactivity">
            {[0, 1, 5, 15, 30].map((m) => (
              <button key={m} type="button" role="radio" aria-checked={choice === m}
                className="chip !min-h-11 !px-4 text-sm" data-active={choice === m}
                aria-label={m === 0 ? "App lock off" : `Auto-lock after ${m} minutes`}
                onClick={() => setChoice(m)}>
                {m === 0 ? "Off" : `${m} min`}
              </button>
            ))}
          </div>
        </Field>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button type="button" className="btn-primary flex-1" disabled={saving}
            onClick={() => void saveLock()}>
            {saving ? "Saving app lock…" : "Save app lock"}
          </button>
          {onLockNow && (
            <button type="button" className="btn-ghost flex-1" onClick={onLockNow}>
              <span className="inline-flex items-center gap-2">
                <LockKeyhole size={15} /> Lock now (test)
              </span>
            </button>
          )}
        </div>
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 font-bold">
            <Fingerprint size={17} style={{ color: "var(--accent2)" }} />
            Fingerprint / face unlock (WebAuthn)
          </h3>
          {supported === null && <p className="text-sm" style={{ color: "var(--dim)" }}>Checking this device…</p>}
          {supported === false && (
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              Not supported on this device/browser: no platform authenticator
              (fingerprint/face) is available here, or the page is not in a secure
              context. PIN/password unlock still protects the app. On a phone with
              fingerprint/face unlock, open SecureWallet there and enable it.
            </p>
          )}
          {supported && (
            <>
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                Your fingerprint/face never leaves this device — SecureWallet stores
                only the device credential ID. PIN/password unlock always remains available.
              </p>
              <button type="button" className="btn-ghost" disabled={enroll.isPending}
                onClick={() => { setErr(""); enroll.mutate(); }}>
                <span className="inline-flex items-center gap-2">
                  <Fingerprint size={15} />
                  {enroll.isPending ? "Waiting for fingerprint/face…" : "Enable biometric unlock on this device"}
                </span>
              </button>
            </>
          )}
          {(devices.data?.devices.length ?? 0) > 0 && (
            <div className="space-y-2">
              {devices.data?.devices.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-3 rounded-xl p-3"
                  style={{ background: "var(--surface2)" }}>
                  <div className="text-sm">
                    <p className="font-bold">{d.label}</p>
                    <p style={{ color: "var(--dim)" }}>Enrolled {fmtDate(d.createdAt)}</p>
                  </div>
                  <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                    aria-label={`Remove biometric device ${d.label}`}
                    onClick={() => remove.mutate(d.id)}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

function SecurityActivity({ token }: { token: string }) {
  const q = useQuery({
    queryKey: ["security-events", token],
    queryFn: () => api.mySecurityEvents({ token }),
  });
  return (
    <Card>
      <SectionTitle right={<ShieldCheck size={18} style={{ color: "var(--accent2)" }} />}>
        Security activity
      </SectionTitle>
      {q.isPending && <Empty text="Loading your security activity…" />}
      {q.data?.events.length === 0 && (
        <Empty text="No security events yet. Logins, PIN/2FA changes and failed attempts will appear here." />
      )}
      <div className="space-y-2">
        {q.data?.events.slice(0, 15).map((e) => (
          <div key={e.id} className="rounded-xl p-3" style={{ background: "var(--surface2)" }}>
            <p className="text-sm font-bold capitalize">{e.kind.replace(/_/g, " ")}</p>
            <p className="text-sm" style={{ color: "var(--dim)" }}>{e.detail}</p>
            <p className="text-xs" style={{ color: "var(--dim)" }}>{fmtDate(e.createdAt)}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
        Recovery code: the one-time code shown at signup resets your password.
        Email OTP is not configured yet (no email provider connected), so keep that code safe. SecureWallet never asks for a seed
        phrase or private key.
      </p>
    </Card>
  );
}


export { Eye, EyeOff, History, Landmark, QrCode, shortAddr, networkByKey };
