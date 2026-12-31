import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LayoutDashboard, LogOut, ShieldCheck } from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { AdminPanel } from "./admin";
import { Card, ErrorNote, Field, Logo, PasswordInput, errText } from "./ui";

/**
 * Separate admin console — deliberately NOT part of the user wallet UI.
 * It has its own sign-in screen and its own session token
 * (localStorage "sw_admin_token"), independent of the wallet session, so
 * the admin can be signed in here while a normal user session exists (or
 * not) in the wallet. The server (adminLogin + requireAdmin on every
 * admin action) enforces that only an admin-role account gets in; this
 * screen never creates or shows credentials.
 */
export function AdminArea({ onExit }: { onExit: () => void }) {
  const qc = useQueryClient();
  const [token, setToken] = useState(() => localStorage.getItem("sw_admin_token") ?? "");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [err, setErr] = useState("");

  const me = useQuery({
    queryKey: ["admin-me", token],
    queryFn: () => api.me({ token }),
    enabled: !!token,
    retry: false,
  });
  const isAdmin = me.data?.user.role === "admin";

  const signOut = (revoke: boolean) => {
    if (revoke && token) void api.logout({ token, allDevices: false }).catch(() => undefined);
    localStorage.removeItem("sw_admin_token");
    setToken("");
    setPassword("");
    setTotp("");
    setNeedsTotp(false);
    qc.removeQueries({ queryKey: ["admin-me"] });
  };

  const login = useMutation({
    retry: (count, e) => count < 2 && /connection|fetch|network|timeout|timed out|busy|502|503|504/i.test(errText(e)),
    retryDelay: (count) => 700 * (count + 1),
    mutationFn: () => api.adminLogin({
      identifier: identifier.trim(), password, totp,
      device: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 100) : "",
    }),
    onSuccess: (r) => {
      localStorage.setItem("sw_admin_token", r.token);
      setToken(r.token);
      setErr("");
      setPassword("");
      setTotp("");
      setNeedsTotp(false);
    },
    onError: (e) => {
      const msg = errText(e);
      if (msg.includes("TOTP_REQUIRED")) {
        setNeedsTotp(true);
        setErr(msg.replace(/^TOTP_REQUIRED:\s*/, ""));
      } else setErr(msg);
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!identifier.trim() || !password) {
      setErr("Enter the admin email/username and password.");
      return;
    }
    login.mutate();
  };

  // Saved admin session exists but is invalid / not an admin anymore.
  if (token && (me.error || (me.data && !isAdmin))) {
    return (
      <Shell onExit={onExit}>
        <Card className="rise mx-auto max-w-md">
          <h2 className="text-xl font-extrabold">Admin session ended</h2>
          <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
            {me.data && !isAdmin
              ? "The saved session does not belong to an administrator account, so the console stays closed."
              : "The admin session could not be loaded. It may have expired, or this may be a temporary loading problem — your account is safe either way."}
          </p>
          {me.error && (
            <button type="button" className="btn-primary mt-4 w-full"
              disabled={me.isFetching} onClick={() => void me.refetch()}>
              {me.isFetching ? "Retrying…" : "Retry"}
            </button>
          )}
          <button type="button" className="btn-ghost mt-3 w-full"
            onClick={() => signOut(false)}>
            Go to admin sign-in
          </button>
        </Card>
      </Shell>
    );
  }

  if (!token) {
    return (
      <Shell onExit={onExit}>
        <Card className="rise mx-auto max-w-md">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl text-white"
              style={{ background: "linear-gradient(135deg,#0b1b3a,#123064)" }}>
              <LayoutDashboard size={24} />
            </span>
            <div>
              <h2 className="text-xl font-extrabold">Admin sign-in</h2>
              <p className="text-sm" style={{ color: "var(--dim)" }}>
                SecureWallet Admin Console — separate from the user wallet.
              </p>
            </div>
          </div>
          <p className="mb-4 flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ color: "var(--accent)", background: "color-mix(in srgb, var(--accent) 10%, transparent)" }}>
            <ShieldCheck size={17} className="mt-0.5 shrink-0" />
            Only the administrator account can sign in here. Normal user
            accounts are refused, and every admin sign-in is written to the
            audit log. Use the existing admin account's email/username and
            password — no separate admin password exists yet.
          </p>
          <ErrorNote text={err} />
          <form className="mt-4 space-y-4" onSubmit={submit}>
            <Field label="Admin email or username">
              <input {...FIELDS.adminLogin.identifier} className="input"
                aria-label="Admin email or username" value={identifier} required
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                placeholder="admin email or username" />
            </Field>
            <Field label="Admin password" hint="The admin account's login password — not the transaction PIN.">
              <PasswordInput {...FIELDS.adminLogin.password}
                aria-label="Admin password" value={password} required
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password" />
            </Field>
            <Field
              label={needsTotp ? "Authenticator code (2FA) — required now" : "Authenticator code (2FA)"}
              hint={needsTotp
                ? "Password accepted. Enter the current 6-digit code from your authenticator app, then sign in."
                : "Only if 2FA is on for the admin account: enter the 6-digit authenticator code together with the password. Leave empty if 2FA is off."}>
              <input {...FIELDS.adminLogin.totp} className="input num"
                aria-label="Admin authenticator code" inputMode="numeric" value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456" autoComplete="one-time-code" />
            </Field>
            <button type="submit" className="btn-primary w-full" disabled={login.isPending}>
              {login.isPending ? "Signing in…" : "Sign in to Admin Console"}
            </button>
          </form>
          <button type="button" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold"
            style={{ color: "var(--dim)" }} onClick={onExit}>
            <ArrowLeft size={15} /> Back to SecureWallet
          </button>
        </Card>
      </Shell>
    );
  }

  if (me.isPending || !me.data) {
    return (
      <Shell onExit={onExit}>
        <p className="p-8 text-center font-semibold" style={{ color: "var(--dim)" }}>
          Opening Admin Console…
        </p>
      </Shell>
    );
  }

  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      <header className="vault sticky top-0 z-40 px-4 pb-4 pt-safe">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 pt-3">
          <Logo size={40} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-extrabold sm:text-xl">
              SecureWallet Admin Console
            </h1>
            <p className="truncate text-sm text-white/75">
              {me.data.user.name} · @{me.data.user.username} · {me.data.user.walletId}
            </p>
          </div>
          <button type="button" aria-label="Back to SecureWallet wallet"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-bold text-white"
            onClick={onExit}>
            <ArrowLeft size={16} /> Wallet
          </button>
          <button type="button" aria-label="Admin log out"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-bold text-white"
            onClick={() => signOut(true)}>
            <LogOut size={16} /> Admin log out
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl px-4 py-4 pb-safe">
        <AdminPanel token={token} />
      </main>
    </div>
  );
}

function Shell({ children, onExit }: { children: React.ReactNode; onExit: () => void }) {
  return (
    <div className="min-h-screen" style={{ background: "var(--bg)" }}>
      <main className="mx-auto w-full max-w-5xl px-4 py-8 pb-safe sm:py-12">
        <div className="mb-6 flex items-center justify-between">
          <span className="flex items-center gap-2.5">
            <Logo size={36} />
            <span className="font-extrabold">SecureWallet</span>
            <span className="rounded-full px-2.5 py-1 text-xs font-extrabold text-white"
              style={{ background: "var(--navy2)" }}>ADMIN</span>
          </span>
          <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold"
            style={{ color: "var(--dim)" }} onClick={onExit}>
            <ArrowLeft size={15} /> Back to wallet
          </button>
        </div>
        {children}
      </main>
    </div>
  );
}
