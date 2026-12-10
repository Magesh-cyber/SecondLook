import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import {
  createSolanaDevnet,
  createSolanaLocalnet,
  createSolanaTestnet,
  SolanaCluster,
} from '@wallet-ui/react-native-kit'

export const DEMO_MAINNET_WALLET_PRESET = {
  label: 'toly.sol',
  address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg',
} as const

export interface DemoScenarioPreset {
  id: string
  label: string
  text: string
  tone: 'safe' | 'info' | 'risk'
}

export const DEMO_SCENARIO_PRESETS: readonly DemoScenarioPreset[] = [
  {
    id: 'bonk',
    label: '$BONK · Safe',
    text: 'Checking $BONK on Solana',
    tone: 'safe',
  },
  {
    id: 'tslax',
    label: '$TSLAx · RWA',
    text: '$TSLAx',
    tone: 'info',
  },
  {
    id: 'dex-url',
    label: 'DEX URL',
    text: 'https://dexscreener.com/solana/8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF',
    tone: 'info',
  },
  {
    id: 'copycat-avoid',
    label: 'Copycat · Avoid',
    text: 'PEPEqnuuCDbBC89p1u9vpnP1KQ2oj1xTcQBsjt9X55m',
    tone: 'risk',
  },
] as const

export class AppConfig {
  static identity: DappIdentity = {
    name: 'SecondLook',
    uri: 'https://secondlook.app',
  }
  static backendUrl: string = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8000'
  static networks: SolanaCluster[] = [
    createSolanaDevnet({ url: 'https://api.devnet.solana.com' }),
    createSolanaLocalnet({ url: 'http://localhost:8899' }),
    createSolanaTestnet({ url: 'https://api.testnet.solana.com' }),
  ]
}
