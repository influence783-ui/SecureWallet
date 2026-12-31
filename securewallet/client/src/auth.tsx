import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeftRight, ArrowUpRight, Bell, CandlestickChart, Globe2, KeyRound, Landmark, Loader2,
  QrCode, ShieldCheck, Wallet,
} from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { Card, ChangePill, CopyBtn, CountrySelect, ErrorNote, Field, Logo, NetworkIcon, OkNote, PasswordInput, TokenIcon, countryByCode, errText, fmtPrice } from "./ui";
import { NETWORKS, TOKENS } from "../../server/src/catalog";

export interface LandingPrice { coinId: string; priceUsd: number; change24h: number | null }

type View = "welcome" | "register" | "login" | "forgot";

export function AuthScreens({ userCount, prices, onAuth }: {
  userCount: number;
  prices: LandingPrice[];
  onAuth: (token: string) => void;
}) {
  const [view, setView] = useState<View>("welcome");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [recovery, setRecovery] = useState("");
  const [pendingToken, setPendingToken] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [country, setCountry] = useState("PK");
  const [phone, setPhone] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [totp, setTotp] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");

  const device = typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 100) : "";

  const register = useMutation({
    mutationFn: () => api.register({ name, username, email, password, country, phone: phone.trim(), device }),
    onSuccess: (r) => { setRecovery(r.recoveryCode); setPendingToken(r.token); setErr(""); },
    onError: (e) => setErr(errText(e)),
  });
  const login = useMutation({
    mutationFn: () => api.login({ identifier: identifier.trim(), password, totp, device }),
    // A dropped connection must not read as "login broken": retry the
    // same call twice on connection-level failures only (never on a
    // real credential/TOTP answer from the server).
    retry: (count, e) => count < 2 && /connection|fetch|network|timeout|timed out|busy|502|503|504/i.test(errText(e)),
    retryDelay: (count) => 700 * (count + 1),
    onSuccess: (r) => onAuth(r.token),
    onError: (e) => {
      const msg = errText(e);
      if (msg.includes("TOTP_REQUIRED")) {
        setNeedsTotp(true);
        setErr(msg.replace(/^TOTP_REQUIRED:\s*/, ""));
      } else setErr(msg);
    },
  });
  const reset = useMutation({
    mutationFn: () => api.resetPassword({ email, recoveryCode, newPassword: password }),
    onSuccess: (r) => { setOk(r.message); setErr(""); },
    onError: (e) => setErr(errText(e)),
  });

  const submitRegister = (e: FormEvent) => {
    e.preventDefault(); setErr("");
    if (password !== confirm) { setErr("Passwords do not match."); return; }
    if (password.length < 8) { setErr("Password must be at least 8 characters."); return; }
    register.mutate();
  };

  if (recovery) {
    return (
      <Shell>
        <Card className="auth-card mx-auto max-w-md">
          <h2 className="text-xl font-extrabold">Save your recovery code</h2>
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            This one-time code is the only way to reset your password (no email provider is
            connected yet). Store it somewhere safe — it will not be shown again.
          </p>
          <p className="num mt-4 break-all rounded-xl p-4 text-center text-lg font-extrabold"
            style={{ background: "var(--surface2)", border: "1px dashed var(--accent)" }}>
            {recovery}
          </p>
          <div className="mt-4 flex gap-3">
            <CopyBtn value={recovery} label="Copy code" />
            <button type="button" className="btn-primary flex-1"
              onClick={() => onAuth(pendingToken)}>
              I saved it — open my wallet
            </button>
          </div>
        </Card>
      </Shell>
    );
  }

  if (view === "welcome") {
    const liveNetworks = NETWORKS.filter((n) => n.verified).length;
    return (
      <Shell>
        <div className="rise mx-auto max-w-3xl text-center">
          <div className="auth-logo flex justify-center"><Logo size={72} /></div>
          <h1 className="mt-4 text-3xl font-extrabold sm:text-4xl">SecureWallet</h1>
          <p className="mt-2 text-lg font-semibold" style={{ color: "var(--accent2)" }}>
            Your Money. Your Crypto. Your Control.
          </p>
          <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base" style={{ color: "var(--dim)" }}>
            A PKR digital wallet with instant P2P transfers, plus a multi-chain crypto
            portfolio with live prices and real mainnet balances for your own addresses.
          </p>
          {userCount === 0 && (
            <p className="mx-auto mt-4 max-w-xl rounded-xl px-4 py-3 text-sm font-semibold"
              style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", color: "var(--accent)" }}>
              No accounts exist yet. The first account created becomes the platform administrator.
            </p>
          )}
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <button type="button" className="btn-primary px-8" onClick={() => setView("register")}>
              Create account
            </button>
            <button type="button" className="btn-ghost px-8" onClick={() => setView("login")}>
              Log in
            </button>
          </div>
          {prices.length > 0 && (
            <div className="mt-8">
              <p className="mb-2 flex items-center justify-center gap-1.5 text-sm font-bold" style={{ color: "var(--dim)" }}>
                <CandlestickChart size={15} /> Live markets right now
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {["bitcoin:BTC", "ethereum:ETH", "ethereum:USDT", "bsc:BNB", "solana:SOL", "xrp:XRP"].map((key) => {
                  const t = TOKENS.find((x) => x.key === key);
                  const pr = t ? prices.find((x) => x.coinId === t.coinId) : undefined;
                  if (!t || !pr) return null;
                  return (
                    <span key={key} className="card inline-flex items-center gap-2 px-3 py-2">
                      <TokenIcon tokenKey={key} size={26} />
                      <b>{t.symbol}</b>
                      <span className="num font-bold">{fmtPrice(pr.priceUsd)}</span>
                      <ChangePill value={pr.change24h} />
                    </span>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5" aria-label="Supported networks">
                {NETWORKS.slice(0, 14).map((n) => (
                  <span key={n.key} title={n.name}><NetworkIcon networkKey={n.key} size={24} /></span>
                ))}
                <span className="text-xs font-semibold" style={{ color: "var(--dim)" }}>
                  {NETWORKS.length} networks in the directory
                </span>
              </div>
            </div>
          )}
          <div className="mt-10 grid gap-3 text-left sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: <Wallet size={20} />, t: "PKR P2P Wallet", d: "Send payment instantly by wallet ID, username, email, or QR — PIN-confirmed, double-entry ledger." },
              { icon: <CandlestickChart size={20} />, t: "Markets & Exchange", d: "Live prices, market cap, volume and charts for every coin, with real official logos — exchange at live rates." },
              { icon: <Globe2 size={20} />, t: `${liveNetworks} Verified Live Networks`, d: `Real mainnet balance reads verified on ${liveNetworks} networks; ${NETWORKS.length} listed in the directory, the rest clearly marked not configured or verification pending.` },
              { icon: <ShieldCheck size={20} />, t: "Real Security", d: "Hashed passwords, authenticator 2FA, transaction PIN, login lockout, audit logs. Never asks for seed phrases." },
            ].map((f) => (
              <Card key={f.t}>
                <span style={{ color: "var(--accent)" }}>{f.icon}</span>
                <h3 className="mt-2 font-bold">{f.t}</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>{f.d}</p>
              </Card>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-semibold" style={{ color: "var(--dim)" }}>
            <span className="inline-flex items-center gap-1.5"><ArrowUpRight size={15} /> Send payment</span>
            <span className="inline-flex items-center gap-1.5"><ArrowLeftRight size={15} /> Exchange</span>
            <span className="inline-flex items-center gap-1.5"><CandlestickChart size={15} /> Live markets</span>
            <span className="inline-flex items-center gap-1.5"><QrCode size={15} /> QR payments</span>
            <span className="inline-flex items-center gap-1.5"><Landmark size={15} /> Deposit / withdraw requests</span>
            <span className="inline-flex items-center gap-1.5"><Bell size={15} /> Instant notifications</span>
            <span className="inline-flex items-center gap-1.5"><KeyRound size={15} /> Non-custodial crypto</span>
          </div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <Card className="auth-card mx-auto max-w-md">
        <div className="mb-5 flex items-center gap-3">
          <Logo size={40} />
          <div>
            <h2 className="text-xl font-extrabold">
              {view === "register" ? "Create your account" : view === "login" ? "Welcome back" : "Reset password"}
            </h2>
            <p className="text-sm" style={{ color: "var(--dim)" }}>
              {view === "register" ? "Your PKR wallet is created instantly with a PKR 0 balance."
                : view === "login" ? "Log in to your SecureWallet."
                : "Use the recovery code you saved at signup."}
            </p>
          </div>
        </div>
        <div className="space-y-3">
          <ErrorNote text={err} />
          <OkNote text={ok} />
        </div>

        {view === "register" && (
          <form className="mt-4 space-y-4" onSubmit={submitRegister}>
            <Field label="Full name">
              <input {...FIELDS.register.name} className="input" aria-label="Full name" value={name} required
                onChange={(e) => setName(e.target.value)} placeholder="e.g. Ali Hassan" autoComplete="name" />
            </Field>
            <Field label="Username">
              <input {...FIELDS.register.username} className="input" aria-label="Username" value={username} required
                onChange={(e) => setUsername(e.target.value)} placeholder="letters, numbers, underscore" autoComplete="username" />
            </Field>
            <Field label="Country" hint="Your country decides which local banks show in P2P trading — Pakistan gets UBL, HBL, Bank Alfalah, Meezan, JazzCash, Easypaisa and more.">
              <CountrySelect value={country} onChange={setCountry} label="Select your country" />
            </Field>
            <Field label="Email" hint="Email verification is not configured yet (no email provider connected), so your account starts unverified.">
              <input {...FIELDS.register.email} className="input" aria-label="Email" type="email" value={email} required
                onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </Field>
            <Field label="Phone number (optional)"
              hint={`Optional — kept for future verification. ${countryByCode(country).flag} ${countryByCode(country).name} code is ${countryByCode(country).dial}.`}>
              <input {...FIELDS.register.phone} className="input num" aria-label="Phone number optional" type="tel" value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={`${countryByCode(country).dial} 300 1234567`} autoComplete="tel" />
            </Field>
            <Field label="Password" hint="At least 8 characters. Stored only as a salted PBKDF2 hash.">
              <PasswordInput {...FIELDS.register.password} aria-label="Password" value={password} required
                onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </Field>
            <Field label="Confirm password">
              <PasswordInput aria-label="Confirm password" value={confirm} required
                onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </Field>
            <button type="submit" className="btn-primary w-full" disabled={register.isPending}>
              {register.isPending ? "Creating account…" : "Create account"}
            </button>
          </form>
        )}

        {view === "login" && (
          <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); setErr(""); login.mutate(); }}>
            <Field label="Email or username">
              <input {...FIELDS.login.identifier} className="input" aria-label="Email or username" value={identifier} required
                onChange={(e) => setIdentifier(e.target.value)} autoComplete="username"
                autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Your account email or username" />
            </Field>
            <Field label="Password" hint="Your login password — not your transaction PIN.">
              <PasswordInput {...FIELDS.login.password} aria-label="Password" value={password} required
                onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            <Field
              label={needsTotp ? "Authenticator code (2FA) — required now" : "Authenticator code (2FA)"}
              hint={needsTotp
                ? "Password accepted. Enter the current 6-digit code from your authenticator app, then tap Log in."
                : "Only if you turned on 2FA: enter the 6-digit code from your authenticator app together with your password. Leave empty if 2FA is off."}>
              <input {...FIELDS.login.totp} className="input num" aria-label="Authenticator code" inputMode="numeric" value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" autoComplete="one-time-code" />
            </Field>
            <button type="submit" className="btn-primary w-full" disabled={login.isPending}>
              <span className="inline-flex items-center justify-center gap-2">
                {login.isPending && <Loader2 size={18} className="animate-spin" aria-hidden />}
                {login.isPending ? "Logging in…" : "Log in"}
              </span>
            </button>
            <button type="button" className="w-full text-sm font-semibold" style={{ color: "var(--accent)" }}
              onClick={() => { setView("forgot"); setErr(""); setOk(""); }}>
              Forgot password?
            </button>
          </form>
        )}

        {view === "forgot" && (
          <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); setErr(""); setOk(""); reset.mutate(); }}>
            <Field label="Email">
              <input {...FIELDS.register.email} className="input" aria-label="Email" type="email" value={email} required
                onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="Recovery code" hint="The SW-XXXX code shown when you created your account.">
              <input {...FIELDS.resetPassword.recoveryCode} className="input num" aria-label="Recovery code" value={recoveryCode} required
                onChange={(e) => setRecoveryCode(e.target.value)} placeholder="SW-XXXX-XXXX-XXXX" />
            </Field>
            <Field label="New password">
              <PasswordInput {...FIELDS.register.password} aria-label="New password" value={password} required
                onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </Field>
            <button type="submit" className="btn-primary w-full" disabled={reset.isPending}>
              {reset.isPending ? "Resetting…" : "Reset password"}
            </button>
          </form>
        )}

        <div className="mt-5 flex justify-between text-sm font-semibold">
          <button type="button" style={{ color: "var(--dim)" }} onClick={() => { setView("welcome"); setErr(""); }}>
            ← Back
          </button>
          {view !== "register" ? (
            <button type="button" style={{ color: "var(--accent)" }} onClick={() => { setView("register"); setErr(""); }}>
              Create account
            </button>
          ) : (
            <button type="button" style={{ color: "var(--accent)" }} onClick={() => { setView("login"); setErr(""); }}>
              Log in instead
            </button>
          )}
        </div>
      </Card>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-bg min-h-dvh">
      <main className="mx-auto w-full max-w-5xl px-4 py-8 pb-safe sm:py-12">
        {children}
      </main>
    </div>
  );
}
