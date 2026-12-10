import { AppProviders } from '@/components/app-providers'
import { THEME } from '@/constants/theme'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'

export default function RootLayout() {
  return (
    <AppProviders>
      <Stack screenOptions={{ contentStyle: { backgroundColor: THEME.bg } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}
