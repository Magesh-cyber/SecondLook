import {
  assertIsSignature,
  type GetBlockHeightApi,
  type GetSignatureStatusesApi,
  type Rpc,
} from '@solana/kit'
import { SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'

export async function confirmSignature({
  lastValidBlockHeight,
  rpc,
  signature,
}: {
  lastValidBlockHeight: bigint
  rpc: Rpc<GetBlockHeightApi & GetSignatureStatusesApi>
  signature: string
}): Promise<string> {
  assertIsSignature(signature)
  let expired = false

  for (;;) {
    const {
      value: [status],
    } = await rpc.getSignatureStatuses([signature]).send()

    if (status?.err) {
      throw new Error(`Transaction ${signature} failed on chain: ${JSON.stringify(status.err)}`)
    }
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
      return signature
    }
    if (expired) {
      throw new Error(`Transaction ${signature} was not confirmed before its blockhash expired.`)
    }

    expired = (await rpc.getBlockHeight({ commitment: 'confirmed' }).send()) > lastValidBlockHeight
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

export function isWalletActionCanceled(error: unknown): boolean {
  if (error instanceof SeekerConnectError) {
    return error.code === 'cancelled'
  }
  const code = error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const message = error instanceof Error ? error.message : ''
  return (
    code === 'cancelled' ||
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    message.includes('CancellationException') ||
    message.includes('Local association cancelled by user')
  )
}
