// Provider API key normalization + format guidance (pure functions).
//
// Why this exists: the Alchemy Test Connection failed with
//   Provider replied 401: {"jsonrpc":"2.0","id":1,"error":{"code":-32600,
//   "message":"Must be authenticated!"}}
// That exact body is what Alchemy returns when the value in the URL path is
// not a current Alchemy API key. The usual causes are paste mistakes, not a
// broken endpoint: the full HTTPS endpoint URL pasted instead of the bare
// key, quotes/spaces from copying, or another provider's key pasted into
// the Alchemy field. Normalizing on save AND on read fixes already-saved
// URL pastes without the admin having to re-enter anything, and the format
// check turns a cryptic 401 into plain instructions before saving.

export interface NormalizedKey {
  value: string;
  /** True when a full provider URL was pasted and only the key was kept. */
  extractedFromUrl: boolean;
}

const URL_KEY_PATTERNS: Record<string, RegExp[]> = {
  // https://eth-mainnet.g.alchemy.com/v2/<KEY>
  // https://eth-mainnet.g.alchemy.com/nft/v3/<KEY>/getNFTsForOwner?...
  // wss://eth-mainnet.g.alchemy.com/v2/<KEY>
  alchemy: [
    /\.g\.alchemy\.com\/(?:nft\/v3|v2)\/([A-Za-z0-9_-]{8,})/i,
    /\.g\.alchemy\.com\/([A-Za-z0-9_-]{8,})/i,
  ],
  // https://rpc.walletconnect.org/v1/?chainId=...&projectId=<ID>
  reown: [/[?&]projectId=([A-Za-z0-9_-]{8,})/i],
  moonpay: [/[?&]apiKey=([A-Za-z0-9_-]{8,})/i],
  transak: [/[?&]apiKey=([A-Za-z0-9_-]{8,})/i],
};

export function normalizeProviderKey(provider: string, raw: string): NormalizedKey {
  let value = raw.trim();
  // Strip one layer of surrounding quotes/backticks from copy-paste.
  if (value.length >= 2 && /^["'`]/.test(value) && value.endsWith(value[0] ?? "")) {
    value = value.slice(1, -1).trim();
  }
  // "Bearer <key>" pasted from API docs.
  value = value.replace(/^Bearer\s+/i, "").trim();

  // The From address is not a key: it may contain a display name and spaces.
  if (provider === "email_from") return { value, extractedFromUrl: false };

  // Full endpoint URL pasted instead of the bare key: keep only the key part.
  const patterns = URL_KEY_PATTERNS[provider] ?? [];
  for (const re of patterns) {
    const m = value.match(re);
    if (m?.[1]) return { value: m[1], extractedFromUrl: true };
  }
  if (/^https?:\/\//i.test(value) || /^wss?:\/\//i.test(value)) {
    // Some other URL: the key is normally the last path segment.
    const seg = value.split(/[?#]/)[0]?.split("/").filter(Boolean).pop() ?? "";
    if (seg.length >= 8 && !seg.includes(".")) {
      return { value: seg, extractedFromUrl: true };
    }
  }

  // Keys never contain whitespace; remove paste artifacts (line breaks,
  // spaces copied from a wrapped dashboard field).
  value = value.replace(/\s+/g, "");
  return { value, extractedFromUrl: false };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX32_RE = /^[0-9a-f]{32}$/i;
// Etherscan-family explorer keys: 34 chars, uppercase letters + digits only.
// Alchemy keys are never in this format (new apps: alch_…; older apps:
// mixed-case with - and _), and Alchemy answers them with 401
// "Must be authenticated!".
const EXPLORER_KEY_RE = /^[A-Z0-9]{34}$/;

/**
 * Returns a plain-language error when the value clearly belongs to a
 * different provider than the field it was pasted into, else null.
 * Deliberately conservative: unknown-but-plausible formats are allowed and
 * the real provider Test Connection decides.
 */
export function providerKeyFormatError(provider: string, value: string): string | null {
  if (provider !== "email_from" && value.length < 8) {
    return "That value is too short to be an API key. Copy the full key from the provider dashboard and paste it again.";
  }
  if (value.startsWith("re_") && provider !== "resend") {
    return "This starts with re_ — that is a Resend API key. Paste it in the Resend field under Email OTP, not here.";
  }
  if (value.startsWith("SG.") && provider !== "sendgrid") {
    return "This starts with SG. — that is a SendGrid API key. Paste it in the SendGrid field under Email OTP, not here.";
  }
  if (value.startsWith("alch_") && provider !== "alchemy") {
    return "This starts with alch_ — that is an Alchemy API key. Paste it in the Alchemy field under NFT gallery, not here.";
  }
  if (provider === "alchemy") {
    if (EXPLORER_KEY_RE.test(value)) {
      return "Alchemy rejected keys in this format (401 “Must be authenticated!”): a 34-character ALL-CAPS key is an Etherscan/explorer-style key, not an Alchemy key. "
        + "Get the real one: dashboard.alchemy.com → Apps → Create new app → enable Ethereum Mainnet + NFT API → copy the API Key shown top-right (new keys start with alch_). "
        + "You can also paste the full HTTPS endpoint URL from the app's Endpoints tab — only the key part will be saved.";
    }
    if (UUID_RE.test(value)) {
      return "This is a UUID-style key (the format 0x / Jupiter use for swap), not an Alchemy key. "
        + "Alchemy keys come from dashboard.alchemy.com → Apps → your app → API Key (new keys start with alch_). Paste that here; put the UUID in the 0x field under Swap / Exchange.";
    }
    if (HEX32_RE.test(value)) {
      return "This is a 32-character hex value — that is the format of a Reown Project ID (or an OpenSea key), not an Alchemy key. "
        + "Alchemy keys come from dashboard.alchemy.com → Apps → your app → API Key (new keys start with alch_). Paste that here; put this value in the Reown field under WalletConnect.";
    }
  }
  if (provider === "reown" && UUID_RE.test(value)) {
    return "This is a UUID-style key (the format 0x / Jupiter use for swap), not a Reown Project ID. "
      + "Reown Project IDs are 32 hex characters from cloud.reown.com → your project → Project ID.";
  }
  if (provider === "resend" && !value.startsWith("re_")) {
    return "Resend API keys start with re_. Copy the key from resend.com → API Keys and paste it here.";
  }
  return null;
}

/** Plain-language lead-in for a provider HTTP failure, raw body kept after it. */
export function plainProviderError(
  providerLabel: string, status: number, body: string,
): string {
  const raw = body ? ` Provider said: ${body}` : "";
  if (status === 401 || status === 403) {
    return `${providerLabel} rejected this key (HTTP ${status} — not authenticated). `
      + "That means the saved value is not a current key for this provider: check you pasted this provider's own key in this field, "
      + "and if you regenerated the key in the provider dashboard, paste the new one (old copies stop working)."
      + raw;
  }
  if (status === 429) {
    return `${providerLabel} rate-limited the test (HTTP 429). The key may still be fine — wait a minute and test again.${raw}`;
  }
  return `${providerLabel} replied HTTP ${status}.${raw}`;
}
