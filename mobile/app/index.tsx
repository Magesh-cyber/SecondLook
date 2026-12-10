import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { SecondLookCard } from '@/components/secondlook-card'
import { WalletMemoryCard } from '@/components/wallet-memory-card'
import { DEMO_MAINNET_WALLET_PRESET, DEMO_SCENARIO_PRESETS } from '@/constants/app-config'
import { THEME } from '@/constants/theme'
import {
  consumeInitialIntent,
  finishOverlayFlow,
  IncomingIntentPayload,
  subscribeIncomingIntent,
} from '@/services/native-intents'
import { pingBackendHealth, runSecondLookCheck, SecondLookResponse } from '@/services/secondlook-api'
import { isWalletActionCanceled } from '@/services/solana-confirm'
import { ellipsify } from '@/utils/ellipsify'
import { formatError } from '@/utils/format-error'
import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const ANDROID_TRIGGERS = [
  {
    id: 'highlight',
    badge: 'Aa',
    title: 'Highlight Text:',
    detail: 'Select any $TICKER in Chrome, X, or Telegram → tap SecondLook',
  },
  {
    id: 'share-url',
    badge: '↗',
    title: 'Share DEX Links:',
    detail: 'Share any DexScreener, Birdeye, or Pump.fun URL to SecondLook',
  },
  {
    id: 'ocr',
    badge: '◎',
    title: 'Screenshot OCR:',
    detail: 'Share any chart screenshot to scan tickers offline on-device',
  },
] as const

export default function HomeScreen() {
  const { account, connect, disconnect } = useSeekerWallet()
  const [rawText, setRawText] = useState('')
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [previewAddress, setPreviewAddress] = useState<string>(DEMO_MAINNET_WALLET_PRESET.address)

  const [checking, setChecking] = useState(false)
  const [wakingServer, setWakingServer] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [result, setResult] = useState<SecondLookResponse | null>(null)
  const [sheetVisible, setSheetVisible] = useState(false)
  const [launchedFromExternal, setLaunchedFromExternal] = useState(false)

  const effectiveWalletAddress = previewEnabled
    ? previewAddress.trim() || null
    : (account?.address ?? null)

  const effectiveWalletRef = useRef<string | null>(effectiveWalletAddress)
  useEffect(() => {
    effectiveWalletRef.current = effectiveWalletAddress
  }, [effectiveWalletAddress])

  useEffect(() => {
    void pingBackendHealth()
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void pingBackendHealth()
      }
    })
    return () => sub.remove()
  }, [])

  const executeCheck = useCallback(async (queryText: string, externalLaunch: boolean) => {
    const trimmed = queryText.trim()
    if (!trimmed) {
      setCheckError('Paste a $TICKER, DEX link, or Solana mint address first.')
      return
    }
    setLaunchedFromExternal(externalLaunch)
    setCheckError(null)
    setWakingServer(false)
    setChecking(true)
    try {
      const response = await runSecondLookCheck(trimmed, effectiveWalletRef.current, {
        onWakingUp: () => setWakingServer(true),
      })
      setResult(response)
      setSheetVisible(true)
    } catch (error) {
      setCheckError(formatError(error))
    } finally {
      setChecking(false)
      setWakingServer(false)
    }
  }, [])

  const handleIncomingIntent = useCallback(
    (payload: IncomingIntentPayload) => {
      if (payload.error) {
        setLaunchedFromExternal(payload.launchedFromExternal)
        setSheetVisible(false)
        setRawText(payload.text || '')
        setCheckError(payload.error)
        return
      }
      if (!payload.text.trim()) {
        setLaunchedFromExternal(payload.launchedFromExternal)
        setCheckError('No token or text found in the shared item.')
        return
      }
      setRawText(payload.text)
      void executeCheck(payload.text, payload.launchedFromExternal)
    },
    [executeCheck],
  )

  useEffect(() => {
    const unsubscribe = subscribeIncomingIntent(handleIncomingIntent)
    void consumeInitialIntent().then((initialPayload) => {
      if (initialPayload) {
        handleIncomingIntent(initialPayload)
      }
    })
    return unsubscribe
  }, [handleIncomingIntent])

  async function handleConnect() {
    setWalletError(null)
    try {
      await connect()
    } catch (error) {
      if (isWalletActionCanceled(error)) return
      setWalletError(formatError(error))
    }
  }

  async function handleDisconnect() {
    setWalletError(null)
    try {
      await disconnect()
    } catch (error) {
      setWalletError(formatError(error))
    }
  }

  function handleDismissSheet() {
    setSheetVisible(false)
    if (launchedFromExternal) {
      setLaunchedFromExternal(false)
      finishOverlayFlow()
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {/* Header & Brand Lockup */}
          <View style={styles.header}>
            <View style={styles.brandWrap}>
              <View style={styles.logoShield}>
                <View style={styles.logoLensOuter}>
                  <View style={styles.logoLensCore} />
                </View>
              </View>
              <View style={styles.brandTextWrap}>
                <Text style={styles.brandTitle} numberOfLines={1}>
                  SecondLook
                </Text>
                <Text style={styles.brandSubtitle} numberOfLines={1}>
                  Solana Pre-Trade Guard
                </Text>
              </View>
            </View>

            {account ? (
              <Pressable
                accessibilityLabel="Disconnect wallet"
                style={styles.connectedPill}
                onPress={() => void handleDisconnect()}
              >
                <View style={styles.liveDot} />
                <Text style={styles.connectedPillText}>{ellipsify(account.address, 4)}</Text>
              </Pressable>
            ) : null}
          </View>

          {!account ? (
            <View style={styles.connectCard}>
              <Text style={styles.connectTitle}>Connect Solana Wallet</Text>
              <Text style={styles.connectHint}>
                Authorize via Mobile Wallet Adapter to track your Solana portfolio and sign on-chain safety memos.
              </Text>
              <SeekerConnectButton
                enabled={!account}
                onPress={handleConnect}
                style={{ height: 56 }}
                testID="connect-with-seeker"
              />
            </View>
          ) : null}

          {walletError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{walletError}</Text>
            </View>
          ) : null}

          {/* Quick Token Check Card */}
          <View style={styles.card}>
            <View style={styles.inputHeader}>
              <Text style={styles.sectionTitle}>Verify Token or Link</Text>
              {rawText.length > 0 ? (
                <Pressable
                  accessibilityLabel="Clear input"
                  hitSlop={8}
                  style={styles.clearBtn}
                  onPress={() => setRawText('')}
                >
                  <Text style={styles.clearText}>Clear ×</Text>
                </Pressable>
              ) : null}
            </View>

            <TextInput
              style={styles.textInput}
              value={rawText}
              onChangeText={(next) => {
                setRawText(next)
                if (checkError) setCheckError(null)
              }}
              placeholder="Paste $TICKER, tweet, DEX link, or Solana mint..."
              placeholderTextColor={THEME.textMuted}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.presetsRow}>
              {DEMO_SCENARIO_PRESETS.map((preset) => (
                <Pressable
                  key={preset.id}
                  style={[
                    styles.presetPill,
                    preset.tone === 'safe' && styles.presetPillSafe,
                    preset.tone === 'risk' && styles.presetPillRisk,
                  ]}
                  onPress={() => {
                    setRawText(preset.text)
                    setCheckError(null)
                    void executeCheck(preset.text, false)
                  }}
                >
                  <Text
                    style={[
                      styles.presetPillText,
                      preset.tone === 'safe' && styles.presetTextSafe,
                      preset.tone === 'risk' && styles.presetTextRisk,
                    ]}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              style={[styles.checkBtn, checking && styles.checkBtnDisabled]}
              disabled={checking}
              onPress={() => void executeCheck(rawText, false)}
            >
              {checking ? (
                <ActivityIndicator size="small" color={THEME.emeraldDark} />
              ) : (
                <Text style={styles.checkBtnText}>Verify Token</Text>
              )}
            </Pressable>

            {checking && wakingServer ? (
              <Text style={styles.wakeupText}>Waking up SecondLook server...</Text>
            ) : null}

            {checkError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{checkError}</Text>
              </View>
            ) : null}

            {result && !sheetVisible ? (
              <Pressable style={styles.reopenBtn} onPress={() => setSheetVisible(true)}>
                <Text style={styles.reopenBtnText}>
                  Reopen Last Check · {result.token?.symbol ?? result.query_extracted} ({result.verdict})
                </Text>
              </Pressable>
            ) : null}
          </View>

          {/* Personal Wallet Memory Card */}
          <WalletMemoryCard
            previewEnabled={previewEnabled}
            onTogglePreview={setPreviewEnabled}
            previewAddress={previewAddress}
            onChangePreviewAddress={setPreviewAddress}
            effectiveWalletAddress={effectiveWalletAddress}
          />

          {/* Compact System-Wide Android Triggers Card */}
          <View style={styles.card}>
            <Text style={styles.triggersTitle}>System-Wide Android Triggers</Text>
            <View style={styles.triggersList}>
              {ANDROID_TRIGGERS.map((item) => (
                <View key={item.id} style={styles.triggerRow}>
                  <View style={styles.triggerBadge}>
                    <Text style={styles.triggerBadgeText}>{item.badge}</Text>
                  </View>
                  <Text style={styles.triggerCopy}>
                    <Text style={styles.triggerBold}>{item.title} </Text>
                    {item.detail}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <SecondLookCard
        visible={sheetVisible}
        result={result}
        isPreviewWallet={previewEnabled}
        launchedFromExternal={launchedFromExternal}
        onClose={handleDismissSheet}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: {
    flex: 1,
    backgroundColor: THEME.bg,
  },
  container: {
    padding: 20,
    gap: 16,
    paddingBottom: 32,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  brandWrap: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingRight: 6,
  },
  logoShield: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: THEME.emeraldSoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  logoLensOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: THEME.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLensCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: THEME.textPrimary,
  },
  brandTextWrap: {
    flex: 1,
    flexShrink: 1,
  },
  brandTitle: {
    color: THEME.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  brandSubtitle: {
    color: THEME.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  connectedPill: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: THEME.emerald,
  },
  connectedPillText: {
    color: THEME.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  connectCard: {
    backgroundColor: THEME.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 18,
    gap: 10,
  },
  connectTitle: {
    color: THEME.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  connectHint: {
    color: THEME.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  card: {
    backgroundColor: THEME.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 18,
    gap: 12,
  },
  inputHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  clearBtn: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  clearText: {
    color: THEME.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  textInput: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    color: THEME.textPrimary,
    padding: 12,
    minHeight: 82,
    textAlignVertical: 'top',
    fontSize: 14,
    lineHeight: 20,
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetPill: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  presetPillSafe: {
    backgroundColor: THEME.emeraldSoft,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  presetPillRisk: {
    backgroundColor: THEME.roseSoft,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  presetPillText: {
    color: THEME.sky,
    fontSize: 12,
    fontWeight: '600',
  },
  presetTextSafe: {
    color: '#6EE7B7',
  },
  presetTextRisk: {
    color: THEME.roseText,
  },
  checkBtn: {
    backgroundColor: THEME.emerald,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  checkBtnDisabled: {
    opacity: 0.65,
  },
  checkBtnText: {
    color: THEME.emeraldDark,
    fontSize: 15,
    fontWeight: '800',
  },
  wakeupText: {
    color: THEME.sky,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  reopenBtn: {
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  reopenBtnText: {
    color: THEME.sky,
    fontSize: 12,
    fontWeight: '600',
  },
  errorBanner: {
    backgroundColor: THEME.roseSoft,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    borderRadius: 10,
    padding: 10,
  },
  errorBannerText: {
    color: THEME.roseText,
    fontSize: 12,
    lineHeight: 17,
  },
  triggersTitle: {
    color: THEME.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  triggersList: {
    gap: 10,
  },
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  triggerBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: THEME.surfaceInset,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  triggerBadgeText: {
    color: THEME.emerald,
    fontSize: 11,
    fontWeight: '700',
  },
  triggerCopy: {
    flex: 1,
    color: THEME.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  triggerBold: {
    color: THEME.textPrimary,
    fontWeight: '700',
  },
})
