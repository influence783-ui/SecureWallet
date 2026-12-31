import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { Check, ChevronDown, Copy, Eye, EyeOff, Search, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { COIN_ICONS } from "./icons";
import { NETWORK_ICONS, networkByKey, tokenByKey } from "../../server/src/catalog";

export function fmtPKR(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function fmtUSD(v: number): string {
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function fmtPrice(v: number): string {
  if (v >= 1000) return fmtUSD(v);
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(4)}`;
}
export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("en-PK", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}
export function shortAddr(a: string): string {
  return a.length > 18 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="SecureWallet logo">
      <defs>
        <linearGradient id="swg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <path d="M24 3 41 9v13c0 11-7.4 19.4-17 23C14.4 41.4 7 33 7 22V9Z" fill="url(#swg)" />
      <rect x="14" y="19" width="20" height="14" rx="3.5" fill="#fff" opacity="0.95" />
      <circle cx="29.5" cy="26" r="2.4" fill="#0b1b3a" />
      <path d="M17 19v-2.2A7 7 0 0 1 31 14" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}

export function CoinBadge({ symbol, color, size = 40 }: { symbol: string; color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold text-white"
      style={{
        width: size, height: size, background: color,
        fontSize: symbol.length > 3 ? size * 0.26 : size * 0.34,
        textShadow: "0 1px 2px rgba(0,0,0,.35)",
      }}
    >
      {symbol.slice(0, 4)}
    </span>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`card p-4 sm:p-5 ${className}`}>{children}</section>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-bold sm:text-lg">{children}</h2>
      {right}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs" style={{ color: "var(--dim)" }}>{hint}</span>}
    </label>
  );
}

/**
 * Password field with an eye show/hide toggle, so the user can check
 * exactly what they typed. No autocapitalize/autocorrect — a phone
 * keyboard must never silently change a password.
 */
export function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  const { className = "", ...rest } = props;
  const label = props["aria-label"] ?? "Password";
  return (
    <span className="relative block">
      <input
        {...rest}
        className={`input pr-12 ${className.replace(/\binput\b/g, "").trim()}`}
        type={show ? "text" : "password"}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <button
        type="button"
        aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        aria-pressed={show}
        title={show ? "Hide password" : "Show password"}
        className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg transition hover:opacity-80 active:scale-90"
        style={{ color: show ? "var(--accent)" : "var(--dim)" }}
        onClick={() => setShow(!show)}
      >
        {show ? <EyeOff size={20} /> : <Eye size={20} />}
      </button>
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    confirmed: ["Confirmed", "var(--success)"],
    approved: ["Approved", "var(--success)"],
    pending: ["Pending", "var(--warning)"],
    pending_confirmation: ["Pending confirmation", "var(--warning)"],
    processing: ["Processing", "var(--warning)"],
    initiated: ["Initiated", "var(--warning)"],
    awaiting_authorization: ["Awaiting authorization", "var(--warning)"],
    failed: ["Failed", "var(--error)"],
    rejected: ["Rejected", "var(--error)"],
    active: ["Active", "var(--success)"],
    suspended: ["Suspended", "var(--error)"],
  };
  const [label, color] = map[status] ?? [status, "var(--dim)"];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

export function ChangePill({ value }: { value: number | null }) {
  if (value == null) return <span style={{ color: "var(--dim)" }}>—</span>;
  const up = value >= 0;
  return (
    <span className="num text-sm font-bold" style={{ color: up ? "var(--success)" : "var(--error)" }}>
      {up ? "▲" : "▼"} {Math.abs(value).toFixed(2)}%
    </span>
  );
}

/**
 * Compact provider-activation banner: the feature screen stays fully usable
 * (live prices, amounts, review); only execution waits for the real provider.
 * Exact requirements live in a tidy collapsible, not an error wall.
 */
export function NotConfigured({ title, missing }: { title: string; missing: string[] }) {
  return (
    <div className="rounded-2xl px-3.5 py-3"
      style={{ background: "color-mix(in srgb, var(--warning) 10%, transparent)" }}>
      <p className="flex items-center gap-2 text-sm font-bold" style={{ color: "var(--warning)" }}>
        <TriangleAlert size={16} className="shrink-0" />
        {title} activates after the provider is connected
      </p>
      <p className="mt-0.5 text-sm" style={{ color: "var(--dim)" }}>
        Everything on this screen is live and real. Execution is never simulated —
        it switches on once the provider below is connected and tested.
      </p>
      <details className="mt-1.5">
        <summary className="cursor-pointer text-sm font-bold" style={{ color: "var(--accent)" }}>
          What is needed to activate
        </summary>
        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm" style={{ color: "var(--dim)" }}>
          {missing.map((m) => <li key={m}>{m}</li>)}
        </ul>
      </details>
    </div>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2)
    .map((w) => w.slice(0, 1).toUpperCase()).join("") || "?";
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) % 360;
  return (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full font-extrabold text-white"
      style={{
        width: size, height: size, fontSize: size * 0.36,
        background: `linear-gradient(135deg, hsl(${hash} 65% 42%), hsl(${(hash + 60) % 360} 65% 38%))`,
      }}>
      {initials}
    </span>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed p-6 text-center text-sm"
      style={{ borderColor: "var(--border)", color: "var(--dim)" }}>
      {text}
    </div>
  );
}

export function CopyBtn({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn-ghost inline-flex items-center gap-2" aria-label={`${label}: ${value}`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); }
        catch { setDone(false); }
      }}>
      {done ? <Check size={16} /> : <Copy size={16} />} {done ? "Copied" : label}
    </button>
  );
}

export function QrView({ value, size = 220 }: { value: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && value) {
      QRCode.toCanvas(ref.current, value, { width: size, margin: 2 }).catch(() => undefined);
    }
  }, [value, size]);
  return (
    <div className="inline-block rounded-2xl bg-white p-3">
      <canvas ref={ref} width={size} height={size} aria-label={`QR code for ${value}`} />
    </div>
  );
}

export function Modal({ title, onClose, children }: {
  title: string; onClose: () => void; children: ReactNode;
}) {
  // Portal to <body>: page wrappers use the .rise entrance animation, whose
  // transform makes them the containing block for fixed descendants — a modal
  // rendered inside one gets a backdrop clipped to the card and taps land
  // wrong, so the payment screen looked frozen. Portalling keeps every
  // dialog truly full-screen and tappable.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="card rise max-h-[92dvh] w-full max-w-lg overflow-y-auto overflow-x-hidden rounded-b-none p-4 pb-safe sm:rounded-b-[var(--radius)] sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close dialog"
            className="btn-ghost !min-h-9 !px-2.5"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ErrorNote({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-xl px-3 py-2 text-sm font-semibold"
      style={{ color: "var(--error)", background: "color-mix(in srgb, var(--error) 12%, transparent)" }}>
      {text}
    </p>
  );
}
export function OkNote({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-semibold"
      style={{ color: "var(--success)", background: "color-mix(in srgb, var(--success) 12%, transparent)" }}>
      <ShieldCheck size={17} className="mt-0.5 shrink-0" /> {text}
    </p>
  );
}
export function errText(e: unknown): string {
  if (!(e instanceof Error)) return "Something went wrong. Please try again.";
  if (/connection error|failed to fetch|networkerror|load failed/i.test(e.message)) {
    return "Connection problem reaching the SecureWallet server — this is a network issue, not your account. Check your internet, wait a few seconds, and tap again. Your account and money are safe.";
  }
  const generic = /^(something went wrong|the app is busy)/i.test(e.message.trim());
  if (!generic) return e.message;
  // The runtime masks server crashes behind a generic message but keeps the
  // real server reply in `detail` — surface that specific reason instead.
  const detail = (e as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail) {
    const jsonStart = detail.indexOf("{");
    if (jsonStart >= 0) {
      try {
        const body = JSON.parse(detail.slice(jsonStart)) as { error?: unknown };
        const raw = typeof body.error === "string" ? body.error
          : (body.error as { message?: unknown } | undefined)?.message;
        if (typeof raw === "string" && raw.trim()) {
          return raw.replace(/^Error:\s*/, "").split("\n")[0]?.slice(0, 300) ?? e.message;
        }
      } catch { /* fall through to the generic message */ }
    }
  }
  return e.message;
}

export function fmtCompact(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v);
}

/** Real official coin/token logo (owned local bytes). */
export function CoinIcon({ coinId, name, size = 40 }: { coinId: string; name?: string; size?: number }) {
  const src = COIN_ICONS[coinId];
  if (!src) return <CoinBadge symbol={(name ?? coinId).slice(0, 4).toUpperCase()} color="#2563eb" size={size} />;
  return (
    <img src={src} alt={name ? `${name} logo` : ""} width={size} height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, background: "#fff", boxShadow: "0 0 0 1px var(--border)" }} />
  );
}

/** Real official blockchain network logo. */
export function NetworkIcon({ networkKey, size = 40 }: { networkKey: string; size?: number }) {
  const net = networkByKey(networkKey);
  const iconKey = NETWORK_ICONS[networkKey];
  if (!iconKey) return <CoinBadge symbol={net?.native ?? "?"} color={net?.color ?? "#888"} size={size} />;
  return <CoinIcon coinId={iconKey} name={net?.name ?? networkKey} size={size} />;
}

/** Token logo with its network logo as a corner badge (like real wallets). */
export function TokenIcon({ tokenKey, size = 42 }: { tokenKey: string; size?: number }) {
  const t = tokenByKey(tokenKey);
  if (!t) return <CoinBadge symbol="?" color="#888" size={size} />;
  const badge = Math.max(16, Math.round(size * 0.42));
  const showBadge = NETWORK_ICONS[t.networkKey] !== t.coinId;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <CoinIcon coinId={t.coinId} name={t.name} size={size} />
      {showBadge && (
        <span className="absolute -bottom-0.5 -right-0.5 rounded-full" style={{ boxShadow: "0 0 0 2px var(--surface)" }}>
          <NetworkIcon networkKey={t.networkKey} size={badge} />
        </span>
      )}
    </span>
  );
}

export interface IconOption {
  value: string;
  label: string;
  sub?: string;
  right?: string;
  icon?: ReactNode;
  keywords?: string;
}

/**
 * Custom dropdown with a real icon on every option (native <select> cannot
 * show logos). Searchable when there are many options.
 */
export function IconSelect({ label, value, options, onChange, searchable }: {
  label: string; value: string; options: IconOption[];
  onChange: (v: string) => void; searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];
  const showSearch = searchable ?? options.length > 6;
  const list = options.filter((o) =>
    `${o.label} ${o.sub ?? ""} ${o.keywords ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open ]);
  return (
    <div ref={rootRef} className="relative">
      <button type="button" aria-label={label} aria-haspopup="listbox" aria-expanded={open}
        className="input flex w-full items-center gap-3 text-left"
        onClick={() => { setOpen(!open); setQuery(""); }}>
        {selected?.icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{selected?.label ?? "Select"}</span>
          {selected?.sub && <span className="block truncate text-xs" style={{ color: "var(--dim)" }}>{selected.sub}</span>}
        </span>
        {selected?.right && <span className="num shrink-0 text-sm font-bold">{selected.right}</span>}
        <ChevronDown size={18} className="shrink-0" style={{ color: "var(--dim)", transform: open ? "rotate(180deg)" : undefined }} />
      </button>
      {open && (
        <div role="listbox" aria-label={label}
          className="card absolute inset-x-0 top-full z-50 mt-2 max-h-[65dvh] overflow-y-auto overflow-x-hidden p-1.5 shadow-2xl"
          style={{ background: "var(--surface)" }}>
          {showSearch && (
            <div className="relative mb-1.5">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--dim)" }} />
              <input className="input !min-h-10 pl-9" aria-label={`Search ${label}`} placeholder="Search…"
                value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            </div>
          )}
          {list.length === 0 && <p className="p-3 text-sm" style={{ color: "var(--dim)" }}>No matches.</p>}
          {list.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value}
              aria-label={o.label}
              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left"
              style={{ background: o.value === value ? "color-mix(in srgb, var(--accent) 12%, transparent)" : undefined }}
              onClick={() => { onChange(o.value); setOpen(false); }}>
              {o.icon}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{o.label}</span>
                {o.sub && <span className="block truncate text-xs" style={{ color: "var(--dim)" }}>{o.sub}</span>}
              </span>
              {o.right && <span className="num shrink-0 text-sm font-semibold" style={{ color: "var(--dim)" }}>{o.right}</span>}
              {o.value === value && <Check size={17} className="shrink-0" style={{ color: "var(--accent)" }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { COUNTRIES, bankByKey, countryByCode } from "../../server/src/banks";
import easypaisaLogo from "./assets/banks-easypaisa.png";
import jazzcashLogo from "./assets/banks-jazzcash.png";
import alfalahLogo from "./assets/banks-alfalah.png";

/** Country picker with flag — account country decides local P2P banks. */
export function CountrySelect({ value, onChange, label = "Country" }: {
  value: string; onChange: (code: string) => void; label?: string;
}) {
  return (
    <IconSelect label={label} value={value}
      options={COUNTRIES.map((c) => ({
        value: c.code,
        label: `${c.flag} ${c.name}`,
        sub: `${c.dial} · ${c.currency} · ${c.banks.length} local banks/wallets`,
        keywords: c.code,
        icon: <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl"
          style={{ background: "var(--surface2)" }} aria-hidden>{c.flag}</span>,
      }))}
      onChange={onChange} />
  );
}

const BANK_LOGOS: Record<string, string> = {
  easypaisa: easypaisaLogo,
  jazzcash: jazzcashLogo,
  "bank-alfalah": alfalahLogo,
};

/**
 * Bank/wallet logo: the real logo where supplied (Easypaisa, JazzCash,
 * Bank Alfalah), otherwise a brand-colour monogram badge.
 */
export function BankLogo({ bankKey, bankName, type, size = 34 }: {
  bankKey?: string; bankName?: string; type?: string; size?: number;
}) {
  const key = bankKey || (type === "jazzcash" || type === "easypaisa" ? type : "");
  const logo = key ? BANK_LOGOS[key] : undefined;
  if (logo) {
    return (
      <img src={logo} alt={`${bankName || key} logo`} width={size} height={size}
        className="shrink-0 rounded-full bg-white object-contain p-0.5"
        style={{ width: size, height: size }} />
    );
  }
  const entry = key ? bankByKey("PK", key) : undefined;
  if (entry) return <CoinBadge symbol={entry.short} color={entry.color} size={size} />;
  if (type === "wallet") return <CoinBadge symbol="W" color="#0f766e" size={size} />;
  const initials = (bankName || "Bank").split(/\s+/).map((x) => x[0]).join("").slice(0, 3).toUpperCase();
  return <CoinBadge symbol={initials || "B"} color="#2563eb" size={size} />;
}

export { countryByCode };
