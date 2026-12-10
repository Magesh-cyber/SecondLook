import HomeScreen from '@/app/index'
import * as nativeIntents from '@/services/native-intents'
import * as api from '@/services/secondlook-api'
import { createSeekerWalletMock, renderWithProviders } from '@/test/test-utils'
import { formatPoolAge } from '@/utils/format-pool-age'
import { MEMO_PROGRAM_ADDRESS } from '@solana-program/memo'
import { fireEvent } from '@testing-library/react-native'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const wallet = vi.hoisted(() => ({ current: null as ReturnType<typeof createSeekerWalletMock> | null }))

vi.mock('@/components/seeker-wallet-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/seeker-wallet-provider')>()),
  useSeekerWallet: () => wallet.current,
}))

vi.mock('@/services/secondlook-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/secondlook-api')>()),
  fetchWalletMemory: vi.fn(),
  pingBackendHealth: vi.fn(() => Promise.resolve(true)),
  runSecondLookCheck: vi.fn(),
}))

vi.mock('@/services/native-intents', () => ({
  consumeInitialIntent: vi.fn(() => Promise.resolve(null)),
  subscribeIncomingIntent: vi.fn(() => () => {}),
  finishOverlayFlow: vi.fn(),
}))

const mockWalletMemory: api.WalletMemory = {
  wallet_address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg',
  has_history: true,
  total_portfolio_usd: 1500.25,
  total_holdings_count: 3,
  current_holding_amount: 1000,
  current_holding_usd: 120.5,
  token_realized_pnl_usd: -45.0,
  token_unrealized_pnl_usd: 10.0,
  token_buy_count: 2,
  token_sell_count: 1,
  total_realized_pnl_usd: -200.0,
  total_unrealized_pnl_usd: 50.0,
  win_rate_pct: 40.0,
  tracked_tokens_count: 5,
  top_holdings: [{ symbol: 'SOL', name: 'Solana', mint_address: 'So111', balance: 5, value_usd: 900 }],
  warnings: ['Solana win rate is 40.0% across 5 traded tokens — consider a cooldown before aping.'],
  error: null,
}

const mockCheckResult: api.SecondLookResponse = {
  verdict: 'WATCH',
  query_extracted: 'BONK',
  query_type: 'ticker',
  token: {
    symbol: 'BONK',
    name: 'Bonk',
    mint_address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    pool_address: 'Pool1',
    pool_name: 'BONK / SOL',
    dex_name: 'Raydium',
    price_usd: 0.00000192,
    price_change_24h_pct: 2.5,
    reserve_usd: 450000,
    volume_24h_usd: 1250000,
    fdv_usd: null,
    market_cap_usd: null,
    pool_created_at: null,
    pool_age_hours: 1000,
    coingecko_coin_id: 'bonk',
    image_url: null,
  },
  safety_checks: [
    { id: 'liquidity', label: 'Pool Liquidity', status: 'pass', detail: 'Strong pool liquidity ($450,000 USD).' },
  ],
  reasons: ['Selected verified BONK pool, but 1 copycat/competing mint(s) also use $BONK.'],
  copycat_count: 1,
  wallet_memory: mockWalletMemory,
  attribution: 'Data provided by CoinGecko',
}

describe('HomeScreen & SecondLookCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const baseMock = createSeekerWalletMock()
    ;(baseMock.client.rpc as Record<string, unknown>).getLatestBlockhash = vi.fn(() => ({
      send: () => Promise.resolve({ value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 100n } }),
    }))
    ;(baseMock.client.rpc as Record<string, unknown>).getSignatureStatuses = vi.fn(() => ({
      send: () => Promise.resolve({ value: [{ confirmationStatus: 'confirmed', err: null }] }),
    }))
    wallet.current = baseMock
    vi.mocked(api.fetchWalletMemory).mockResolvedValue({
      wallet_memory: { ...mockWalletMemory, has_history: false, top_holdings: [], warnings: [] },
      attribution: 'Data provided by CoinGecko',
    })
    vi.mocked(api.runSecondLookCheck).mockResolvedValue(mockCheckResult)
  })

  it('supports 1-tap Demo Portfolio, 1-tap scenario chip check, and Devnet Memo logging', async () => {
    const screen = await renderWithProviders(<HomeScreen />)

    expect(screen.getByText('SecondLook')).toBeTruthy()
    expect(screen.getByText('Solana Pre-Trade Guard')).toBeTruthy()
    expect(screen.getByText('System-Wide Android Triggers')).toBeTruthy()
    expect(screen.getByText('Verify Token')).toBeTruthy()
    expect(screen.getAllByText('Data provided by CoinGecko').length).toBeGreaterThanOrEqual(1)

    // Empty Devnet state surfaces 1-tap Preview with toly.sol CTA
    const previewCta = await screen.findByText('Preview with toly.sol')
    await fireEvent.press(previewCta)
    expect(await screen.findByText('Reset to toly.sol')).toBeTruthy()

    // True 1-tap chip runs check immediately without pressing Verify Token
    await fireEvent.press(screen.getByText('$BONK · Safe'))

    expect(await screen.findByText('WATCH')).toBeTruthy()
    expect(screen.getByText('Raydium')).toBeTruthy()
    expect(screen.getAllByText('Data provided by CoinGecko').length).toBeGreaterThanOrEqual(2)

    await fireEvent.press(screen.getByText('Log Safety Check On-Chain'))
    await new Promise((r) => setTimeout(r, 50))
    expect(wallet.current!.sendTransactions).toHaveBeenCalledOnce()
    const [instructions] = wallet.current!.sendTransactions.mock.calls[0]
    expect(instructions[0].programAddress).toBe(MEMO_PROGRAM_ADDRESS)
  })

  it('auto-runs SecondLookCheck on incoming PROCESS_TEXT intent and returns to caller on Done', async () => {
    vi.mocked(nativeIntents.consumeInitialIntent).mockResolvedValueOnce({
      actionType: 'PROCESS_TEXT',
      text: '$BONK',
      error: null,
      launchedFromExternal: true,
    })

    const screen = await renderWithProviders(<HomeScreen />)
    expect(await screen.findByText('WATCH')).toBeTruthy()
    expect(screen.getByText('Done')).toBeTruthy()
    expect(api.runSecondLookCheck).toHaveBeenCalledWith(
      '$BONK',
      expect.any(String),
      expect.objectContaining({ onWakingUp: expect.any(Function) }),
    )

    await fireEvent.press(screen.getByText('Done'))
    expect(nativeIntents.finishOverlayFlow).toHaveBeenCalledOnce()
  })

  it('formats pool age consistently with backend verdict rounding', () => {
    expect(formatPoolAge(5.23)).toBe('5.2h')
    expect(formatPoolAge(36)).toBe('1.5d')
    expect(formatPoolAge(5322.02)).toBe('222d')
  })
})
