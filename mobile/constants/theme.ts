import { TextStyle } from 'react-native'

export const THEME = {
  bg: '#090D16',
  surface: '#111827',
  surfaceElevated: '#161F33',
  surfaceInset: '#0D1322',
  border: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.14)',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  emerald: '#10B981',
  emeraldDark: '#042F1E',
  emeraldSoft: 'rgba(16, 185, 129, 0.14)',
  sky: '#38BDF8',
  skySoft: 'rgba(56, 189, 248, 0.14)',
  amber: '#F59E0B',
  amberText: '#FCD34D',
  amberSoft: 'rgba(245, 158, 11, 0.14)',
  rose: '#EF4444',
  roseText: '#FCA5A5',
  roseSoft: 'rgba(239, 68, 68, 0.14)',
} as const

export const TABULAR_NUMS: TextStyle = {
  fontVariant: ['tabular-nums'],
}
