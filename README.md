# SecondLook — Pre-Trade Solana Token Verification

> **System-level pre-trade verification for Android & Solana Seeker.**
> Built during **Dec 1–15, 2026** for the **CoinGecko × Superteam Long Tail Hackathon** (*Seeker Mobile Apps with CoinGecko Data* track).
> Inspect any `$TICKER`, tweet, DEX URL, or chart screenshot directly from Chrome, X, Telegram, or Notes — powered by CoinGecko Onchain intelligence, Solana RPC authority checks, Wallet Memory, and Mobile Wallet Adapter.

* **Installable Release APK:** [Download `app-release.apk` (`v1.0.0`)](https://github.com/Magesh-cyber/SecondLook/releases/tag/v1.0.0)
* **Live Backend API:** [`https://secondlook-api-k51z.onrender.com`](https://secondlook-api-k51z.onrender.com/health) (`GET /health`)
* **Demo Video (≤ 3 minutes):** [Watch Walkthrough](https://www.youtube.com/watch?v=7J9xQhWdWpw)
* **Verified Devnet Memo Proof:** [`4uvd55x1...4a2dDpbz`](https://explorer.solana.com/tx/4uvd55x1JempTVzJb6UN7SDmgeAXJaHnyxy4MeUcC56bK6dQMAAGUzcQQ2XBzjwMoPRPAsZfxPAPnjkX4a2dDpbz?cluster=devnet)

---

## Why SecondLook Only Makes Sense on a Phone

On desktop, traders rely on browser extensions that inject token warnings onto web pages. On mobile, traders discover tokens inside native apps—X (Twitter), Telegram, Discord, and DexScreener—where browser extensions do not run. Copying contract addresses back and forth between chat apps, block explorers, and DEX tabs creates friction that often leads to buying copycat mints or illiquid pools.

**SecondLook** embeds directly into Android's OS-level text-selection menu and Share Sheet, turning any highlight, link, or screenshot on a phone into an instant **`SAFE`**, **`WATCH`**, or **`AVOID`** risk card over the active app—followed by a one-tap on-chain cooldown check via **Mobile Wallet Adapter (MWA)**.

### 3 OS-Native Android Entry Points

| Android Entry Point | Native Wiring | What SecondLook Does |
| :--- | :--- | :--- |
| **Highlight Text (`ACTION_PROCESS_TEXT`)** | `<intent-filter>` on `MainActivity` reading `EXTRA_PROCESS_TEXT` (`CharSequence`) | Highlight any `$TICKER` or mint address in Chrome, X, Telegram, or Notes → tap **SecondLook** → instant `SecondLookCard` overlay (`Done` returns directly to the source app). |
| **Share Tweet / DEX Link (`ACTION_SEND`, `text/plain`)** | Reads `EXTRA_TEXT` (`SpannableString`-safe) + URL parser | Extracts Solana addresses from `dexscreener.com/solana/...`, `birdeye.so/token/...`, `solscan.io/token/...`, `pump.fun/...`, and `jup.ag/swap/...`, resolving DexScreener pool addresses to their underlying `base_token` mint before RPC checks. |
| **Screenshot OCR (`ACTION_SEND`, `image/*`)** | Bundled offline `com.google.mlkit:text-recognition:16.0.1` on `EXTRA_STREAM` URI | Runs offline on-device Latin OCR on shared chart/chat screenshots, filters UI noise (`BUY`, `SELL`, `USD`, `VOL`, `MCAP`, `24H`, `AM`, `PM`), extracts the ticker or mint, and opens `SecondLookCard`. |

---

## Judge Verification Guide

### 1. Install the Release APK
1. Download `app-release.apk` from the [GitHub `v1.0.0` Release](https://github.com/Magesh-cyber/SecondLook/releases/tag/v1.0.0) on an Android 7.0+ device, Solana Seeker, or Android emulator.
2. Install the APK (enable **Install unknown apps** for your browser if prompted) and launch **SecondLook**.
3. The app is pre-configured to connect out of the box to `https://secondlook-api-k51z.onrender.com`.
   > **Cold-start note:** The backend runs on a free-tier Render Web Service. If it has been idle, the first lookup typically displays *"Waking up SecondLook server..."* and completes in ~30–45 seconds; subsequent lookups respond in ~1–2 seconds.

### 2. Test Core Risk Scenarios (In-App Presets)
Tap the quick-test chips on the home screen to verify live risk classification:
* **`$BONK · Safe`:** Verifies a liquid, CoinGecko-listed Solana token with revoked mint and freeze authorities (`SAFE`).
* **`$TSLAx · RWA`:** Verifies a regulated tokenized equity (Backed Finance xStocks) where issuer-managed authorities are recognized as compliant rather than false-flagged (`SAFE` with `INFO` badge).
* **`DEX URL`:** Resolves a Raydium/DexScreener pool link to its underlying Solana `base_token` mint automatically.
* **`Copycat · Avoid`:** Flags an unverified `$PEPE` lookalike mint with active mint authority and thin pool reserves (`AVOID`).

### 3. Test OS-Level Triggers (Outside the App)
* **Text Selection (`ACTION_PROCESS_TEXT`):** Open Chrome, type `$BONK` or `$TSLAx` into any page or search bar, long-press to select it, open the **`⋮`** menu, and tap **SecondLook**.
* **Screenshot OCR (`ACTION_SEND` Image):** Take a screenshot containing a Solana ticker (such as `$BONK` or `$ORBIO`), tap **Share**, and choose **SecondLook** to verify offline on-device OCR extraction.
* **DEX Link Share (`ACTION_SEND` Text):** Share any DexScreener, Birdeye, or Jupiter URL to **SecondLook**.

### 4. Test Wallet Memory & Mobile Wallet Adapter (Connect + Sign)
1. **Wallet Memory (`toly.sol` Preview):** Tap **Preview with `toly.sol`** inside the *Wallet Memory* card to inspect live CoinGecko Mainnet balances and historical PnL alerts for a public Solana wallet.
2. **Connect Wallet (MWA):** Tap **Connect** in the top-right header and choose **Phantom**, **Solflare**, **Seed Vault Wallet**, or **Fake Wallet** (if using Phantom or Solflare, switch to **Solana Devnet** in Developer Settings and claim test SOL at `faucet.solana.com`). Approve the read-only public address authorization.
3. **Sign On-Chain Attestation:** Open `$BONK · Safe`, scroll down on `SecondLookCard`, and tap **Log Safety Check On-Chain**. Approve the zero-value **Devnet SPL Memo** transaction in your wallet to confirm signing and inspect the live Solana Explorer transaction link.

---

## How CoinGecko API Is Used

All CoinGecko requests route exclusively through the Python FastAPI proxy (`backend/`), keeping `COINGECKO_API_KEY` out of the Android APK:

* `GET /onchain/search/pools?network=solana&include=base_token,quote_token,dex` — highest-liquidity authentic pool selection and copycat mint detection.
* `GET /onchain/networks/solana/tokens/{address}/pools?include=base_token,quote_token,dex` — mint-level USD liquidity depth, DEX resolution, and pool creation age (`pool_created_at`).
* `GET /onchain/networks/solana/pools/{address}?include=base_token,quote_token,dex` — DexScreener pool/pair URL resolution to the underlying `base_token` mint.
* `GET /onchain/wallets/{address}/balances?networks=solana` — live Solana token holdings and portfolio valuation.
* `GET /onchain/wallets/{address}/pnl?networks=solana` — realized and unrealized PnL per token for **Wallet Memory** behavior alerts.

Visible **[Data provided by CoinGecko](https://www.coingecko.com?utm_source=secondlook&utm_medium=referral)** attribution is rendered wherever CoinGecko market, pool, or wallet data appears.

---

## How Solana Mobile Is Used

* **Native Android / Expo Build:** Built from the official Solana Mobile Expo stack using **`@solana/kit`**, **`@wallet-ui/react-native-kit`**, **`@solana-mobile/seeker-connect-react-native`**, and **`@solana-program/memo`** (native Android development and release builds—not a wrapped web app or PWA).
* **Mobile Wallet Adapter (MWA) Connect & Sign:** Uses MWA `authorize` for read-only public address discovery and `signAndSendTransactions` for native transaction signing across Seed Vault Wallet, Phantom, Solflare, and Fake Wallet.
* **1-Tap Devnet Cooldown Attestation:** Tapping **Log Safety Check On-Chain** builds an SPL Memo instruction (`SecondLook|<VERDICT>|<SYMBOL>|<TIMESTAMP>`), signs it via MWA, and confirms it on Solana Devnet:
  * **Verified Devnet Transaction:** [`4uvd55x1JempTVzJb6UN7SDmgeAXJaHnyxy4MeUcC56bK6dQMAAGUzcQQ2XBzjwMoPRPAsZfxPAPnjkX4a2dDpbz`](https://explorer.solana.com/tx/4uvd55x1JempTVzJb6UN7SDmgeAXJaHnyxy4MeUcC56bK6dQMAAGUzcQQ2XBzjwMoPRPAsZfxPAPnjkX4a2dDpbz?cluster=devnet) (`SecondLook|SAFE|Bonk|2026-12-09T16:50:22.820Z`)

---

## Screenshots

| Home & Wallet Memory | Safe Verdict (`$BONK`) | RWA Compliance (`$TSLAx`) | Copycat / Risk (`AVOID`) |
| :---: | :---: | :---: | :---: |
| ![Home Screen](docs/screenshots/home.png) | ![BONK Safe](docs/screenshots/bonk-safe.png) | ![TSLAx RWA](docs/screenshots/tslax-rwa.png) | ![Avoid Verdict](docs/screenshots/copycat-avoid.png) |

---

## Architecture

```text
SecondLook/
├── backend/                 # Python 3.13 FastAPI proxy (CoinGecko Analyst + Solana RPC)
│   ├── app/
│   │   ├── main.py          # GET /health, GET /api/wallet/{addr}/memory, POST /api/secondlook
│   │   └── services/        # extractor.py, coingecko.py, solana_rpc.py, verdict.py
│   ├── tests/               # pytest suite
│   └── .env.example
├── mobile/                  # Expo React Native Android app (@solana/kit + MWA + ML Kit)
│   ├── app/                 # HomeScreen + cold-start health warm-up
│   ├── components/          # SecondLookCard sheet, WalletMemoryCard, CoinGeckoAttribution
│   ├── plugins/             # Config plugins (intents + ML Kit, Windows CMake, release signing)
│   ├── services/            # secondlook-api.ts (wake-up retry), native-intents.ts, solana-confirm.ts
│   ├── scripts/             # build-release-apk.ps1
│   └── .env.example
├── docs/
│   └── screenshots/         # Device screenshots for README & Superteam Earn
└── render.yaml              # Render Web Service blueprint for backend/
```

---

## Local Development & Build Setup

### 1. Backend (`backend/`)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Add your COINGECKO_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

**`backend/.env.example`**
```env
COINGECKO_API_KEY=your_coingecko_api_key_here
COINGECKO_API_TIER=analyst
SOLANA_RPC_URL=[https://api.mainnet-beta.solana.com](https://api.mainnet-beta.solana.com)
CORS_ORIGINS=*
```

### 2. Mobile Dev Build (`mobile/`)
```bash
cd mobile
npm install
cp .env.example .env   # Set EXPO_PUBLIC_BACKEND_URL=http://localhost:8000 (or your Render URL)
npx solana-mobile@latest doctor
adb reverse tcp:8000 tcp:8000
npm run android
```

**`mobile/.env.example`**
```env
EXPO_PUBLIC_BACKEND_URL=[https://secondlook-api-k51z.onrender.com](https://secondlook-api-k51z.onrender.com)
```

### 3. Standalone Release APK (`mobile/`)
Set `EXPO_PUBLIC_BACKEND_URL=https://secondlook-api-k51z.onrender.com` in `mobile/.env` and export your keystore environment variables (`SECONDLOOK_UPLOAD_STORE_FILE`, `SECONDLOOK_UPLOAD_STORE_PASSWORD`, `SECONDLOOK_UPLOAD_KEY_ALIAS`, `SECONDLOOK_UPLOAD_KEY_PASSWORD`), then run:
```powershell
.\mobile\scripts\build-release-apk.ps1
```
Output APK: `mobile/android/app/build/outputs/apk/release/app-release.apk`.

### 4. Verification Tests
```bash
# Backend
cd backend && pytest

# Mobile
cd mobile && npx tsc --noEmit && npx eslint app components constants services utils test plugins && npx vitest run
```
