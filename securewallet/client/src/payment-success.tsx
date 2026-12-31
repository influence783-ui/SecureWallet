import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Centered "Payment Successful" popup + success sound.
 *
 * Shown only when a payment transaction actually completes (PKR
 * wallet-to-wallet send, P2P escrow release, confirmed crypto send/swap).
 * The sound is generated in-browser with WebAudio — no audio file, no
 * external request. It respects the user's sound on/off setting and the
 * device/browser autoplay rules: if the browser blocks audio, the popup
 * still shows silently.
 */

export interface PaymentSuccessInfo {
  /** e.g. "PKR 1,500.00" or "25.5 USDT" */
  amount?: string;
  /** e.g. "Sent to Ahmed Khan" */
  detail?: string;
  /** Transaction / order reference */
  reference?: string;
  /** Settings preview only — clearly labelled, never a real payment. */
  preview?: boolean;
}

const EVENT = "securewallet:payment-success";
const SOUND_KEY = "sw_payment_sound";

export function paymentSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setPaymentSoundEnabled(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable — setting simply will not persist */
  }
}

let audioCtx: AudioContext | null = null;

/**
 * Professional fintech success sound, generated in-browser (no audio
 * file, no external request): a soft warm "thock" under a clean
 * C-major arpeggio (C5 → E5 → G5 → C6) with gentle harmonics, a
 * low-pass filter and a compressor so it stays smooth and premium —
 * like a real banking app, never a harsh beep or cartoon ding.
 */
export function playPaymentSuccessSound() {
  if (!paymentSoundEnabled()) return;
  try {
    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioCtx ??= new Ctor();
    const ctx = audioCtx;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const now = ctx.currentTime + 0.02;

    // Master chain: gentle low-pass + compressor + master volume.
    const master = ctx.createGain();
    master.gain.value = 0.9;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 6800;
    filter.Q.value = 0.4;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.24;
    master.connect(filter).connect(comp).connect(ctx.destination);

    const tone = (freq: number, at: number, peak: number, decay: number,
      type: OscillatorType = "sine") => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      osc.connect(gain).connect(master);
      osc.start(at);
      osc.stop(at + decay + 0.05);
    };

    // Soft warm thock — the "payment landed" body of the sound.
    tone(196, now, 0.16, 0.22);
    tone(392, now, 0.05, 0.18);
    // Clean rising arpeggio with a quiet octave sparkle on top.
    const notes: [number, number, number, number][] = [
      // freq, offset, peak, decay
      [523.25, 0.0, 0.14, 0.55],   // C5
      [659.25, 0.09, 0.14, 0.55],  // E5
      [783.99, 0.18, 0.15, 0.65],  // G5
      [1046.5, 0.27, 0.17, 1.15],  // C6 — held, confident finish
    ];
    for (const [freq, offset, peak, decay] of notes) {
      tone(freq, now + offset, peak, decay, "triangle");
      tone(freq * 2, now + offset, peak * 0.28, decay * 0.7);
    }
    tone(2093, now + 0.27, 0.035, 0.8); // faint high shimmer
  } catch {
    /* audio blocked by browser/device — popup still shows */
  }
  try {
    navigator.vibrate?.([25, 45, 55]);
  } catch {
    /* vibration unsupported */
  }
}

/** Call from any completed-payment success handler. */
export function showPaymentSuccess(info: PaymentSuccessInfo) {
  playPaymentSuccessSound();
  window.dispatchEvent(new CustomEvent<PaymentSuccessInfo>(EVENT, { detail: info }));
}

export function PaymentSuccessPopup() {
  const [info, setInfo] = useState<PaymentSuccessInfo | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const onShow = (e: Event) => {
      const detail = (e as CustomEvent<PaymentSuccessInfo>).detail ?? {};
      setLeaving(false);
      setInfo(detail);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => dismiss(), 6000);
    };
    window.addEventListener(EVENT, onShow);
    return () => {
      window.removeEventListener(EVENT, onShow);
      window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismiss = () => {
    window.clearTimeout(timer.current);
    setLeaving(true);
    window.setTimeout(() => { setInfo(null); setLeaving(false); }, 180);
  };

  useEffect(() => {
    if (!info) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  if (!info) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="alertdialog" aria-modal="true" aria-label="Payment Successful">
      <button type="button" aria-label="Close payment success popup"
        className="absolute inset-0 bg-black/55"
        style={{ opacity: leaving ? 0 : 1, transition: "opacity .18s ease" }}
        onClick={dismiss} />
      <div className="card relative w-full max-w-sm p-6 text-center shadow-2xl"
        style={{
          background: "var(--surface)",
          opacity: leaving ? 0 : 1,
          transform: leaving ? "scale(.94) translateY(8px)" : "none",
          transition: "opacity .18s ease, transform .18s ease",
        }}>
        <button type="button" aria-label="Close" onClick={dismiss}
          className="btn-ghost absolute right-3 top-3 !min-h-9 !px-2.5">
          <X size={17} />
        </button>
        {/* 3D version of the user's green-circle white-tick icon:
            glossy gradient sphere, the tick draws itself to completion,
            gentle pulse/float, expanding ripples and sparkles. */}
        <span className="success-float relative mx-auto block h-[104px] w-[104px]" aria-hidden>
          <span className="success-ripple" />
          <span className="success-ripple" style={{ animationDelay: ".45s" }} />
          <span className="success-spark" style={{ top: 2, left: 14 }} />
          <span className="success-spark" style={{ top: 10, right: 6, animationDelay: ".25s" }} />
          <span className="success-spark" style={{ bottom: 12, left: 2, animationDelay: ".5s" }} />
          <span className="success-spark" style={{ bottom: 4, right: 16, animationDelay: ".7s" }} />
          <svg className="success-check relative" width="104" height="104" viewBox="0 0 120 120">
            <defs>
              <radialGradient id="sw-tick-green" cx="34%" cy="28%" r="85%">
                <stop offset="0%" stopColor="#7bed8a" />
                <stop offset="38%" stopColor="#22c55e" />
                <stop offset="72%" stopColor="#00a800" />
                <stop offset="100%" stopColor="#007300" />
              </radialGradient>
              <linearGradient id="sw-tick-shine" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity=".55" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r="56" fill="url(#sw-tick-green)" />
            <circle cx="60" cy="60" r="56" fill="none" stroke="#006400" strokeOpacity=".35" strokeWidth="2" />
            <ellipse cx="44" cy="34" rx="30" ry="17" fill="url(#sw-tick-shine)"
              transform="rotate(-18 44 34)" />
            <path className="success-tick-shadow" d="M39 64.5 55 80.5 85 46.5" fill="none"
              stroke="#005c00" strokeOpacity=".35" strokeWidth="14"
              strokeLinecap="round" strokeLinejoin="round" />
            <path className="success-tick" d="M38 62 54 78 84 44" fill="none"
              stroke="#ffffff" strokeWidth="13.5"
              strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <h2 className="mt-4 text-2xl font-extrabold">Payment Successful</h2>
        {info.amount && (
          <p className="num mt-1.5 break-words text-xl font-extrabold" style={{ color: "var(--success)" }}>
            {info.amount}
          </p>
        )}
        {info.detail && (
          <p className="mt-1 break-words text-sm font-semibold" style={{ color: "var(--dim)" }}>
            {info.detail}
          </p>
        )}
        {info.reference && (
          <p className="num mt-2 break-all text-xs" style={{ color: "var(--dim)" }}>
            Ref: {info.reference}
          </p>
        )}
        {info.preview && (
          <p className="mt-2 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--warning)" }}>
            Preview only — no payment was made
          </p>
        )}
        <p className="mt-3 text-base font-bold" style={{ color: "var(--success)" }}>
          Have a good day
        </p>
        <button type="button" className="btn-primary mt-5 w-full" onClick={dismiss}>
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}
