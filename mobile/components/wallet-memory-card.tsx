import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { DEMO_MAINNET_WALLET_PRESET } from '@/constants/app-config'
import { TABULAR_NUMS, THEME } from '@/constants/theme'
import { useAccountGetBalance } from '@/features/account/use-account-get-balance'
import { fetchWalletMemory, WalletMemory } from '@/services/secondlook-api'
import { ellipsify } from '@/utils/ellipsify'
import { formatError } from '@/utils/format-error'
import { lamportsToSol } from '@/utils/lamports-to-sol'
import { useQuery } from '@tanstack/react-query'
import React, { useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native'

interface WalletMemoryCardProps {
  previewEnabled: boolean
  onTogglePreview: (enabled: boolean) => void
  previewAddress: string
  onChangePreviewAddress: (address: string) => void
  effectiveWalletAddress: string | null
}

function formatUsd(value: number | null): string {
  if (value === null || Number.isNaN(value)) return '—'
  const sign = value < 0 ? '-' : ''
  return `${sign}$${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function WalletMemoryCard({
  previewEnabled,
  onTogglePreview,
  previewAddress,
  onChangePreviewAddress,
  effectiveWalletAddress,
}: WalletMemoryCardProps) {
  const { account } = useSeekerWallet()
  const [draftAddress, setDraftAddress] = useState(previewAddress)
  const [wakingServer, setWakingServer] = useState(false)

  const balanceQuery = useAccountGetBalance({
    address: (account?.address ?? '11111111111111111111111111111111') as NonNullable<typeof account>['address'],
  })

  const memoryQuery = useQuery({
    queryKey: ['wallet-memory', effectiveWalletAddress],
    enabled: Boolean(effectiveWalletAddress),
    queryFn: async () => {
      setWakingServer(false)
      try {
        return await fetchWalletMemory(effectiveWalletAddress!, {
          onWakingUp: () => setWakingServer(true),
        })
      } finally {
        setWakingServer(false)
      }
    },
    staleTime: 60_000,
  })

  const memory: WalletMemory | undefined = memoryQuery.data?.wallet_memory

  function activateDemoPortfolio() {
    setDraftAddress(DEMO_MAINNET_WALLET_PRESET.address)
    onChangePreviewAddress(DEMO_MAINNET_WALLET_PRESET.address)
    onTogglePreview(true)
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.cardTitle}>Wallet Memory</Text>
          <Text style={styles.cardSubtitle} numberOfLines={1}>
            {previewEnabled
              ? `Mainnet demo · ${ellipsify(previewAddress || DEMO_MAINNET_WALLET_PRESET.address, 4)}`
              : account
                ? `Connected · ${ellipsify(account.address, 4)}`
                : 'Personal Solana holdings & PnL'}
          </Text>
        </View>
        {account ? (
          <View style={styles.solPill}>
            <Text style={[styles.solPillText, TABULAR_NUMS]}>
              {balanceQuery.isPending
                ? 'Devnet...'
                : balanceQuery.isError
                  ? 'Devnet Err'
                  : `${lamportsToSol(balanceQuery.data?.value ?? 0n).toFixed(3)} SOL`}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.previewToggleRow}>
        <View style={styles.previewLabelWrap}>
          <Text style={styles.previewToggleLabel}>Demo Portfolio (toly.sol)</Text>
          <Text style={styles.previewToggleHint}>Preview live Mainnet holdings & PnL</Text>
        </View>
        <Switch
          testID="preview-mainnet-switch"
          value={previewEnabled}
          onValueChange={(next) => {
            onTogglePreview(next)
            if (next && !previewAddress.trim()) {
              setDraftAddress(DEMO_MAINNET_WALLET_PRESET.address)
              onChangePreviewAddress(DEMO_MAINNET_WALLET_PRESET.address)
            }
          }}
          trackColor={{ false: '#334155', true: THEME.emerald }}
          thumbColor={THEME.textPrimary}
        />
      </View>

      {previewEnabled ? (
        <View style={styles.previewBox}>
          <View style={styles.previewInputRow}>
            <TextInput
              style={styles.previewInput}
              value={draftAddress}
              onChangeText={setDraftAddress}
              placeholder="Solana Mainnet address"
              placeholderTextColor={THEME.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              style={styles.applyBtn}
              onPress={() => onChangePreviewAddress(draftAddress.trim())}
            >
              <Text style={styles.applyBtnText}>Load</Text>
            </Pressable>
          </View>
          <Pressable
            style={styles.presetChip}
            onPress={() => {
              setDraftAddress(DEMO_MAINNET_WALLET_PRESET.address)
              onChangePreviewAddress(DEMO_MAINNET_WALLET_PRESET.address)
            }}
          >
            <Text style={styles.presetChipText}>Reset to {DEMO_MAINNET_WALLET_PRESET.label}</Text>
          </Pressable>
        </View>
      ) : null}

      {!effectiveWalletAddress ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>
            Connect your Solana wallet or toggle Demo Portfolio above to surface personal holdings and PnL alerts.
          </Text>
        </View>
      ) : memoryQuery.isPending ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={THEME.sky} />
          <Text style={styles.loadingText}>
            {wakingServer ? 'Waking up SecondLook server...' : 'Loading Solana Wallet Memory...'}
          </Text>
        </View>
      ) : memoryQuery.isError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{formatError(memoryQuery.error)}</Text>
          <Pressable style={styles.retryBtn} onPress={() => void memoryQuery.refetch()}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : memory && !memory.has_history ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>
            No Mainnet trading history found for {ellipsify(memory.wallet_address, 4)}.
          </Text>
          {!previewEnabled ? (
            <Pressable style={styles.previewActionBtn} onPress={activateDemoPortfolio}>
              <Text style={styles.previewActionBtnText}>Preview with toly.sol</Text>
            </Pressable>
          ) : null}
        </View>
      ) : memory ? (
        <View style={styles.statsWrap}>
          <View style={styles.metricsGrid}>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Portfolio</Text>
              <Text style={[styles.metricValue, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit>
                {formatUsd(memory.total_portfolio_usd)}
              </Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Realized PnL</Text>
              <Text
                style={[
                  styles.metricValue,
                  TABULAR_NUMS,
                  (memory.total_realized_pnl_usd ?? 0) < 0 ? styles.negative : styles.positive,
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatUsd(memory.total_realized_pnl_usd)}
              </Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Win Rate</Text>
              <Text style={[styles.metricValue, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit>
                {memory.win_rate_pct !== null ? `${memory.win_rate_pct.toFixed(1)}%` : '—'}
              </Text>
            </View>
          </View>

          {memory.top_holdings.length > 0 ? (
            <View style={styles.holdingsRow}>
              <Text style={styles.holdingsLabel}>Top Holdings</Text>
              <View style={styles.holdingsChips}>
                {memory.top_holdings.slice(0, 4).map((holding) => (
                  <View key={holding.mint_address || holding.symbol} style={styles.holdingChip}>
                    <Text style={[styles.holdingChipText, TABULAR_NUMS]}>
                      {holding.symbol}
                      {holding.value_usd !== null ? ` · $${holding.value_usd.toFixed(0)}` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {memory.warnings.length > 0 ? (
            <View style={styles.warningBanner}>
              {memory.warnings.map((warning, idx) => (
                <Text key={idx} style={styles.warningText}>
                  • {warning}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <CoinGeckoAttribution label={memoryQuery.data?.attribution} />
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 18,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  headerTextWrap: {
    flex: 1,
    flexShrink: 1,
  },
  cardTitle: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  cardSubtitle: {
    color: THEME.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  solPill: {
    flexShrink: 0,
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  solPillText: {
    color: THEME.sky,
    fontSize: 12,
    fontWeight: '600',
  },
  previewToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 12,
  },
  previewLabelWrap: {
    flex: 1,
  },
  previewToggleLabel: {
    color: THEME.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  previewToggleHint: {
    color: THEME.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  previewBox: {
    gap: 8,
  },
  previewInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  previewInput: {
    flex: 1,
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    color: THEME.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
  },
  applyBtn: {
    backgroundColor: THEME.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  applyBtnText: {
    color: THEME.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  presetChip: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  presetChipText: {
    color: THEME.sky,
    fontSize: 11,
    fontWeight: '600',
  },
  emptyState: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  emptyText: {
    color: THEME.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  previewActionBtn: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.emeraldSoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  previewActionBtnText: {
    color: THEME.emerald,
    fontSize: 12,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  loadingText: {
    color: THEME.textSecondary,
    fontSize: 13,
  },
  errorBox: {
    backgroundColor: THEME.roseSoft,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  errorText: {
    color: THEME.roseText,
    fontSize: 12,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  retryBtnText: {
    color: THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  statsWrap: {
    gap: 12,
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  metricBox: {
    flex: 1,
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    padding: 10,
  },
  metricLabel: {
    color: THEME.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  metricValue: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 4,
  },
  positive: {
    color: THEME.emerald,
  },
  negative: {
    color: THEME.roseText,
  },
  holdingsRow: {
    gap: 6,
  },
  holdingsLabel: {
    color: THEME.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  holdingsChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  holdingChip: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  holdingChipText: {
    color: THEME.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  warningBanner: {
    backgroundColor: THEME.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  warningText: {
    color: THEME.amberText,
    fontSize: 12,
    lineHeight: 17,
  },
})
