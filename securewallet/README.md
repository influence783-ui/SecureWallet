# SecureWallet — Digital Wallet System with P2P Trading

A premium multi-chain crypto and PKR P2P digital wallet: live markets,
exchange/swap quotes, Binance-style USDT⇄PKR P2P trading with escrow,
wallet-to-wallet PKR payments with QR, a 28-network directory, country-based
local banks, a live crypto news slider, and a separate admin console.
Strictly no demo data — balances start at zero and provider-dependent
features stay "Not Configured" until a real provider key is connected and
tested.

## Features

- **Accounts & security** — registration with country select (flag) and
  optional phone, login with show/hide password, PBKDF2-SHA256 password/PIN
  hashing, hashed expiring sessions, login lockout, TOTP 2FA, recovery code,
  WebAuthn biometric unlock, app lock, transaction PIN.
- **PKR wallet** — wallet-to-wallet payments (search by username / wallet
  ID), QR pay, double-entry ledger in integer paisa, transaction history,
  animated "Payment Successful" popup with a professional success sound and
  a 3D animated green tick.
- **Markets & Exchange** — live CoinGecko prices, 24h change, market cap,
  volume, PKR rates and charts, auto-refreshing every 30s; live swap quotes.
- **Crypto** — 24 tokens and a 28-network directory with official icons,
  real mainnet balance reads (EVM JSON-RPC, Blockstream BTC, Solana,
  TronGrid, XRPL). Sending is signed in the user's own wallet — SecureWallet
  never holds seed phrases or private keys.
- **P2P trading (Binance-style)** — Buy/Sell USDT ads with active-ads counts
  and payment-method filters, escrow orders, buyer–seller chat, disputes,
  ratings, seller releases USDT after local-bank payment. Pakistan accounts
  get 29 banks/wallets (JazzCash, Easypaisa, UBL, HBL, Bank Alfalah, Meezan,
  MCB, Allied, Askari, Faysal, BankIslami, NBP and more, with real logos);
  21 other countries get their own local banks.
- **Dashboard** — balance, Send / Receive / Buy / Sell / Swap actions, and a
  smooth auto-sliding crypto news slider with real latest headlines.
- **Buy / Sell / Earn / Discover / NFTs** — full screens; execution activates
  only with a real, test-passed provider key (see Configuration).
- **Admin Console** — separate route `#/admin`, admin-role only: user
  management, wallet freeze, deposit/withdrawal and USDT request approvals,
  P2P oversight, audit/security logs, and the Go-Live provider checklist.
  The first registered account becomes the admin.

## Tech stack (what the code actually uses)

| Layer | Technology |
| --- | --- |
| Database | **SQLite** (single-file relational DB, `app.db`), accessed through **Drizzle ORM** with SQL migrations in `drizzle/` |
| Backend | TypeScript server actions (`server/src/actions.ts`) on the **Bun** runtime inside the Muse web-artifact (Space) runtime; typed RPC via `@hatch/space-sdk` |
| Frontend | **React 19** + **TypeScript**, **TanStack Query**, **Recharts** charts, **Lucide** icons, `qrcode` + `jsqr` for QR |
| Styling | **Tailwind CSS v4** + CSS custom properties (light/dark), Sora font, mobile-first responsive layout |
| Validation | **Zod** schemas on every server action |
| Money | PKR double-entry ledger in integer paisa (no floats); USDT in integer micro-USDT; P2P escrow orders |
| Market data | CoinGecko public API, cached in SQLite, auto-refreshing |
| Optional providers | Alchemy / Moralis / OpenSea (NFTs), 1inch / 0x / Jupiter (swap), MoonPay / Transak (buy/sell), Resend / SendGrid (email OTP), Safepay / PayFast (PKR gateway), Reown (DApp browser), CoinGecko key (higher limits) |

## Project structure

```
client/
  index.html         Entry page
  build.mjs          Client bundle script (SDK-owned config)
  src/
    App.tsx            Shell, dashboard, navigation (single slide-in menu)
    auth.tsx           Login / registration (country select, eye toggle)
    account.tsx        PKR wallet, send/receive, profile & security, history
    crypto.tsx         Markets, exchange, assets, networks, send/receive crypto
    p2p.tsx            USDT⇄PKR P2P trading (ads, escrow orders, chat)
    sections.tsx       Buy / Sell / Earn / Discover / NFTs
    news-slider.tsx    Live crypto news slider on the dashboard
    payment-success.tsx  Animated success popup + sound
    qr.tsx             Camera QR scanner (getUserMedia + jsQR)
    lock.tsx           App lock + WebAuthn biometric unlock
    admin.tsx          Admin console screens
    admin-area.tsx     Separate admin sign-in (route #/admin)
    ui.tsx             Shared UI, token/network icon components
    icons.ts           Official token/network icon registry
    assets/            Official token, network and bank logos (local files)
server/src/
  actions.ts         All typed server actions (auth, ledger, P2P, admin…)
  schema.ts          Drizzle schema (users, ledger, orders, provider keys…)
  catalog.ts         Network/token directory (chain IDs, explorers, RPCs)
  banks.ts           Country → local banks directory
  provider-keys.ts   Provider-key normalization, format checks, live tests
drizzle/             SQL migrations (applied in order, 0001–0008)
space.json           Muse Space metadata (name, slug, entry)
DATA-PLAN.md         Data sources, provenance and design decisions
.env.example         Provider variable names only — never real values
```

## Setup and run

SecureWallet is built as a **Muse TypeScript web artifact (Space)**. The
client calls typed server actions; the runtime provides the SQLite database
(`ctx.db`), file storage and the action endpoint. That is the supported way
to run it today.

Requirements: [Bun](https://bun.sh) 1.3+.

```bash
bun install        # install dependencies
bun run typecheck  # strict TypeScript check, client + server
bun run build      # build server actions + client bundle
```

Then open the app, register the first account (it becomes the admin), and
use **Admin Console (`#/admin`) → Go-Live** to connect providers.

### Deploying outside Muse (standalone)

This source is the real, complete app code, but two pieces are provided by
the Muse runtime and must be replaced for a standalone deployment:

1. **`@hatch/space-sdk`** (`defineAction`, `createActionClient`, `ctx.db`,
   `ctx.blobs`, `ctx.invalidateQueries`) is not a public npm package.
   Replace it with your own HTTP API (e.g. Bun + Hono/Express) and a SQLite
   driver (`bun:sqlite` or better-sqlite3), keeping the Drizzle schema in
   `server/src/schema.ts` and the migrations in `drizzle/` as-is. Each
   server action becomes one API route with the same Zod request/response
   schemas.
2. **Client bundling** (`client/build.mjs`) uses the SDK's Bun.build config.
   Replace it with Vite or your own Bun.build setup (React + Tailwind v4
   plugin) pointing at `client/index.html`.

All other dependencies are public npm packages at the versions pinned in
`package.json`. The database file (`app.db`) is created at runtime from the
migrations and must **never** be committed — it holds user accounts,
balances and encrypted provider keys. `.gitignore` already excludes it,
along with `.env`, `node_modules/` and all build output.

## Configuration

No secrets live in code or environment files. Provider keys are entered by
the admin inside the app — **Admin Console (`#/admin`) → Go-Live → paste key
→ Save & Test** — stored AES-GCM-encrypted in the database, with only the
last 4 characters ever shown. A feature activates only after its key passes
a live test; until then it honestly shows "Not Configured".

`.env.example` lists every supported provider variable **name** (values
intentionally empty) for reference and for a future standalone deployment
that reads configuration from the environment. Copy it to `.env` locally if
needed; never commit real values.

## Posting this project on GitHub

### 1. Create the repository on GitHub

1. Sign in at [github.com](https://github.com) → **+** (top right) →
   **New repository**.
2. Name it `securewallet`, choose **Private** (recommended) or Public.
3. Do **not** tick "Add a README" / ".gitignore" — this project already has
   them. Click **Create repository** and copy the repository URL.

### 2. Push the code from your computer

Unzip `securewallet-github-source.zip`, open a terminal inside the
`securewallet` folder, then:

```bash
git init
git add .
git status        # CHECK: no app.db, no .env, no node_modules, no dist/
git commit -m "SecureWallet — digital wallet system with P2P trading"
git branch -M main
git remote add origin https://github.com/<your-username>/securewallet.git
git push -u origin main
```

GitHub will ask you to sign in in the browser (or use a Personal Access
Token as the password). After the push, refresh the repository page — all
files should be there.

**No terminal?** Use [GitHub Desktop](https://desktop.github.com):
File → Add local repository → choose the unzipped `securewallet` folder →
Publish repository. Or on the empty repository page choose
"uploading an existing file" and drag the unzipped files in (keep the
folder structure).

### 3. Updating later

```bash
git add .
git commit -m "Describe the change"
git push
```

### Safety rules — read before pushing

- **Never commit** `app.db` (user accounts, balances, encrypted keys),
  `.env` with real values, provider keys, or user data. `.gitignore`
  already blocks them — still check `git status` before every commit.
- If a real key was ever pasted anywhere public, regenerate it at the
  provider and enter the new one in Admin Console → Go-Live.
- Keep the repository **private** if you plan to add deployment
  configuration or provider details.
