import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  Camera, Flashlight, FlashlightOff, ImageUp, RefreshCcw, ScanLine, X,
} from "lucide-react";
import { Card, ErrorNote, Field, Modal, SectionTitle } from "./ui";

/**
 * Real camera QR scanning that works in every modern browser: getUserMedia
 * stream + bundled jsQR decoder (no reliance on BarcodeDetector, which
 * Safari/Firefox lack). Rear camera preferred, torch + camera switch where
 * the hardware supports them, scan-from-image and paste fallbacks, and
 * honest, specific error states. A scan only returns text to the caller —
 * it never sends money by itself.
 */

interface ScanError { title: string; detail: string }

function describeCameraError(e: unknown): ScanError {
  const name = e instanceof DOMException ? e.name : "";
  if (!window.isSecureContext) {
    return {
      title: "Camera needs a secure (HTTPS) page",
      detail: "Browsers only allow camera access on HTTPS or localhost. Open SecureWallet over HTTPS, or use “Scan from image” / paste the payment link below.",
    };
  }
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return {
        title: "Camera permission was denied",
        detail: "Allow camera access for this site: tap the lock / site-settings icon in your browser address bar → Permissions → Camera → Allow, then tap “Open camera scanner” again. On iPhone: Settings → Safari → Camera → Allow. Or use “Scan from image” / paste below.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
      return {
        title: "No camera found on this device",
        detail: "This device reports no usable camera. Use “Scan from image” with a screenshot/photo of the QR code, or paste the payment link / wallet ID below.",
      };
    case "NotReadableError":
    case "AbortError":
      return {
        title: "Camera is busy or unavailable",
        detail: "Another app may be using the camera. Close other camera apps/tabs and try again, or use “Scan from image” / paste below.",
      };
    default:
      return {
        title: "Camera could not be opened",
        detail: `${e instanceof Error ? e.message : "Unknown camera error."} You can still scan from an image or paste the payment link / wallet ID below.`,
      };
  }
}

function decodeCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
  return code?.data ?? null;
}

export function QrScanner({ onResult, hint }: {
  onResult: (text: string) => void;
  hint?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const lastDecodeRef = useRef(0);
  const doneRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<ScanError | null>(null);
  const [note, setNote] = useState("");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [cameraCount, setCameraCount] = useState(0);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => stop, [stop]);

  const finish = useCallback((text: string) => {
    if (doneRef.current) return;
    doneRef.current = true;
    stop();
    onResult(text);
  }, [onResult, stop]);

  const decodeLoop = useCallback(() => {
    const tick = () => {
      if (!streamRef.current) return;
      const now = performance.now();
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2 && now - lastDecodeRef.current > 110) {
        lastDecodeRef.current = now;
        const scale = Math.min(1, 720 / Math.max(video.videoWidth, 1));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const text = decodeCanvas(canvas);
          if (text) { finish(text); return; }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [finish]);

  const start = useCallback(async (mode: "environment" | "user") => {
    setError(null); setNote(""); setStarting(true);
    doneRef.current = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStarting(false);
      setError(!window.isSecureContext
        ? describeCameraError(new Error("insecure"))
        : {
            title: "This browser has no camera API",
            detail: "getUserMedia is unavailable here (very old browser or in-app webview with camera blocked). Open SecureWallet in Chrome/Safari, or use “Scan from image” / paste the payment link below.",
          });
      return;
    }
    try {
      stop();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setFacing(mode);
      setScanning(true);
      const track = stream.getVideoTracks()[0];
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorchSupported(!!caps.torch);
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        setCameraCount(devices.filter((d) => d.kind === "videoinput").length);
      } catch { setCameraCount(0); }
      // Attach after render so the <video> element exists.
      requestAnimationFrame(async () => {
        if (videoRef.current && streamRef.current === stream) {
          videoRef.current.srcObject = stream;
          try { await videoRef.current.play(); } catch { /* user gesture already given */ }
          decodeLoop();
        }
      });
    } catch (e) {
      setError(describeCameraError(e));
    } finally {
      setStarting(false);
    }
  }, [decodeLoop, stop]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: !torchOn } as MediaTrackConstraintSet],
      });
      setTorchOn(!torchOn);
    } catch {
      setNote("Torch is not available on this camera.");
      setTorchSupported(false);
    }
  };

  const scanImageFile = async (file: File) => {
    setError(null); setNote("");
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("That file could not be read as an image."));
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const text = decodeCanvas(canvas);
      if (text) finish(text);
      else setNote("No QR code found in that image. Try a clearer, straight-on photo of the code.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Could not read that image.");
    }
  };

  return (
    <div className="space-y-3">
      {error && (
        <div role="alert" className="rounded-2xl p-4"
          style={{ background: "color-mix(in srgb, var(--error) 10%, transparent)" }}>
          <p className="font-bold" style={{ color: "var(--error)" }}>{error.title}</p>
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>{error.detail}</p>
        </div>
      )}
      {note && <ErrorNote text={note} />}

      {scanning ? (
        <div className="space-y-3">
          <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-3xl bg-black"
            style={{ aspectRatio: "4 / 3" }}>
            <video ref={videoRef} className="h-full w-full object-cover" playsInline muted
              aria-label="Camera view for QR scanning" />
            {/* Scan frame overlay */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-[68%] w-[68%] max-w-72">
                {(["left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl",
                  "right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl",
                  "left-0 bottom-0 border-l-4 border-b-4 rounded-bl-2xl",
                  "right-0 bottom-0 border-r-4 border-b-4 rounded-br-2xl"] as const).map((cls) => (
                  <span key={cls} className={`absolute h-9 w-9 ${cls}`} style={{ borderColor: "var(--accent2)" }} />
                ))}
                <span className="scanline absolute left-2 right-2 h-0.5 rounded"
                  style={{ background: "var(--accent2)", boxShadow: "0 0 12px var(--accent2)" }} />
              </div>
            </div>
            <p className="absolute inset-x-0 bottom-2 text-center text-xs font-bold text-white/90">
              Point the camera at the QR code
            </p>
          </div>
          <canvas ref={canvasRef} className="hidden" aria-hidden />
          <div className="flex flex-wrap gap-2">
            {torchSupported && (
              <button type="button" className="btn-ghost flex-1" onClick={toggleTorch}
                aria-label={torchOn ? "Turn torch off" : "Turn torch on"}>
                <span className="inline-flex items-center gap-2">
                  {torchOn ? <FlashlightOff size={16} /> : <Flashlight size={16} />}
                  Torch {torchOn ? "off" : "on"}
                </span>
              </button>
            )}
            {cameraCount > 1 && (
              <button type="button" className="btn-ghost flex-1"
                aria-label="Switch camera"
                onClick={() => start(facing === "environment" ? "user" : "environment")}>
                <span className="inline-flex items-center gap-2">
                  <RefreshCcw size={16} /> Switch camera
                </span>
              </button>
            )}
            <button type="button" className="btn-ghost flex-1" onClick={stop} aria-label="Stop camera">
              <span className="inline-flex items-center gap-2"><X size={16} /> Stop camera</span>
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn-primary w-full" disabled={starting}
          onClick={() => start("environment")} aria-label="Open camera scanner">
          <span className="inline-flex items-center gap-2">
            <Camera size={17} /> {starting ? "Opening camera…" : "Open camera scanner"}
          </span>
        </button>
      )}

      <input ref={fileRef} type="file" accept="image/*" className="hidden"
        aria-label="Choose an image containing a QR code"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void scanImageFile(f);
          e.target.value = "";
        }} />
      <button type="button" className="btn-ghost w-full" aria-label="Scan QR from image"
        onClick={() => fileRef.current?.click()}>
        <span className="inline-flex items-center gap-2">
          <ImageUp size={16} /> Scan from image / screenshot
        </span>
      </button>
      {hint && <p className="text-sm" style={{ color: "var(--dim)" }}>{hint}</p>}
    </div>
  );
}

/** Parse a SecureWallet payment QR / link / bare wallet ID. */
export function parsePaymentQr(text: string): { walletId: string; amountPkr?: string } | null {
  const m = text.match(/SW\d{8}/i);
  if (!m) return null;
  let amountPkr: string | undefined;
  try {
    const q = text.includes("?") ? text.slice(text.indexOf("?") + 1) : "";
    const params = new URLSearchParams(q);
    const amt = params.get("amount");
    if (amt && Number(amt) > 0) amountPkr = amt;
  } catch { /* amount stays unset */ }
  return { walletId: m[0].toUpperCase(), amountPkr };
}

export function QrScan({ onResult }: {
  onResult: (walletId: string, amountPkr?: string) => void;
}) {
  const [manual, setManual] = useState("");
  const [err, setErr] = useState("");
  const handle = (text: string) => {
    const parsed = parsePaymentQr(text);
    if (parsed) { setErr(""); onResult(parsed.walletId, parsed.amountPkr); }
    else setErr("That QR code is not a SecureWallet payment code. Check the code and scan again — no money was sent.");
  };
  return (
    <Card>
      <SectionTitle right={<ScanLine size={18} style={{ color: "var(--accent)" }} />}>
        Scan QR to pay
      </SectionTitle>
      <div className="space-y-4">
        <ErrorNote text={err} />
        <QrScanner onResult={handle}
          hint="Scanning never sends money by itself. You will review the recipient and amount, then confirm with your PIN." />
        <Field label="Or paste payment link / wallet ID">
          <div className="flex gap-2">
            <input className="input num flex-1" aria-label="Payment link or wallet ID" value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="securewallet:pay?to=SW…" />
            <button type="button" className="btn-ghost" disabled={!manual.trim()}
              onClick={() => handle(manual)}>
              Continue
            </button>
          </div>
        </Field>
      </div>
    </Card>
  );
}

/** Modal scanner for filling an address field (e.g. Send Crypto). */
export function QrScanModal({ title, onClose, onResult }: {
  title: string; onClose: () => void; onResult: (text: string) => void;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <QrScanner onResult={(text) => { onResult(text); onClose(); }}
        hint="The scanned address fills the form only — review it carefully before sending. Nothing is sent automatically." />
    </Modal>
  );
}
