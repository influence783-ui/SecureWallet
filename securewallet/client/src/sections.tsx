import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import {
  Compass, ExternalLink, ImageIcon, Landmark, PiggyBank, ShieldAlert, ShieldCheck,
} from "lucide-react";
import {
  Card, Empty, ErrorNote, Field, IconSelect, Modal, NetworkIcon, NotConfigured, OkNote, SectionTitle, TokenIcon,
  errText, fmtPrice, fmtUSD, shortAddr,
} from "./ui";
import { NETWORKS, networkByKey, tokenByKey } from "../../server/src/catalog";
import { priceMap, tokenOptions, type Price, type Wallets } from "./crypto";

/**
 * Trust Wallet-style sections (Earn, Discover, NFTs, Sell) with original
 * SecureWallet identity. Every value shown is real (live prices, your real
 * connected balances); anything needing a provider that is not connected
 * shows Not Configured with the exact provider to arrange — never fake APY,
 * fake NFTs, fake DApp sessions, or simulated sales.
 */

// ---------------- Earn / Staking ----------------
const STAKEABLE = ["ethereum:ETH", "solana:SOL", "cosmos:ATOM", "polkadot:DOT",
  "near:NEAR", "cardano:ADA", "avalanche:AVAX", "polygon:POL", "bsc:BNB", "ton:TON"];

export function EarnPage({ token, prices, wallets, go }: {
  token: string; prices: Price[]; wallets: Wallets; go: (page: string, preset?: string) => void;
}) {
  const [lidoOpen, setLidoOpen] = useState(false);
  const aprQ = useQuery({
    queryKey: ["lido-apr", token],
    queryFn: () => api.lidoApr({ token }),
    staleTime: 300_000, retry: false,
  });
  const pm = priceMap(prices);
  const balances = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of wallets) for (const b of w.balances) {
      m.set(b.tokenKey, (m.get(b.tokenKey) ?? 0) + b.amountNum);
    }
    return m;
  }, [wallets]);
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle right={<PiggyBank size={19} style={{ color: "var(--accent2)" }} />}>
          Earn — staking
        </SectionTitle>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          Stake ETH with Lido directly from your own wallet — you sign the real
          Lido contract transaction on Ethereum mainnet and receive stETH.
          {aprQ.data?.apr != null
            ? <> Current Lido APR: <b style={{ color: "var(--success)" }}>{aprQ.data.apr.toFixed(2)}%</b> (live from Lido).</>
            : " APR loads live from Lido; no yield is invented."}
          {" "}Other networks activate with a staking provider (below).
        </p>
        <button type="button" className="btn-primary mt-3 w-full sm:w-auto"
          aria-label="Stake ETH with Lido" onClick={() => setLidoOpen(true)}>
          Stake ETH with Lido{aprQ.data?.apr != null ? ` · ${aprQ.data.apr.toFixed(2)}% APR` : ""}
        </button>
        {lidoOpen && (
          <LidoStakeModal token={token} apr={aprQ.data?.apr ?? null}
            onClose={() => setLidoOpen(false)} />
        )}
        <div className="mt-4">
          <NotConfigured title="Staking on other networks" missing={[
            "Rocket Pool (rocketpool.net) for ETH, or Everstake (everstake.one) / Figment (figment.io) staking API for SOL/ATOM/DOT and more — partner/API access per network",
            "ETH staking via Lido above needs no key: your wallet signs the real contract transaction",
          ]} />
        </div>
      </Card>
      <div className="space-y-2">
        {STAKEABLE.map((key) => {
          const t = tokenByKey(key);
          if (!t) return null;
          const p = pm.get(t.coinId);
          const bal = balances.get(key) ?? 0;
          const net = networkByKey(t.networkKey);
          return (
            <div key={key} className="card flex items-center gap-3 p-3.5">
              <TokenIcon tokenKey={key} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">Stake {t.name}</span>
                <span className="flex items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
                  {t.symbol} · <NetworkIcon networkKey={t.networkKey} size={15} /> {net?.name}
                  {p ? ` · ${fmtPrice(p.priceUsd)}` : ""}
                </span>
                <span className="num block text-sm font-semibold" style={{ color: bal > 0 ? "var(--accent2)" : "var(--dim)" }}>
                  {bal > 0
                    ? `Your balance: ${bal.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${t.symbol}${p ? ` · ${fmtUSD(bal * p.priceUsd)}` : ""}`
                    : "No balance connected yet"}
                </span>
                <span className="block text-xs font-bold"
                  style={{ color: key === "ethereum:ETH" ? "var(--success)" : "var(--warning)" }}>
                  {key === "ethereum:ETH"
                    ? `Lido stETH${aprQ.data?.apr != null ? ` · ${aprQ.data.apr.toFixed(2)}% APR (live)` : ""}`
                    : "APY shown after staking provider connects"}
                </span>
              </span>
              <span className="flex shrink-0 flex-col gap-1.5">
                <button type="button" className="btn-primary !min-h-9 !px-3 text-sm"
                  disabled={key !== "ethereum:ETH"}
                  aria-label={key === "ethereum:ETH" ? "Stake ETH with Lido" : `Stake ${t.symbol} — activates with staking provider`}
                  onClick={() => setLidoOpen(true)}>
                  Stake
                </button>
                <button type="button" className="btn-ghost !min-h-9 !px-3 text-sm"
                  aria-label={`Buy ${t.symbol} to stake later`}
                  onClick={() => go("buy", key)}>Buy {t.symbol}</button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}


function LidoStakeModal({ token, apr, onClose }: {
  token: string; apr: number | null; onClose: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const stake = async () => {
    setErr(""); setMsg("");
    const eth = (window as { ethereum?: { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } }).ethereum;
    if (!eth) {
      setErr("No browser wallet found. Open SecureWallet in MetaMask/Trust Wallet browser, or install MetaMask, then stake — signing happens in your own wallet.");
      return;
    }
    const amt = Number(amount);
    if (!(amt > 0)) { setErr("Enter an ETH amount greater than zero."); return; }
    setBusy(true);
    try {
      const accounts = (await eth.request({ method: "eth_requestAccounts" })) as string[];
      const from = accounts[0];
      if (!from) throw new Error("Wallet returned no account.");
      const chainHex = (await eth.request({ method: "eth_chainId" })) as string;
      if (parseInt(chainHex, 16) !== 1) {
        await eth.request({
          method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }],
        });
      }
      // Lido stETH submit(address referral) on Ethereum mainnet.
      const wei = BigInt(Math.floor(amt * 1e18));
      const data = "0xa1903eab" + "0".repeat(64);
      const hash = (await eth.request({
        method: "eth_sendTransaction",
        params: [{
          from, to: "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84",
          value: `0x${wei.toString(16)}`, data,
        }],
      })) as string;
      const rec = await api.recordCryptoTx({
        token, networkKey: "ethereum", hash, direction: "sent",
        asset: "ETH", amountText: `${amt} ETH → stETH (Lido)`,
        counterpartyLabel: "Lido staking contract",
      });
      setMsg(`Staking transaction broadcast: ${hash}. ${rec.detail} You receive stETH in your wallet once confirmed.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Staking failed in wallet.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Stake ETH with Lido" onClose={onClose}>
      <div className="space-y-4">
        <ErrorNote text={err} /><OkNote text={msg} />
        <div className="flex items-center gap-3">
          <TokenIcon tokenKey="ethereum:ETH" size={48} />
          <div>
            <p className="font-extrabold">ETH → stETH (Lido)</p>
            <p className="flex items-center gap-1.5 text-sm" style={{ color: "var(--dim)" }}>
              <NetworkIcon networkKey="ethereum" size={16} /> Ethereum mainnet
              {apr != null ? ` · ${apr.toFixed(2)}% APR (live from Lido)` : ""}
            </p>
          </div>
        </div>
        <Field label="Amount (ETH)">
          <input className="input num" aria-label="ETH amount to stake" inputMode="decimal"
            value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.1" />
        </Field>
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          Your wallet signs a real transaction to the Lido contract
          (0xae7a…7fE84). You receive stETH, which earns staking rewards and
          stays liquid. Network gas is paid in ETH. SecureWallet never holds
          your keys and never marks staking complete before on-chain confirmation.
        </p>
        <button type="button" className="btn-primary w-full" disabled={busy || !(Number(amount) > 0)}
          aria-label="Stake ETH in my wallet" onClick={stake}>
          {busy ? "Waiting for wallet…" : "Stake in my wallet"}
        </button>
      </div>
    </Modal>
  );
}

// ---------------- Discover / DApps ----------------
interface DApp {
  name: string; category: string; url: string; domain: string;
  networkKey: string; blurb: string;
}
const DAPPS: DApp[] = [
  { name: "Uniswap", category: "Swap / DEX", url: "https://app.uniswap.org", domain: "app.uniswap.org", networkKey: "ethereum", blurb: "Swap tokens on Ethereum and L2 networks." },
  { name: "PancakeSwap", category: "Swap / DEX", url: "https://pancakeswap.finance", domain: "pancakeswap.finance", networkKey: "bsc", blurb: "Swap tokens on BNB Smart Chain and more." },
  { name: "Jupiter", category: "Swap / DEX", url: "https://jup.ag", domain: "jup.ag", networkKey: "solana", blurb: "Solana swap aggregator." },
  { name: "1inch", category: "Swap / DEX", url: "https://app.1inch.io", domain: "app.1inch.io", networkKey: "ethereum", blurb: "DEX aggregator for best swap routes." },
  { name: "Aave", category: "Lending", url: "https://app.aave.com", domain: "app.aave.com", networkKey: "ethereum", blurb: "Supply and borrow crypto assets." },
  { name: "Lido", category: "Staking", url: "https://stake.lido.fi", domain: "stake.lido.fi", networkKey: "ethereum", blurb: "Liquid staking for ETH." },
  { name: "OpenSea", category: "NFT marketplace", url: "https://opensea.io", domain: "opensea.io", networkKey: "ethereum", blurb: "Buy and sell NFTs across chains." },
  { name: "Raydium", category: "Swap / DEX", url: "https://raydium.io", domain: "raydium.io", networkKey: "solana", blurb: "Solana AMM and liquidity pools." },
];

export function DiscoverPage({ token }: { token: string }) {
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const [check, setCheck] = useState("");
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string } | null>(null);
  const categories = [...new Set(DAPPS.map((d) => d.category))];

  const checkUrl = () => {
    const raw = check.trim();
    if (!raw) return;
    let host = "";
    try {
      host = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.toLowerCase();
    } catch {
      setVerdict({ ok: false, text: "That is not a valid web address. Do not connect your wallet to it." });
      return;
    }
    const exact = DAPPS.find((d) => host === d.domain);
    if (exact) {
      setVerdict({ ok: true, text: `${host} is the official ${exact.name} domain in the SecureWallet directory. Still review every transaction your wallet asks you to sign.` });
      return;
    }
    const lookalike = DAPPS.find((d) => {
      const core = d.name.toLowerCase().replace(/[^a-z0-9]/g, "");
      return host.replace(/[^a-z0-9]/g, "").includes(core);
    });
    if (lookalike) {
      setVerdict({ ok: false, text: `Warning: ${host} looks like ${lookalike?.name ?? "a known DApp"} but is NOT its official domain (${lookalike?.domain ?? ""}). This is a common phishing pattern — do not connect your wallet or enter any seed phrase.` });
      return;
    }
    setVerdict({ ok: false, text: `${host} is not in the SecureWallet directory, so it is unverified. Only connect if you reached it from the project's official channels, and never enter a seed phrase — no real DApp ever asks for one.` });
  };

  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle right={<Compass size={19} style={{ color: "var(--accent)" }} />}>
          Discover DApps
        </SectionTitle>
        <p className="flex items-start gap-2 text-sm font-semibold" style={{ color: "var(--warning)" }}>
          <ShieldAlert size={17} className="mt-0.5 shrink-0" />
          Scam warning: fake DApp sites copy real logos and ask for your seed phrase.
          SecureWallet and every real DApp will NEVER ask for your seed phrase or
          private key. Check the exact domain before connecting your wallet.
        </p>
        <div className="mt-4">
          {statusQ.data?.reown ? (
            <p className="rounded-2xl px-3.5 py-3 text-sm font-semibold"
              style={{ color: "var(--success)", background: "color-mix(in srgb, var(--success) 10%, transparent)" }}>
              Reown Project ID configured and saved. The WalletConnect session
              library could not be bundled in this build (package dependency
              conflict), so in-app QR sessions are pending that library; the
              directory below opens each DApp's official site where you connect
              MetaMask/Trust Wallet directly, and Send Crypto signs with your
              browser wallet today.
            </p>
          ) : (
            <NotConfigured title="In-app DApp browser / wallet connection" missing={[
              "A WalletConnect / Reown Project ID (free at cloud.reown.com), configured by the platform operator",
              "Until then, the directory below opens each DApp's official site, where you connect your own wallet (MetaMask, Trust Wallet, etc.) directly",
            ]} />
          )}
        </div>
      </Card>

      <Card>
        <SectionTitle right={<ShieldCheck size={18} style={{ color: "var(--accent2)" }} />}>
          Check a DApp link before you connect
        </SectionTitle>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="input num flex-1" aria-label="DApp link to check" value={check}
            onChange={(e) => setCheck(e.target.value)}
            placeholder="Paste a link, e.g. app.uniswap.org" />
          <button type="button" className="btn-primary" disabled={!check.trim()} onClick={checkUrl}>
            Check link
          </button>
        </div>
        {verdict && (
          <p role="status" className="mt-3 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{
              color: verdict.ok ? "var(--success)" : "var(--error)",
              background: `color-mix(in srgb, ${verdict.ok ? "var(--success)" : "var(--error)"} 12%, transparent)`,
            }}>
            {verdict.text}
          </p>
        )}
      </Card>

      {categories.map((cat) => (
        <div key={cat}>
          <SectionTitle>{cat}</SectionTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            {DAPPS.filter((d) => d.category === cat).map((d) => (
              <a key={d.name} href={d.url} target="_blank" rel="noreferrer"
                aria-label={`Open ${d.name} official site ${d.domain}`}
                className="card flex items-center gap-3 p-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                  style={{ background: "color-mix(in srgb, var(--accent) 14%, transparent)" }}>
                  <NetworkIcon networkKey={d.networkKey} size={30} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-extrabold">
                    {d.name} <ExternalLink size={14} style={{ color: "var(--dim)" }} />
                  </span>
                  <span className="block truncate text-sm" style={{ color: "var(--dim)" }}>{d.blurb}</span>
                  <span className="num block truncate text-xs font-semibold" style={{ color: "var(--accent2)" }}>
                    {d.domain}
                  </span>
                </span>
              </a>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------- NFTs ----------------
export function NftsPage({ token, wallets, go }: {
  token: string; wallets: Wallets; go: (page: string, preset?: string) => void;
}) {
  const q = useQuery({
    queryKey: ["my-nfts", token],
    queryFn: () => api.myNfts({ token }),
    staleTime: 60_000,
    retry: false,
  });
  const d = q.data;
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle right={<ImageIcon size={19} style={{ color: "var(--accent)" }} />}>
          NFT gallery
        </SectionTitle>
        {d?.configured ? (
          <p className="text-sm" style={{ color: "var(--dim)" }}>
            Scanning your connected addresses via{" "}
            <b style={{ color: "var(--success)" }}>{d.provider}</b> — real NFTs
            from the blockchain, nothing invented.
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm" style={{ color: "var(--dim)" }}>
              Your NFTs live on your own connected addresses. Add an Alchemy API
              key in platform configuration and this gallery scans them automatically.
            </p>
            <NotConfigured title="NFT gallery / indexer" missing={[
              "An Alchemy API key (dashboard.alchemy.com → Apps → app with Ethereum Mainnet + NFT API enabled), configured by the platform operator",
              "Alternatives: a Moralis (moralis.io) or OpenSea (opensea.io) API key",
              "The key is stored encrypted on the server and never shown again",
            ]} />
          </>
        )}
        {q.error && <div className="mt-3"><ErrorNote text={errText(q.error)} /></div>}
        {d?.errors.map((e) => (
          <div key={e} className="mt-2"><ErrorNote text={e} /></div>
        ))}
      </Card>

      {q.isPending && <Empty text="Scanning your addresses for NFTs…" />}
      {d?.configured && d.nfts.length === 0 && wallets.length > 0 && (
        <Empty text="No NFTs found on your connected addresses. When you receive an NFT on one of these addresses it will appear here." />
      )}
      {d && d.nfts.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {d.nfts.map((n) => (
            <div key={n.id} className="card overflow-hidden !p-0">
              {n.imageUrl ? (
                <img src={n.imageUrl} alt={n.name} loading="lazy"
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = "none"; }} />
              ) : (
                <div className="flex aspect-square w-full items-center justify-center"
                  style={{ background: "var(--surface2)" }}>
                  <ImageIcon size={36} style={{ color: "var(--dim)" }} />
                </div>
              )}
              <div className="space-y-0.5 p-3">
                <p className="truncate font-extrabold">{n.name}</p>
                <p className="truncate text-sm" style={{ color: "var(--dim)" }}>{n.collection}</p>
                <p className="num flex items-center gap-1.5 text-xs" style={{ color: "var(--dim)" }}>
                  <NetworkIcon networkKey={n.network} size={14} />
                  {networkByKey(n.network)?.name ?? n.network} · #{n.tokenId}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {wallets.length === 0 ? (
        <div className="space-y-3">
          <Empty text="No addresses connected yet. Connect your own address and your NFTs on that network will be listed here." />
          <button type="button" className="btn-primary w-full" onClick={() => go("wallets")}>
            Connect my address
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <SectionTitle>Your connected addresses</SectionTitle>
          {wallets.map((w) => {
            const net = NETWORKS.find((n) => n.key === w.networkKey);
            return (
              <div key={w.id} className="card flex items-center gap-3 p-3.5">
                <NetworkIcon networkKey={w.networkKey} size={42} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">
                    {net?.name ?? w.networkKey}{w.label ? ` · ${w.label}` : ""}
                  </span>
                  <span className="num block truncate text-sm" style={{ color: "var(--dim)" }}>
                    {shortAddr(w.address)}
                  </span>
                </span>
                {net && (
                  <a className="btn-ghost inline-flex items-center gap-1.5" target="_blank" rel="noreferrer"
                    href={`${net.explorer}${net.explorerAddr}${w.address}`}
                    aria-label={`View ${net.name} address and its NFTs on the explorer`}>
                    View NFTs <ExternalLink size={14} />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- Sell / off-ramp ----------------
export function SellPage({ token, prices, pkrPerUsd, presetToken }: {
  token: string; prices: Price[]; pkrPerUsd: number | null; presetToken?: string;
}) {
  const statusQ = useQuery({
    queryKey: ["provider-status", token],
    queryFn: () => api.providerStatus({ token }),
    staleTime: 60_000, retry: false,
  });
  const [checkoutErr, setCheckoutErr] = useState("");
  const checkout = useMutation({
    mutationFn: (provider: "moonpay" | "transak") => api.buySellCheckout({
      token, provider, side: "sell",
      currencyCode: tokenByKey(tokenKey)?.symbol ?? "BTC",
      fiatAmount: Math.round((pkr ?? usd ?? 0) * 100) / 100,
      fiatCurrency: pkr != null ? "PKR" : "USD",
      walletAddress: "",
    }),
    onSuccess: (r) => { window.open(r.url, "_blank", "noopener"); },
    onError: (e) => setCheckoutErr(errText(e)),
  });
  const [tokenKey, setTokenKey] = useState(presetToken ?? "bitcoin:BTC");
  const [amount, setAmount] = useState("");
  const [payout, setPayout] = useState("bank");
  const [review, setReview] = useState(false);
  const t = tokenByKey(tokenKey);
  const p = t ? priceMap(prices).get(t.coinId) : undefined;
  const amt = Number(amount);
  const usd = p && amt > 0 ? amt * p.priceUsd : null;
  const pkr = usd != null && pkrPerUsd ? usd * pkrPerUsd : null;
  return (
    <div className="rise space-y-4">
      <Card>
        <SectionTitle right={<Landmark size={19} style={{ color: "var(--accent)" }} />}>
          Sell crypto
        </SectionTitle>
        <div className="space-y-4">
          <Field label="Asset to sell">
            <IconSelect label="Asset to sell" value={tokenKey} options={tokenOptions(prices)}
              onChange={setTokenKey} />
          </Field>
          {t && (
            <p className="flex items-center gap-2 text-sm" style={{ color: "var(--dim)" }}>
              On <NetworkIcon networkKey={t.networkKey} size={18} />
              <b style={{ color: "var(--text)" }}>{networkByKey(t.networkKey)?.name}</b> network
              {t.contract ? ` · contract ${shortAddr(t.contract)}` : " · native asset"}
            </p>
          )}
          <Field label={`Amount (${t?.symbol ?? ""})`}>
            <input className="input num" aria-label="Amount to sell" inputMode="decimal" value={amount}
              onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
          <div className="space-y-1.5 rounded-2xl p-4 text-sm" style={{ background: "var(--surface2)" }}>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Live price</span>
              <b className="num">{p ? `${fmtPrice(p.priceUsd)} / ${t?.symbol}` : "—"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Estimated value (before provider fees)</span>
              <b className="num">{usd != null ? fmtUSD(usd) : "Enter an amount"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Estimated PKR payout</span>
              <b className="num">{pkr != null
                ? `PKR ${pkr.toLocaleString("en-PK", { maximumFractionDigits: 0 })}`
                : "—"}</b></p>
            <p className="flex justify-between"><span style={{ color: "var(--dim)" }}>Provider fee</span>
              <b>Set by off-ramp provider</b></p>
          </div>
          <Field label="Payout method (PKR)">
            <IconSelect label="Payout method" value={payout} searchable={false}
              options={[
                { value: "bank", label: "Bank account", sub: "Any Pakistani bank / IBAN",
                  icon: <span className="flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ background: "#2563eb" }}><Landmark size={17} /></span> },
                { value: "jazzcash", label: "JazzCash", sub: "Mobile wallet payout",
                  icon: <span className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#b91c1c" }}>JC</span> },
                { value: "easypaisa", label: "Easypaisa", sub: "Mobile wallet payout",
                  icon: <span className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold text-white" style={{ background: "#0a7a42" }}>EP</span> },
              ]}
              onChange={setPayout} />
          </Field>
          <NotConfigured title="Sell / fiat off-ramp" missing={[
            "Off-ramp partner account — arrange from MoonPay (moonpay.com/business) or Transak (transak.com); approved partners receive API keys + webhook secret after KYC review",
            "PKR payout rail — Safepay (safepay.pk) or PayFast Pakistan (payfast.pk) merchant account, or JazzCash/Easypaisa merchant onboarding, for bank/mobile-wallet payout",
          ]} />
          <button type="button" className="btn-primary w-full" disabled={!(amt > 0)}
            aria-label="Review sale" onClick={() => setReview(true)}>
            {amt > 0 ? `Review sale${pkr != null ? ` · ≈ PKR ${pkr.toLocaleString("en-PK", { maximumFractionDigits: 0 })}` : ""}` : "Enter an amount to sell"}
          </button>
          {review && t && (
            <Modal title="Review sale" onClose={() => setReview(false)}>
              <div className="space-y-4 text-sm">
                <div className="flex items-center gap-3">
                  <TokenIcon tokenKey={t.key} size={48} />
                  <div>
                    <p className="text-base font-extrabold">Sell {amount} {t.symbol}</p>
                    <p className="flex items-center gap-1.5" style={{ color: "var(--dim)" }}>
                      <NetworkIcon networkKey={t.networkKey} size={16} />
                      {networkByKey(t.networkKey)?.name} network
                    </p>
                  </div>
                </div>
                {[
                  ["Live price", p ? `${fmtPrice(p.priceUsd)} / ${t.symbol}` : "—"],
                  ["Estimated value", usd != null ? fmtUSD(usd) : "—"],
                  ["Estimated PKR payout", pkr != null ? `PKR ${pkr.toLocaleString("en-PK", { maximumFractionDigits: 0 })}` : "—"],
                  ["Payout method", payout === "bank" ? "Bank account" : payout === "jazzcash" ? "JazzCash" : "Easypaisa"],
                  ["Provider fee", "Quoted by the off-ramp provider at execution"],
                ].map(([k, v]) => (
                  <p key={k} className="flex justify-between gap-4">
                    <span style={{ color: "var(--dim)" }}>{k}</span><b className="num text-right">{v}</b>
                  </p>
                ))}
                {(statusQ.data?.moonpay || statusQ.data?.transak) ? (
                  <>
                    <ErrorNote text={checkoutErr} />
                    {statusQ.data?.moonpay && (
                      <button type="button" className="btn-primary w-full"
                        disabled={checkout.isPending} aria-label="Sell with MoonPay"
                        onClick={() => checkout.mutate("moonpay")}>
                        {checkout.isPending ? "Opening MoonPay…" : "Sell with MoonPay (real checkout)"}
                      </button>
                    )}
                    {statusQ.data?.transak && (
                      <button type="button" className="btn-primary w-full"
                        disabled={checkout.isPending} aria-label="Sell with Transak"
                        onClick={() => checkout.mutate("transak")}>
                        {checkout.isPending ? "Opening Transak…" : "Sell with Transak (real checkout)"}
                      </button>
                    )}
                    <p className="text-xs" style={{ color: "var(--dim)" }}>
                      Checkout opens on the provider's site; payout goes to your
                      bank/mobile wallet through them. Nothing is marked sold here
                      before the provider confirms.
                    </p>
                  </>
                ) : (
                  <>
                    <NotConfigured title="Sell execution" missing={[
                      "MoonPay partner keys (moonpay.com/business), configured by the platform operator",
                      "Or a Transak partner API key (transak.com)",
                      "PKR payout rail — Safepay (safepay.pk), PayFast Pakistan (payfast.pk), or JazzCash/Easypaisa merchant onboarding",
                    ]} />
                    <button type="button" className="btn-primary w-full" disabled>
                      Confirm sale — activates with provider
                    </button>
                  </>
                )}
                <button type="button" className="btn-ghost w-full" onClick={() => setReview(false)}>
                  Back
                </button>
              </div>
            </Modal>
          )}
          <p className="text-xs" style={{ color: "var(--dim)" }}>
            Estimates use live CoinGecko prices only. No sale is simulated or marked complete.
          </p>
        </div>
      </Card>
    </div>
  );
}

