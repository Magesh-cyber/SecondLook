import { NativeEventEmitter, NativeModules, Platform } from 'react-native'

export type IncomingIntentActionType = 'PROCESS_TEXT' | 'SEND_TEXT' | 'SEND_IMAGE'

export interface IncomingIntentPayload {
  actionType: IncomingIntentActionType
  text: string
  error: string | null
  launchedFromExternal: boolean
}

interface SecondLookIntentNativeModule {
  consumeInitialIntent: () => Promise<IncomingIntentPayload | null>
  finishOverlayFlow: () => void
  addListener: (eventType: string) => void
  removeListeners: (count: number) => void
}

const nativeModule = NativeModules.SecondLookIntent as SecondLookIntentNativeModule | undefined

export function consumeInitialIntent(): Promise<IncomingIntentPayload | null> {
  if (Platform.OS !== 'android' || !nativeModule?.consumeInitialIntent) {
    return Promise.resolve(null)
  }
  return nativeModule.consumeInitialIntent()
}

export function subscribeIncomingIntent(
  listener: (payload: IncomingIntentPayload) => void,
): () => void {
  if (Platform.OS !== 'android' || !nativeModule) {
    return () => {}
  }
  const emitter = new NativeEventEmitter(nativeModule)
  const subscription = emitter.addListener('SecondLookIncomingIntent', (payload) => {
    listener(payload as IncomingIntentPayload)
  })
  return () => subscription.remove()
}

export function finishOverlayFlow(): void {
  if (Platform.OS === 'android' && nativeModule?.finishOverlayFlow) {
    nativeModule.finishOverlayFlow()
  }
}
