import { fetchWalletMemory, pingBackendHealth, runSecondLookCheck } from '@/services/secondlook-api'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('secondlook-api cold-start resilience', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('retries runSecondLookCheck once on 503 wake-up and invokes onWakingUp', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: 'Service Unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            verdict: 'SAFE',
            query_extracted: 'BONK',
            query_type: 'ticker',
            token: null,
            safety_checks: [],
            reasons: [],
            copycat_count: 0,
            wallet_memory: null,
            attribution: 'Data provided by CoinGecko',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    globalThis.fetch = fetchMock as typeof fetch
    const onWakingUp = vi.fn()

    const result = await runSecondLookCheck('$BONK', null, { onWakingUp })
    expect(onWakingUp).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.verdict).toBe('SAFE')
  })

  it('retries fetchWalletMemory once on network wake-up error', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            wallet_memory: {
              wallet_address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg',
              has_history: true,
              total_portfolio_usd: 129.43,
              total_holdings_count: 8,
              current_holding_amount: null,
              current_holding_usd: null,
              token_realized_pnl_usd: null,
              token_unrealized_pnl_usd: null,
              token_buy_count: 0,
              token_sell_count: 0,
              total_realized_pnl_usd: 0,
              total_unrealized_pnl_usd: 0,
              win_rate_pct: null,
              tracked_tokens_count: 0,
              top_holdings: [],
              warnings: [],
              error: null,
            },
            attribution: 'Data provided by CoinGecko',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )

    globalThis.fetch = fetchMock as typeof fetch
    const onWakingUp = vi.fn()

    const resp = await fetchWalletMemory('vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg', { onWakingUp })
    expect(onWakingUp).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(resp.wallet_memory.total_portfolio_usd).toBe(129.43)
  })

  it('pingBackendHealth resolves boolean without throwing', async () => {
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('offline')) as typeof fetch
    await expect(pingBackendHealth()).resolves.toBe(false)
  })
})
