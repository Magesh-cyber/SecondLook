# SecondLook — Solana Pre-Trade Guard

> **Truecaller for Solana tokens on Android & Solana Seeker.**
> Built during **Dec 1–15, 2026** for the **CoinGecko × Superteam Long Tail Hackathon (Seeker Mobile Apps Track)**.
> Check any `$TICKER`, tweet, DEX URL, or chart screenshot right from Chrome, X, Telegram, or Notes — powered by CoinGecko Onchain intelligence, Solana RPC authority checks, personal Wallet Memory, and Mobile Wallet Adapter.

- **Live Backend API**: [`https://secondlook-api-k51z.onrender.com`](https://secondlook-api-k51z.onrender.com/health) (`GET /health`)

---

## Problem & Solution

Solana memecoin and DEX traders constantly jump from an X post, Telegram alpha chat, or DexScreener screenshot straight into a swap without checking:
1. Whether a `$TICKER` matches the **authentic CoinGecko-verified pool** or one of several copycat mints.
2. Whether an unverified token still has **active Mint or Freeze authority** on Solana (while recognizing regulated stablecoins & tokenized RWAs like `USDC` or `TSLAx`).
3. Whether **their own wallet** already holds the token or has a history of losses / tilt on it.

**SecondLook** embeds directly into Android's OS-level text selection and share workflows so a single tap opens an instant `SAFE` / `WATCH` / `AVOID` reality check over whatever app you're reading — then lets you log an on-chain cooldown check via **Mobile Wallet Adapter (MWA)**.

---

## 3 OS-Native Android Entry Points

| Android Entry Point | Native Wiring | What SecondLook Does |
|---|---|---|
| **Highlight Text (`ACTION_PROCESS_TEXT`)** | `<intent-filter>` on `MainActivity` reading `EXTRA_PROCESS_TEXT` (`CharSequence`) | Highlight any `$TICKER` or mint in Chrome, X, Telegram, or Notes → tap **SecondLook** → instant `SecondLookCard` overlay (`Done` returns you to the source app). |
| **Share Tweet / DEX Link (`ACTION_SEND`, `text/plain`)** | Reads `EXTRA_TEXT` (`SpannableString`-safe) + URL parser | Extracts Solana addresses from `dexscreener.com/solana/...`, `birdeye.so/token/...`, `solscan.io/token/...`, `pump.fun/...`, and `jup.ag/swap/...`, resolving DexScreener pool addresses to their underlying `base_token` mint before RPC checks. |
| **Screenshot OCR (`ACTION_SEND`, `image/*`)** | Bundled offline `com.google.mlkit:text-recognition:16.0.1` on `EXTRA_STREAM` URI | Runs offline on-device Latin OCR on shared chart/chat screenshots, filters chart UI noise (`BUY`, `SELL`, `USD`, `VOL`, `MCAP`, `24H`, `AM`, `PM`), extracts the pair/ticker/mint, and opens `SecondLookCard`. |

---

## CoinGecko Analyst API Integration

All CoinGecko calls run exclusively through the Python FastAPI proxy (`backend/`), keeping `COINGECKO_API_KEY` completely out of the Android APK:

- `GET /onchain/search/pools?network=solana&include=base_token,quote_token,dex` — highest-liquidity authentic pool selection & copycat mint counting.
- `GET /onchain/networks/solana/tokens/{address}/pools?include=base_token,quote_token,dex` — mint-level pool depth, DEX resolution, and pool creation age (`pool_created_at`).
- `GET /onchain/networks/solana/pools/{address}?include=base_token,quote_token,dex` — DexScreener pair/pool URL resolution to underlying `base_token` mint.
- `GET /onchain/wallets/{address}/balances?networks=solana` — current holdings and portfolio value.
- `GET /onchain/wallets/{address}/pnl?networks=solana` — realized/unrealized PnL per token and win-rate behavior alerts.

Visible **[Data provided by CoinGecko](https://www.coingecko.com?utm_source=secondlook&utm_medium=referral)** attribution is rendered on every market and wallet screen.

---

## Solana Mobile Wallet Adapter & Devnet Proof

- Built on **`@solana/kit`**, **`@wallet-ui/react-native-kit`**, **`@solana-mobile/seeker-connect-react-native`**, and **`@solana-program/memo`** (native Android development/release builds — never Expo Go).
- **1-Tap Cooldown Logging**: Inside `SecondLookCard`, tapping **Log Safety Check On-Chain** constructs an SPL Memo instruction (`SecondLook|<VERDICT>|<SYMBOL>|<TIMESTAMP>`), requests signature approval via MWA, and confirms the transaction on Solana Devnet.
- **Verified Devnet Memo Transaction**:
  - [`4uvd55x1JempTVzJb6UN7SDmgeAXJaHnyxy4MeUcC56bK6dQMAAGUzcQQ2XBzjwMoPRPAsZfxPAPnjkX4a2dDpbz`](https://explorer.solana.com/tx/4uvd55x1JempTVzJb6UN7SDmgeAXJaHnyxy4MeUcC56bK6dQMAAGUzcQQ2XBzjwMoPRPAsZfxPAPnjkX4a2dDpbz?cluster=devnet) (`SecondLook|SAFE|Bonk|2026-12-09T16:50:22.820Z`)

---

## Architecture

```text
SecondLook/
├── backend/                 # Python 3.13 FastAPI proxy (CoinGecko Pro/Analyst + Solana RPC)
│   ├── app/
│   │   ├── main.py          # GET /health, GET /api/wallet/{addr}/memory, POST /api/secondlook
│   │   └── services/        # extractor.py, coingecko.py, solana_rpc.py, verdict.py
│   └── tests/               # pytest suite
├── mobile/                  # Expo React Native Android app (@solana/kit + MWA + ML Kit)
│   ├── app/                 # HomeScreen + cold-start health warm-up
│   ├── components/          # SecondLookCard bottom sheet, WalletMemoryCard, CoinGeckoAttribution
│   ├── plugins/             # Config plugins (intents + ML Kit, Windows CMake, release signing)
│   ├── services/            # secondlook-api.ts (65s wake-up retry), native-intents.ts, solana-confirm.ts
│   └── scripts/             # build-release-apk.ps1
└── render.yaml              # One-click Render Web Service blueprint for backend/
```

---

## Local Development & Deployment

### 1. Backend (`backend/`)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env   # Add your COINGECKO_API_KEY
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
Deploy to **Render** directly via [`render.yaml`](render.yaml) (set `COINGECKO_API_KEY` in the Render dashboard).

### 2. Mobile Dev Build (`mobile/`)
```bash
cd mobile
npm install
cp .env.example .env   # Set EXPO_PUBLIC_BACKEND_URL=http://localhost:8000 (or your Render URL)
npx solana-mobile@latest doctor
adb reverse tcp:8000 tcp:8000
npm run android
```

### 3. Standalone Release APK (`mobile/`)
Set `EXPO_PUBLIC_BACKEND_URL=https://secondlook-api-k51z.onrender.com` in `mobile/.env` and export your keystore variables (`SECONDLOOK_UPLOAD_STORE_FILE`, `SECONDLOOK_UPLOAD_STORE_PASSWORD`, `SECONDLOOK_UPLOAD_KEY_ALIAS`, `SECONDLOOK_UPLOAD_KEY_PASSWORD`), then run:
```powershell
.\mobile\scripts\build-release-apk.ps1
```
Output APK: `mobile/android/app/build/outputs/apk/release/app-release.apk`.

### 4. Installing the APK on Android / Solana Seeker
- **Via ADB (USB or wireless debugging)**:
  ```bash
  adb install -r app-release.apk
  ```
- **Direct device install**: Download `app-release.apk` from the GitHub Release on your Solana Seeker or Android phone, allow installation from the browser/file manager if prompted, and open **SecondLook**.

---

## Hackathon Submission Links

- **Live Backend**: `https://secondlook-api-k51z.onrender.com`
- **Screenshots**: _[Add screenshots from Pixel_7 / Seeker device]_
- **Demo Video (≤3 minutes)**: _[Add ≤3-minute demo video link]_
- **GitHub Release APK**: _[Add GitHub Release `app-release.apk` link]_
