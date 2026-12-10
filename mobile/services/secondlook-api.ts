import { AppConfig } from '@/constants/app-config'

export type VerdictType = 'SAFE' | 'WATCH' | 'AVOID'
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'info' | 'unknown'

export interface SafetyCheck {
  id: string
  label: string
  status: CheckStatus
  detail: string
}

export interface TokenSnapshot {
  symbol: string
  name: string
  mint_address: string
  pool_address: string | null
  pool_name: string | null
  dex_name: string | null
  price_usd: number | null
  price_change_24h_pct: number | null
  reserve_usd: number | null
  volume_24h_usd: number | null
  fdv_usd: number | null
  market_cap_usd: number | null
  pool_created_at: string | null
  pool_age_hours: number | null
  coingecko_coin_id: string | null
  image_url: string | null
}

export interface TokenHoldingPreview {
  symbol: string
  name: string
  mint_address: string
  balance: number
  value_usd: number | null
}

export interface WalletMemory {
  wallet_address: string
  has_history: boolean
  total_portfolio_usd: number | null
  total_holdings_count: number
  current_holding_amount: number | null
  current_holding_usd: number | null
  token_realized_pnl_usd: number | null
  token_unrealized_pnl_usd: number | null
  token_buy_count: number
  token_sell_count: number
  total_realized_pnl_usd: number | null
  total_unrealized_pnl_usd: number | null
  win_rate_pct: number | null
  tracked_tokens_count: number
  top_holdings: TokenHoldingPreview[]
  warnings: string[]
  error: string | null
}

export interface SecondLookResponse {
  verdict: VerdictType
  query_extracted: string
  query_type: 'mint' | 'ticker'
  token: TokenSnapshot | null
  safety_checks: SafetyCheck[]
  reasons: string[]
  copycat_count: number
  wallet_memory: WalletMemory | null
  attribution: string
}

export interface WalletMemoryResponse {
  wallet_memory: WalletMemory
  attribution: string
}

export interface WakeupOptions {
  onWakingUp?: () => void
}

const INITIAL_TIMEOUT_MS = 25_000
const WAKEUP_TIMEOUT_MS = 65_000
const WAKEUP_DELAY_MS = 1_500
const RETRYABLE_WAKEUP_STATUSES = new Set([502, 503, 504])

class RetryableWakeupError extends Error {}

async function fetchOnce<T>(path: string, timeoutMs: number, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(`${AppConfig.backendUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    })

    const data = await response.json().catch(() => null)
    if (!response.ok) {
      const detail =
        data && typeof data === 'object' && 'detail' in data ? String(data.detail) : `HTTP ${response.status}`
      if (RETRYABLE_WAKEUP_STATUSES.has(response.status)) {
        throw new RetryableWakeupError(detail)
      }
      throw new Error(detail)
    }

    return data as T
  } catch (error) {
    if (error instanceof RetryableWakeupError) {
      throw error
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new RetryableWakeupError('Request timed out while contacting the SecondLook server.')
    }
    if (error instanceof TypeError) {
      throw new RetryableWakeupError(`Cannot reach SecondLook server at ${AppConfig.backendUrl}.`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchJsonWithWakeup<T>(
  path: string,
  init?: RequestInit,
  options?: WakeupOptions,
): Promise<T> {
  try {
    return await fetchOnce<T>(path, INITIAL_TIMEOUT_MS, init)
  } catch (error) {
    if (!(error instanceof RetryableWakeupError)) {
      throw error
    }
    options?.onWakingUp?.()
    await new Promise((resolve) => setTimeout(resolve, WAKEUP_DELAY_MS))
    try {
      return await fetchOnce<T>(path, WAKEUP_TIMEOUT_MS, init)
    } catch (retryError) {
      if (retryError instanceof RetryableWakeupError) {
        throw new Error(
          `SecondLook server at ${AppConfig.backendUrl} did not respond after wake-up retry. Please try again.`,
        )
      }
      throw retryError
    }
  }
}

export async function pingBackendHealth(): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), WAKEUP_TIMEOUT_MS)
  try {
    const response = await fetch(`${AppConfig.backendUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export function runSecondLookCheck(
  rawText: string,
  walletAddress: string | null,
  options?: WakeupOptions,
): Promise<SecondLookResponse> {
  return fetchJsonWithWakeup<SecondLookResponse>(
    '/api/secondlook',
    {
      method: 'POST',
      body: JSON.stringify({
        raw_text: rawText,
        wallet_address: walletAddress,
      }),
    },
    options,
  )
}

export function fetchWalletMemory(
  walletAddress: string,
  options?: WakeupOptions,
): Promise<WalletMemoryResponse> {
  return fetchJsonWithWakeup<WalletMemoryResponse>(
    `/api/wallet/${encodeURIComponent(walletAddress)}/memory`,
    undefined,
    options,
  )
}
