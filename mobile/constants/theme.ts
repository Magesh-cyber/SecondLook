import { TextStyle, ViewStyle } from 'react-native'

export const THEME = {
  // Pitch-black glossy canvas & obsidian glass surfaces
  bg: '#000000',
  surface: '#0A0A0A',
  surfaceElevated: '#141414',
  surfaceInset: '#050505',
  border: 'rgba(255, 255, 255, 0.09)',
  borderTop: 'rgba(255, 255, 255, 0.22)',
  borderStrong: 'rgba(255, 255, 255, 0.22)',

  // Dark canvas typography & pure white primary controls
  textPrimary: '#FFFFFF',
  textSecondary: '#A1A1AA',
  textMuted: '#71717A',
  buttonBg: '#FFFFFF',
  buttonText: '#000000',

  // Crisp white popup sheet (Apple Pay / Phantom style)
  sheetBg: '#FFFFFF',
  sheetTextPrimary: '#000000',
  sheetTextSecondary: '#3F3F46',
  sheetTextMuted: '#71717A',
  sheetTile: '#F4F4F5',
  sheetBorder: '#E4E4E7',

  // Surgical status & link accents only
  emerald: '#10B981',
  emeraldDark: '#059669',
  emeraldBadgeBg: '#ECFDF5',
  crimson: '#EF4444',
  crimsonDark: '#DC2626',
  crimsonBadgeBg: '#FEF2F2',
  amberDark: '#D97706',
  amberBadgeBg: '#FFFBEB',
  blue: '#3B82F6',
  blueDark: '#2563EB',
  blueBadgeBg: '#EFF6FF',
} as const

export const GLOSSY_CARD_BORDER: ViewStyle = {
  borderWidth: 1,
  borderColor: THEME.border,
  borderTopColor: THEME.borderTop,
}

export const TABULAR_NUMS: TextStyle = {
  fontVariant: ['tabular-nums'],
}
