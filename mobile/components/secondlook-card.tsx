import { CoinGeckoAttribution } from '@/components/coingecko-attribution'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { TABULAR_NUMS, THEME } from '@/constants/theme'
import { CheckStatus, SecondLookResponse, VerdictType } from '@/services/secondlook-api'
import { confirmSignature, isWalletActionCanceled } from '@/services/solana-confirm'
import { ellipsify } from '@/utils/ellipsify'
import { formatError } from '@/utils/format-error'
import { formatPoolAge } from '@/utils/format-pool-age'
import Clipboard from '@react-native-clipboard/clipboard'
import { getAddMemoInstruction } from '@solana-program/memo'
import type { Instruction } from '@solana/kit'
import React, { useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'

interface SecondLookCardProps {
  visible: boolean
  result: SecondLookResponse | null
  isPreviewWallet: boolean
  launchedFromExternal?: boolean
  onClose: () => void
}

const VERDICT_PALETTE: Record<VerdictType, { badgeBg: string; badgeBorder: string; badgeText: string; subtitle: string }> = {
  SAFE: {
    badgeBg: THEME.emeraldBadgeBg,
    badgeBorder: THEME.emerald,
    badgeText: THEME.emeraldDark,
    subtitle: 'Liquidity, pool age, and mint checks look healthy.',
  },
  WATCH: {
    badgeBg: THEME.amberBadgeBg,
    badgeBorder: THEME.amberDark,
    badgeText: THEME.amberDark,
    subtitle: 'Proceed carefully — review the warnings below.',
  },
  AVOID: {
    badgeBg: THEME.crimsonBadgeBg,
    badgeBorder: THEME.crimson,
    badgeText: THEME.crimsonDark,
    subtitle: 'High risk detected — consider skipping this entry.',
  },
}

const STATUS_BADGE: Record<CheckStatus, { label: string; color: string; bg: string }> = {
  pass: { label: 'PASS', color: THEME.emeraldDark, bg: THEME.emeraldBadgeBg },
  warn: { label: 'WARN', color: THEME.amberDark, bg: THEME.amberBadgeBg },
  fail: { label: 'RISK', color: THEME.crimsonDark, bg: THEME.crimsonBadgeBg },
  info: { label: 'INFO', color: THEME.blueDark, bg: THEME.blueBadgeBg },
  unknown: { label: 'N/A', color: THEME.sheetTextSecondary, bg: THEME.sheetTile },
}

function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.01) return `$${value.toFixed(4)}`
  if (value > 0) return `$${Number(value.toPrecision(3)).toString()}`
  return '$0.00'
}

export function SecondLookCard({
  visible,
  result,
  isPreviewWallet,
  launchedFromExternal = false,
  onClose,
}: SecondLookCardProps) {
  if (!result) return null
  const sheetKey = `${result.verdict}:${result.query_extracted}:${result.token?.mint_address ?? 'none'}`
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <SecondLookCardContent
        key={sheetKey}
        result={result}
        isPreviewWallet={isPreviewWallet}
        launchedFromExternal={launchedFromExternal}
        onClose={onClose}
      />
    </Modal>
  )
}

function SecondLookCardContent({
  result,
  isPreviewWallet,
  launchedFromExternal,
  onClose,
}: {
  result: SecondLookResponse
  isPreviewWallet: boolean
  launchedFromExternal: boolean
  onClose: () => void
}) {
  const { account, client, connect, sendTransactions } = useSeekerWallet()
  const [copiedMint, setCopiedMint] = useState(false)
  const [memoPending, setMemoPending] = useState(false)
  const [memoStatus, setMemoStatus] = useState<string | null>(null)
  const [memoError, setMemoError] = useState<string | null>(null)
  const [confirmedSignature, setConfirmedSignature] = useState<string | null>(null)

  const palette = VERDICT_PALETTE[result.verdict]
  const token = result.token
  const walletMemory = result.wallet_memory

  async function handleLogCooldown() {
    setMemoError(null)
    setConfirmedSignature(null)

    try {
      let activeAccount = account
      if (!activeAccount) {
        activeAccount = await connect()
      }

      setMemoPending(true)
      setMemoStatus('Checking Devnet balance & latest blockhash...')

      const [{ value: balance }, { value: latestBlockhash }] = await Promise.all([
        client.rpc.getBalance(activeAccount.address, { commitment: 'confirmed' }).send(),
        client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
      ])

      if (balance < 5000n) {
        throw new Error(
          `Connected Devnet wallet ${ellipsify(activeAccount.address, 4)} has 0 SOL. Fund via faucet.solana.com to sign.`,
        )
      }

      const memoText = `SecondLook|${result.verdict}|${token?.symbol ?? result.query_extracted}|${new Date().toISOString()}`
      const instructions: Instruction[] = [getAddMemoInstruction({ memo: memoText })]

      setMemoStatus('Approve signature in your wallet...')
      const signature = await sendTransactions(instructions)

      setMemoStatus('Confirming memo on Solana Devnet...')
      const confirmed = await confirmSignature({
        lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
        rpc: client.rpc,
        signature,
      })

      setConfirmedSignature(confirmed)
      setMemoStatus('Safety check logged on Solana Devnet')
    } catch (error) {
      if (isWalletActionCanceled(error)) {
        setMemoStatus(null)
        return
      }
      setMemoStatus(null)
      setMemoError(formatError(error))
    } finally {
      setMemoPending(false)
    }
  }

  return (
    <View style={styles.backdrop}>
      <Pressable style={styles.backdropTap} onPress={onClose} />
      <View style={styles.sheet}>
        <View style={styles.handle} />

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Verdict Banner */}
          <View style={styles.verdictBanner}>
            <View style={styles.verdictTopRow}>
              <View
                style={[
                  styles.verdictPill,
                  { backgroundColor: palette.badgeBg, borderColor: palette.badgeBorder },
                ]}
              >
                <Text style={[styles.verdictPillText, { color: palette.badgeText }]}>
                  {result.verdict}
                </Text>
              </View>
              <Text style={styles.queryTag} numberOfLines={1}>
                {result.query_type === 'mint' ? ellipsify(result.query_extracted, 6) : `$${result.query_extracted}`}
              </Text>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>{launchedFromExternal ? 'Done' : 'Close'}</Text>
              </Pressable>
            </View>
            <Text style={styles.verdictSubtitle}>{palette.subtitle}</Text>
          </View>

          {/* Token Market Strip */}
          {token ? (
            <View style={styles.sectionCard}>
              <View style={styles.tokenHeader}>
                <View style={styles.tokenTitleWrap}>
                  <Text style={styles.tokenSymbol}>{token.symbol}</Text>
                  <Text style={styles.tokenName} numberOfLines={1}>
                    {token.name}
                  </Text>
                </View>
                {token.dex_name ? (
                  <View style={styles.neutralBadge}>
                    <Text style={styles.neutralBadgeText}>{token.dex_name}</Text>
                  </View>
                ) : null}
              </View>

              <Pressable
                style={styles.mintRow}
                onPress={() => {
                  Clipboard.setString(token.mint_address)
                  setCopiedMint(true)
                }}
              >
                <Text style={[styles.mintText, TABULAR_NUMS]}>Mint · {ellipsify(token.mint_address, 8)}</Text>
                <Text style={styles.copyHint}>{copiedMint ? 'Copied' : 'Copy'}</Text>
              </Pressable>

              <View style={styles.metricsRow}>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>Price</Text>
                  <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                    {formatCompactUsd(token.price_usd)}
                  </Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>Liquidity</Text>
                  <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                    {formatCompactUsd(token.reserve_usd)}
                  </Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>24h Vol</Text>
                  <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                    {formatCompactUsd(token.volume_24h_usd)}
                  </Text>
                </View>
                <View style={styles.metricCell}>
                  <Text style={styles.metricLabel}>Pool Age</Text>
                  <Text style={[styles.metricVal, TABULAR_NUMS]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68}>
                    {formatPoolAge(token.pool_age_hours)}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {/* Safety & Authenticity Checklist */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Safety & Authenticity Checks</Text>
            {result.safety_checks.map((check) => {
              const badge = STATUS_BADGE[check.status]
              return (
                <View key={check.id} style={styles.checkRow}>
                  <View style={[styles.checkBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.checkBadgeText, { color: badge.color }]}>{badge.label}</Text>
                  </View>
                  <View style={styles.checkBody}>
                    <Text style={styles.checkLabel}>{check.label}</Text>
                    <Text style={styles.checkDetail}>{check.detail}</Text>
                  </View>
                </View>
              )
            })}
          </View>

          {/* Personal Wallet Memory */}
          <View style={styles.sectionCard}>
            <View style={styles.memoryHeaderRow}>
              <Text style={styles.sectionTitle}>Personal Wallet Memory</Text>
              {walletMemory ? (
                <View style={styles.neutralBadge}>
                  <Text style={styles.neutralBadgeText}>
                    {isPreviewWallet ? 'toly.sol Preview' : 'Connected Wallet'}
                  </Text>
                </View>
              ) : null}
            </View>

            {!walletMemory ? (
              <Text style={styles.mutedText}>
                Connect a wallet or enable Demo Portfolio on the home screen to check your holdings and prior PnL.
              </Text>
            ) : walletMemory.error ? (
              <Text style={styles.errorInlineText}>{walletMemory.error}</Text>
            ) : !walletMemory.has_history ? (
              <Text style={styles.mutedText}>
                No prior Mainnet trades recorded for {ellipsify(walletMemory.wallet_address, 4)}.
              </Text>
            ) : (
              <View style={styles.memoryBody}>
                <View style={styles.memoryStatsRow}>
                  <View style={styles.memoryStatCell}>
                    <Text style={styles.metricLabel}>Current Holding</Text>
                    <Text style={[styles.metricVal, TABULAR_NUMS]}>
                      {walletMemory.current_holding_amount !== null
                        ? `${walletMemory.current_holding_amount.toLocaleString()} ($${(walletMemory.current_holding_usd ?? 0).toFixed(2)})`
                        : 'None'}
                    </Text>
                  </View>
                  <View style={styles.memoryStatCell}>
                    <Text style={styles.metricLabel}>Past Token PnL</Text>
                    <Text style={[styles.metricVal, TABULAR_NUMS]}>
                      {walletMemory.token_realized_pnl_usd !== null
                        ? `$${walletMemory.token_realized_pnl_usd.toFixed(2)} (${walletMemory.token_buy_count}B/${walletMemory.token_sell_count}S)`
                        : 'No prior trades'}
                    </Text>
                  </View>
                </View>

                {walletMemory.warnings.length > 0 ? (
                  <View style={styles.warningsList}>
                    {walletMemory.warnings.map((warning, idx) => (
                      <Text key={idx} style={styles.warningItemText}>
                        • {warning}
                      </Text>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.cleanMemoryText}>
                    Clean history — no prior losses or FOMO entries on this token.
                  </Text>
                )}
              </View>
            )}
          </View>

          {/* 1-Tap On-Chain Action */}
          <View style={styles.sectionCard}>
            <View style={styles.memoryHeaderRow}>
              <Text style={styles.sectionTitle}>On-Chain Verification</Text>
              <View style={styles.neutralBadge}>
                <Text style={styles.neutralBadgeText}>Devnet Memo</Text>
              </View>
            </View>
            <Text style={styles.mutedText}>Record a timestamped check via Mobile Wallet Adapter</Text>

            <Pressable
              style={[styles.memoBtn, memoPending && styles.memoBtnDisabled]}
              disabled={memoPending}
              onPress={() => void handleLogCooldown()}
            >
              {memoPending ? (
                <ActivityIndicator size="small" color={THEME.buttonText} />
              ) : (
                <Text style={styles.memoBtnText}>
                  {account ? 'Log Safety Check On-Chain' : 'Connect Wallet & Log Check'}
                </Text>
              )}
            </Pressable>

            {memoStatus ? <Text style={styles.memoStatusText}>{memoStatus}</Text> : null}
            {memoError ? <Text style={styles.errorInlineText}>{memoError}</Text> : null}

            {confirmedSignature ? (
              <Pressable
                style={styles.explorerLink}
                onPress={() =>
                  void Linking.openURL(`https://explorer.solana.com/tx/${confirmedSignature}?cluster=devnet`)
                }
              >
                <Text style={styles.explorerLinkText}>
                  Confirmed · {ellipsify(confirmedSignature, 8)} (Open Explorer)
                </Text>
              </Pressable>
            ) : null}
          </View>

          <CoinGeckoAttribution align="center" label={result.attribution} variant="light" />
        </ScrollView>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'flex-end',
  },
  backdropTap: {
    flex: 1,
  },
  sheet: {
    backgroundColor: THEME.sheetBg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: THEME.sheetBorder,
    maxHeight: '89%',
    paddingTop: 10,
    paddingHorizontal: 18,
    paddingBottom: 20,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#D4D4D8',
    alignSelf: 'center',
    marginBottom: 14,
  },
  scrollContent: {
    gap: 12,
    paddingBottom: 18,
  },
  verdictBanner: {
    backgroundColor: THEME.sheetTile,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    padding: 14,
    gap: 8,
  },
  verdictTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  verdictPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  verdictPillText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  queryTag: {
    color: THEME.sheetTextPrimary,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  closeBtn: {
    backgroundColor: THEME.sheetBg,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  closeBtnText: {
    color: THEME.sheetTextPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  verdictSubtitle: {
    color: THEME.sheetTextSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  sectionCard: {
    backgroundColor: THEME.sheetBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    padding: 14,
    gap: 10,
  },
  sectionTitle: {
    color: THEME.sheetTextPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  tokenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  tokenTitleWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flex: 1,
  },
  tokenSymbol: {
    color: THEME.sheetTextPrimary,
    fontSize: 20,
    fontWeight: '800',
  },
  tokenName: {
    color: THEME.sheetTextSecondary,
    fontSize: 13,
    flex: 1,
  },
  neutralBadge: {
    backgroundColor: THEME.sheetTile,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  neutralBadgeText: {
    color: THEME.sheetTextSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  mintRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: THEME.sheetTile,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  mintText: {
    color: THEME.sheetTextSecondary,
    fontSize: 12,
  },
  copyHint: {
    color: THEME.blueDark,
    fontSize: 12,
    fontWeight: '600',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  metricCell: {
    flex: 1,
    backgroundColor: THEME.sheetTile,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    borderRadius: 10,
    padding: 9,
  },
  metricLabel: {
    color: THEME.sheetTextMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  metricVal: {
    color: THEME.sheetTextPrimary,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 3,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkBadge: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    minWidth: 46,
    alignItems: 'center',
  },
  checkBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  checkBody: {
    flex: 1,
  },
  checkLabel: {
    color: THEME.sheetTextPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  checkDetail: {
    color: THEME.sheetTextSecondary,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  memoryHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  memoryBody: {
    gap: 8,
  },
  memoryStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  memoryStatCell: {
    flex: 1,
    backgroundColor: THEME.sheetTile,
    borderWidth: 1,
    borderColor: THEME.sheetBorder,
    borderRadius: 10,
    padding: 9,
  },
  warningsList: {
    backgroundColor: THEME.crimsonBadgeBg,
    borderColor: 'rgba(220, 38, 38, 0.25)',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  warningItemText: {
    color: THEME.crimsonDark,
    fontSize: 12,
    lineHeight: 17,
  },
  cleanMemoryText: {
    color: THEME.emeraldDark,
    fontSize: 12,
    fontWeight: '600',
  },
  mutedText: {
    color: THEME.sheetTextSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  memoBtn: {
    backgroundColor: THEME.buttonBg,
    borderWidth: 1.5,
    borderColor: THEME.buttonText,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  memoBtnDisabled: {
    opacity: 0.65,
  },
  memoBtnText: {
    color: THEME.buttonText,
    fontSize: 14,
    fontWeight: '800',
  },
  memoStatusText: {
    color: THEME.blueDark,
    fontSize: 12,
    fontWeight: '500',
  },
  errorInlineText: {
    color: THEME.crimsonDark,
    fontSize: 12,
    lineHeight: 17,
  },
  explorerLink: {
    backgroundColor: THEME.emeraldBadgeBg,
    borderWidth: 1,
    borderColor: 'rgba(5, 150, 105, 0.35)',
    borderRadius: 10,
    padding: 10,
  },
  explorerLinkText: {
    color: THEME.emeraldDark,
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
})
