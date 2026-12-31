import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Delete, Fingerprint, LockKeyhole } from "lucide-react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
import { ErrorNote, Logo, PasswordInput, errText } from "./ui";

/**
 * App lock + biometric (WebAuthn platform authenticator) unlock.
 * The credential's private key never leaves the device; SecureWallet stores
 * only the credential ID. Biometric unlock is a device gate on top of the
 * real session — PIN/password unlock is always available and verified
 * server-side.
 */

function b64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): ArrayBuffer {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer as ArrayBuffer;
}
function challenge(): ArrayBuffer {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return a.buffer as ArrayBuffer;
}

export async function biometricSupported(): Promise<boolean> {
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Plain-language reason a biometric prompt failed, with the fix. */
export function biometricErrorText(e: unknown, action: "enrollment" | "unlock"): string {
  const name = e instanceof Error ? e.name : "";
  if (name === "SecurityError") {
    return "This browser blocked the fingerprint/face prompt because SecureWallet is open inside another app's embedded view. Your PIN/password unlock still works. To use biometrics, open SecureWallet in your phone's own browser (Chrome/Safari) and enable it there.";
  }
  if (name === "InvalidStateError") {
    return "This device is already enrolled for biometric unlock. Remove the old device entry below first if you want to enroll it again.";
  }
  if (name === "NotSupportedError") {
    return "This device/browser does not support fingerprint/face unlock for web apps. Keep using your PIN/password, or try on a phone with fingerprint/face set up.";
  }
  if (name === "NotAllowedError" || name === "AbortError") {
    return action === "enrollment"
      ? "Biometric enrollment was cancelled or not recognized. Make sure fingerprint/face (or Windows Hello) is set up in your device settings first, keep this screen in front, then tap Enable again and complete the prompt without switching apps. Your PIN keeps working either way."
      : "Biometric unlock was cancelled or not recognized. Try again, or use your PIN instead.";
  }
  return errText(e);
}

/** Enroll this device's fingerprint/face as an unlock gate. Returns credential ID. */
export async function enrollBiometric(userLabel: string, existingIds: string[] = []): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: challenge(),
      rp: { name: "SecureWallet" },
      user: {
        id: challenge(),
        name: userLabel,
        displayName: userLabel,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        // "preferred" (not "required") lets devices whose fingerprint/face
        // check falls back to the device PIN/Windows Hello still enroll;
        // "discouraged" resident keys avoid passkey-storage failures on
        // devices with no passkey provider set up.
        userVerification: "preferred",
        residentKey: "discouraged",
      },
      attestation: "none",
      excludeCredentials: existingIds.map((id) => ({
        type: "public-key" as const, id: unb64url(id),
      })),
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("Biometric enrollment was cancelled.");
  return b64url(cred.rawId);
}

/** Prompt fingerprint/face for one of the enrolled credential IDs. */
export async function biometricUnlock(credentialIds: string[]): Promise<void> {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: challenge(),
      allowCredentials: credentialIds.map((id) => ({
        type: "public-key" as const, id: unb64url(id),
      })),
      userVerification: "preferred",
      timeout: 60_000,
    },
  });
  if (!assertion) throw new Error("Biometric unlock was cancelled.");
}

export function LockScreen({ token, name, hasPin, onUnlock, onLogout }: {
  token: string; name: string; hasPin: boolean;
  onUnlock: () => void; onLogout: () => void;
}) {
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(!hasPin);
  const [err, setErr] = useState("");
  const [bioSupported, setBioSupported] = useState(false);

  const devices = useQuery({
    queryKey: ["biometrics", token],
    queryFn: () => api.myBiometrics({ token }),
  });
  useEffect(() => { void biometricSupported().then(setBioSupported); }, []);

  const verify = useMutation({
    mutationFn: (args: { kind: "pin" | "password"; secret: string }) =>
      api.verifyUnlock({ token, kind: args.kind, secret: args.secret }),
    onSuccess: onUnlock,
    onError: (e) => { setErr(errText(e)); setPin(""); },
  });

  const tryBiometric = async () => {
    setErr("");
    const ids = devices.data?.devices.map((d) => d.credentialId) ?? [];
    if (!ids.length) { setErr("No biometric device enrolled yet. Unlock with your PIN, then enable it in Profile & Security."); return; }
    try {
      await biometricUnlock(ids);
      onUnlock();
    } catch (e) {
      setErr(biometricErrorText(e, "unlock"));
    }
  };

  const press = (d: string) => {
    if (verify.isPending) return;
    const next = (pin + d).slice(0, 6);
    setPin(next);
    setErr("");
    if (next.length >= 4) {
      // PINs are 4–6 digits; submit at 6 immediately, otherwise wait briefly
      // is confusing — submit on explicit Unlock for 4–5, auto at 6.
      if (next.length === 6) verify.mutate({ kind: "pin", secret: next });
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10 pb-safe"
      style={{ background: "var(--bg)" }}>
      <Logo size={64} />
      <h1 className="mt-4 text-2xl font-extrabold">SecureWallet locked</h1>
      <p className="mt-1 flex items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
        <LockKeyhole size={15} /> Welcome back, {name}.{" "}
        {usePassword ? "Enter your password to continue." : "Enter your PIN to continue."}
      </p>
      <div className="mt-6 w-full max-w-xs space-y-4">
        <ErrorNote text={err} />
        {!usePassword ? (
          <>
            <div className="flex justify-center gap-2" aria-label={`${pin.length} PIN digits entered`}>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="h-3.5 w-3.5 rounded-full"
                  style={{ background: i < pin.length ? "var(--accent)" : "var(--border)" }} />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} type="button" aria-label={`PIN digit ${d}`}
                  className="card num min-h-14 text-xl font-extrabold active:scale-95"
                  onClick={() => press(d)}>{d}</button>
              ))}
              <button type="button" aria-label="Clear PIN"
                className="card min-h-14 text-sm font-bold" style={{ color: "var(--dim)" }}
                onClick={() => setPin("")}>Clear</button>
              <button type="button" aria-label="PIN digit 0"
                className="card num min-h-14 text-xl font-extrabold active:scale-95"
                onClick={() => press("0")}>0</button>
              <button type="button" aria-label="Delete last PIN digit"
                className="card flex min-h-14 items-center justify-center" style={{ color: "var(--dim)" }}
                onClick={() => setPin(pin.slice(0, -1))}><Delete size={20} /></button>
            </div>
            <button type="button" className="btn-primary w-full"
              disabled={pin.length < 4 || verify.isPending}
              onClick={() => verify.mutate({ kind: "pin", secret: pin })}>
              {verify.isPending ? "Checking…" : "Unlock"}
            </button>
          </>
        ) : (
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            verify.mutate({ kind: "password", secret: password });
          }}>
            <PasswordInput {...FIELDS.verifyUnlock.secret} aria-label="Password" value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder="Account password"
              autoComplete="current-password" />
            <button type="submit" className="btn-primary w-full"
              disabled={!password || verify.isPending}>
              {verify.isPending ? "Checking…" : "Unlock"}
            </button>
          </form>
        )}

        {bioSupported && (devices.data?.devices.length ?? 0) > 0 && (
          <button type="button" className="btn-ghost w-full" onClick={tryBiometric}
            aria-label="Unlock with fingerprint or face">
            <span className="inline-flex items-center gap-2">
              <Fingerprint size={18} /> Unlock with fingerprint / face
            </span>
          </button>
        )}
        <div className="flex justify-between text-sm font-semibold">
          {hasPin && (
            <button type="button" style={{ color: "var(--accent)" }}
              onClick={() => { setUsePassword(!usePassword); setErr(""); }}>
              {usePassword ? "Use PIN instead" : "Use password instead"}
            </button>
          )}
          <button type="button" className="ml-auto" style={{ color: "var(--error)" }} onClick={onLogout}>
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
