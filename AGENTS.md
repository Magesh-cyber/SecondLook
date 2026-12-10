# SecondLook — Workspace Rules

## Architecture
- Monorepo with two folders:
  - `backend/`: Python FastAPI proxy serving CoinGecko Analyst API + Solana RPC checks.
  - `mobile/`: Native Android Expo React Native app scaffolded with `npx solana-mobile@latest create`.

## Hard Hackathon Constraints (Never Violate)
1. NEVER place `COINGECKO_API_KEY` or any secret inside `mobile/`, `app.json`, or the compiled APK. All CoinGecko requests MUST go through `backend/`.
2. NEVER commit `.env` files. Maintain clean `.env.example` files in both `backend/` and `mobile/`.
3. Display visible `"Data provided by CoinGecko"` attribution on every screen/card showing market or wallet data.
4. NEVER use Expo Go for testing — Mobile Wallet Adapter requires a native Android development build (`npm run android` / `expo run:android`).
5. Use the installed Solana Mobile skill stack (`@solana/kit` + `@wallet-ui/react-native-kit`). Do not mix legacy `@solana/web3.js` hooks with `@solana/kit`.
6. Android-only features are the core value: support Android Share Sheet (`ACTION_SEND`) and Text Selection (`ACTION_PROCESS_TEXT`) to open the SecondLook check card over other apps.

## Coding Preferences
- TypeScript for `mobile/`, Python 3.11+ with `httpx` and Pydantic for `backend/`.
- Keep code clean and concise; always handle loading, empty, and error states.
- Before editing native Android configs, explain the implementation plan first.