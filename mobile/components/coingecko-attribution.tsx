import { THEME } from '@/constants/theme'
import React from 'react'
import { Linking, Pressable, StyleSheet, Text } from 'react-native'

const COINGECKO_REFERRAL_URL = 'https://www.coingecko.com?utm_source=secondlook&utm_medium=referral'

interface CoinGeckoAttributionProps {
  label?: string
  align?: 'left' | 'center' | 'right'
}

export function CoinGeckoAttribution({
  label = 'Data provided by CoinGecko',
  align = 'right',
}: CoinGeckoAttributionProps) {
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => void Linking.openURL(COINGECKO_REFERRAL_URL)}
      style={[
        styles.wrap,
        align === 'center' && styles.center,
        align === 'left' && styles.left,
      ]}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'flex-end',
    paddingVertical: 2,
  },
  center: {
    alignSelf: 'center',
  },
  left: {
    alignSelf: 'flex-start',
  },
  text: {
    color: THEME.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
})
