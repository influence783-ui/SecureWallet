// Real network + token directory. Chain IDs and explorers are the public
// mainnet values. `rpcs` are public mainnet endpoints; the server verifies
// eth_chainId before trusting any balance, so a dead RPC shows as
// unreachable, never as a fake-live network. Networks without a verified
// read integration are `configured: false` (Not Configured in the UI).

export interface NetworkInfo {
  key: string;
  name: string;
  native: string;
  family: "evm" | "bitcoin" | "solana" | "tron" | "xrp" | "other";
  chainId: number | null;
  explorer: string;
  explorerTx: string; // path prefix for a tx hash
  explorerAddr: string;
  rpcs: string[];
  configured: boolean;
  verified: boolean; // a real mainnet read passed during integration testing
  color: string;
  features: string;
}

// Only networks where an actual mainnet BALANCE read succeeded in testing
// (Ethereum/Avalanche/Mantle via Routescan, Bitcoin via Blockstream,
// XRP via XRPScan). Chain-ID/health checks alone do not count as verified.
// Bitcoin re-verified 2026-12-31 through the app's own checkBalance action:
// genesis address 1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa returned a real
// mainnet balance of 57.96135897 BTC with error null (see DATA-PLAN.md).
const VERIFIED_EVM = new Set(["ethereum", "avalanche", "mantle"]);
const evm = (
  key: string, name: string, native: string, chainId: number,
  explorer: string, rpcs: string[], color: string,
): NetworkInfo => ({
  key, name, native, family: "evm", chainId, explorer,
  explorerTx: "/tx/", explorerAddr: "/address/", rpcs,
  configured: rpcs.length > 0, verified: VERIFIED_EVM.has(key), color,
  features: "Native balance, ERC-20 balances, gas estimate, tx verification",
});

export const NETWORKS: NetworkInfo[] = [
  evm("ethereum", "Ethereum", "ETH", 1, "https://etherscan.io",
    ["https://cloudflare-eth.com", "https://eth.drpc.org"], "#627EEA"),
  evm("bsc", "BNB Smart Chain", "BNB", 56, "https://bscscan.com",
    ["https://bsc-dataseed.binance.org", "https://bsc.drpc.org"], "#F0B90B"),
  evm("polygon", "Polygon", "POL", 137, "https://polygonscan.com",
    ["https://polygon.drpc.org", "https://rpc-mainnet.matic.quiknode.pro"], "#8247E5"),
  evm("arbitrum", "Arbitrum One", "ETH", 42161, "https://arbiscan.io",
    ["https://arb1.arbitrum.io/rpc", "https://arbitrum.drpc.org"], "#28A0F0"),
  evm("optimism", "Optimism", "ETH", 10, "https://optimistic.etherscan.io",
    ["https://optimism.drpc.org", "https://mainnet.optimism.io"], "#FF0420"),
  evm("base", "Base", "ETH", 8453, "https://basescan.org",
    ["https://mainnet.base.org", "https://base.drpc.org"], "#0052FF"),
  evm("avalanche", "Avalanche C-Chain", "AVAX", 43114, "https://snowtrace.io",
    ["https://avalanche.drpc.org", "https://api.avax.network/ext/bc/C/rpc"], "#E84142"),
  evm("sonic", "Sonic (Fantom)", "S", 146, "https://sonicscan.org",
    ["https://sonic.drpc.org"], "#FE9A4D"),
  evm("linea", "Linea", "ETH", 59144, "https://lineascan.build",
    ["https://linea.drpc.org"], "#61DFFF"),
  evm("zksync", "zkSync Era", "ETH", 324, "https://explorer.zksync.io",
    ["https://zksync.drpc.org", "https://mainnet.era.zksync.io"], "#8C8DFC"),
  evm("scroll", "Scroll", "ETH", 534352, "https://scrollscan.com",
    ["https://scroll.drpc.org"], "#FFDBB0"),
  evm("gnosis", "Gnosis Chain", "xDAI", 100, "https://gnosisscan.io",
    ["https://gnosis.drpc.org"], "#04795B"),
  evm("celo", "Celo", "CELO", 42220, "https://celoscan.io",
    ["https://celo.drpc.org"], "#FCFF52"),
  evm("mantle", "Mantle", "MNT", 5000, "https://mantlescan.xyz",
    ["https://mantle.drpc.org"], "#65B3AE"),
  evm("blast", "Blast", "ETH", 81457, "https://blastscan.io",
    ["https://blast.drpc.org"], "#FCFC03"),
  {
    key: "bitcoin", name: "Bitcoin", native: "BTC", family: "bitcoin",
    chainId: null, explorer: "https://blockstream.info",
    explorerTx: "/tx/", explorerAddr: "/address/",
    rpcs: ["https://blockstream.info/api"], configured: true, verified: true, color: "#F7931A",
    features: "Balance + tx verification via Blockstream mainnet API",
  },
  {
    key: "solana", name: "Solana", native: "SOL", family: "solana",
    chainId: null, explorer: "https://solscan.io",
    explorerTx: "/tx/", explorerAddr: "/account/",
    rpcs: ["https://api.mainnet-beta.solana.com"], configured: true, verified: false, color: "#9945FF",
    features: "Balance + signature status via Solana mainnet RPC",
  },
  {
    key: "tron", name: "TRON", native: "TRX", family: "tron",
    chainId: null, explorer: "https://tronscan.org",
    explorerTx: "/#/transaction/", explorerAddr: "/#/address/",
    rpcs: ["https://api.trongrid.io"], configured: true, verified: false, color: "#FF0013",
    features: "Balance via TronGrid mainnet API",
  },
  {
    key: "xrp", name: "XRP Ledger", native: "XRP", family: "xrp",
    chainId: null, explorer: "https://xrpscan.com",
    explorerTx: "/tx/", explorerAddr: "/account/",
    rpcs: ["https://s1.ripple.com:51234"], configured: true, verified: true, color: "#25A768",
    features: "Balance via XRP Ledger public server",
  },
  ...([
    ["litecoin", "Litecoin", "LTC", "https://litecoinspace.org", "#345D9D"],
    ["dogecoin", "Dogecoin", "DOGE", "https://dogechain.info", "#C2A633"],
    ["ton", "TON", "TON", "https://tonscan.org", "#0098EA"],
    ["cosmos", "Cosmos Hub", "ATOM", "https://www.mintscan.io/cosmos", "#2E3148"],
    ["polkadot", "Polkadot", "DOT", "https://polkadot.subscan.io", "#E6007A"],
    ["cardano", "Cardano", "ADA", "https://cardanoscan.io", "#0033AD"],
    ["near", "Near Protocol", "NEAR", "https://nearblocks.io", "#00EC97"],
    ["sui", "Sui", "SUI", "https://suiscan.xyz", "#4DA2FF"],
    ["aptos", "Aptos", "APT", "https://explorer.aptoslabs.com", "#4CC9C0"],
  ] as const).map(([key, name, native, explorer, color]): NetworkInfo => ({
    key, name, native, family: "other", chainId: null, explorer,
    explorerTx: "/tx/", explorerAddr: "/address/", rpcs: [],
    configured: false, verified: false, color,
    features: "Directory only — production RPC not configured yet",
  })),
];

export interface TokenInfo {
  key: string; // network:symbol-or-contract
  coinId: string; // CoinGecko id for live price
  name: string;
  symbol: string;
  networkKey: string;
  contract: string | null; // verified mainnet contract, null = native
  decimals: number;
  color: string;
}

// Verified mainnet contracts (Ethereum): USDT, USDC, LINK are the canonical
// deployments. Native assets are identified by network + native symbol.
export const TOKENS: TokenInfo[] = [
  { key: "bitcoin:BTC", coinId: "bitcoin", name: "Bitcoin", symbol: "BTC", networkKey: "bitcoin", contract: null, decimals: 8, color: "#F7931A" },
  { key: "ethereum:ETH", coinId: "ethereum", name: "Ethereum", symbol: "ETH", networkKey: "ethereum", contract: null, decimals: 18, color: "#627EEA" },
  { key: "ethereum:USDT", coinId: "tether", name: "Tether USD", symbol: "USDT", networkKey: "ethereum", contract: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6, color: "#26A17B" },
  { key: "ethereum:USDC", coinId: "usd-coin", name: "USD Coin", symbol: "USDC", networkKey: "ethereum", contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6, color: "#2775CA" },
  { key: "ethereum:LINK", coinId: "chainlink", name: "Chainlink", symbol: "LINK", networkKey: "ethereum", contract: "0x514910771AF9Ca656af840dff83E8264EcF986CA", decimals: 18, color: "#2A5ADA" },
  { key: "bsc:BNB", coinId: "binancecoin", name: "BNB", symbol: "BNB", networkKey: "bsc", contract: null, decimals: 18, color: "#F0B90B" },
  { key: "solana:SOL", coinId: "solana", name: "Solana", symbol: "SOL", networkKey: "solana", contract: null, decimals: 9, color: "#9945FF" },
  { key: "xrp:XRP", coinId: "ripple", name: "XRP", symbol: "XRP", networkKey: "xrp", contract: null, decimals: 6, color: "#25A768" },
  { key: "tron:TRX", coinId: "tron", name: "TRON", symbol: "TRX", networkKey: "tron", contract: null, decimals: 6, color: "#FF0013" },
  { key: "litecoin:LTC", coinId: "litecoin", name: "Litecoin", symbol: "LTC", networkKey: "litecoin", contract: null, decimals: 8, color: "#345D9D" },
  { key: "dogecoin:DOGE", coinId: "dogecoin", name: "Dogecoin", symbol: "DOGE", networkKey: "dogecoin", contract: null, decimals: 8, color: "#C2A633" },
  { key: "avalanche:AVAX", coinId: "avalanche-2", name: "Avalanche", symbol: "AVAX", networkKey: "avalanche", contract: null, decimals: 18, color: "#E84142" },
  { key: "polygon:POL", coinId: "polygon-ecosystem-token", name: "Polygon Ecosystem Token", symbol: "POL", networkKey: "polygon", contract: null, decimals: 18, color: "#8247E5" },
  { key: "ton:TON", coinId: "the-open-network", name: "Toncoin", symbol: "TON", networkKey: "ton", contract: null, decimals: 9, color: "#0098EA" },
  { key: "cardano:ADA", coinId: "cardano", name: "Cardano", symbol: "ADA", networkKey: "cardano", contract: null, decimals: 6, color: "#0033AD" },
  { key: "arbitrum:ETH", coinId: "ethereum", name: "Ethereum (Arbitrum)", symbol: "ETH", networkKey: "arbitrum", contract: null, decimals: 18, color: "#28A0F0" },
  { key: "base:ETH", coinId: "ethereum", name: "Ethereum (Base)", symbol: "ETH", networkKey: "base", contract: null, decimals: 18, color: "#0052FF" },
  { key: "optimism:ETH", coinId: "ethereum", name: "Ethereum (Optimism)", symbol: "ETH", networkKey: "optimism", contract: null, decimals: 18, color: "#FF0420" },
  { key: "mantle:MNT", coinId: "mantle", name: "Mantle", symbol: "MNT", networkKey: "mantle", contract: null, decimals: 18, color: "#65B3AE" },
  { key: "celo:CELO", coinId: "celo", name: "Celo", symbol: "CELO", networkKey: "celo", contract: null, decimals: 18, color: "#FCFF52" },
  { key: "gnosis:xDAI", coinId: "dai", name: "xDAI", symbol: "xDAI", networkKey: "gnosis", contract: null, decimals: 18, color: "#F5AC37" },
  { key: "sonic:S", coinId: "sonic-3", name: "Sonic", symbol: "S", networkKey: "sonic", contract: null, decimals: 18, color: "#FE9A4D" },
  { key: "cosmos:ATOM", coinId: "cosmos", name: "Cosmos Hub", symbol: "ATOM", networkKey: "cosmos", contract: null, decimals: 6, color: "#2E3148" },
  { key: "polkadot:DOT", coinId: "polkadot", name: "Polkadot", symbol: "DOT", networkKey: "polkadot", contract: null, decimals: 10, color: "#E6007A" },
  { key: "near:NEAR", coinId: "near", name: "Near Protocol", symbol: "NEAR", networkKey: "near", contract: null, decimals: 24, color: "#00EC97" },
  { key: "sui:SUI", coinId: "sui", name: "Sui", symbol: "SUI", networkKey: "sui", contract: null, decimals: 9, color: "#4DA2FF" },
  { key: "aptos:APT", coinId: "aptos", name: "Aptos", symbol: "APT", networkKey: "aptos", contract: null, decimals: 8, color: "#4CC9C0" },
];

// Official logo file (client/src/assets/icons/<icon>.png) for each network.
// Token logos are keyed by CoinGecko coin id. Bytes were downloaded from the
// CoinGecko markets API `image` field (Base chain logo from the DefiLlama
// chain-icon registry) and are owned locally — see DATA-PLAN.md.
export const NETWORK_ICONS: Record<string, string> = {
  ethereum: "ethereum", bsc: "binancecoin", polygon: "polygon-ecosystem-token",
  arbitrum: "arbitrum", optimism: "optimism", base: "base",
  avalanche: "avalanche-2", sonic: "sonic-3", linea: "linea", zksync: "zksync",
  scroll: "scroll", gnosis: "gnosis", celo: "celo", mantle: "mantle",
  blast: "blast", bitcoin: "bitcoin", solana: "solana", tron: "tron",
  xrp: "ripple", litecoin: "litecoin", dogecoin: "dogecoin",
  ton: "the-open-network", cosmos: "cosmos", polkadot: "polkadot",
  cardano: "cardano", near: "near", sui: "sui", aptos: "aptos",
};

export const COIN_IDS = [...new Set(TOKENS.map((t) => t.coinId))];

export function networkByKey(key: string): NetworkInfo | undefined {
  return NETWORKS.find((n) => n.key === key);
}
export function tokenByKey(key: string): TokenInfo | undefined {
  return TOKENS.find((t) => t.key === key);
}
