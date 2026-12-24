import { pairedRuntimeConnectionFromOffer } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import type { WebPairingOffer } from '../pairing/web-pairing'
import {
  createStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import { WebRuntimeClient } from '../runtime/client/web-runtime-client'
import { isWebRuntimeUnauthorizedError } from '../runtime/client/web-runtime-client-error'
import {
  requestDirectEntryOffer,
  type DirectEntryOutcome,
  type DirectEntryPage
} from './direct-entry'

export type DirectEntryAttempt =
  | { kind: 'connected' }
  | Exclude<DirectEntryOutcome, { kind: 'offer' }>

type ProbeResult = 'ok' | 'unauthorized' | 'error'

// Why probe first: a dead or refused offer must leave nothing stored, so the normal card or a retry starts clean.
async function probeAndSave(offer: WebPairingOffer): Promise<ProbeResult> {
  const environment = createStoredWebRuntimeEnvironment({
    name: 'Orca Server',
    offer,
    previousEnvironment: null
  })
  const client = new WebRuntimeClient(pairedRuntimeConnectionFromOffer(offer))
  try {
    const response = await client.call('status.get', undefined, { timeoutMs: 15_000 })
    if (
      !response.ok ||
      !response.result ||
      typeof response.result !== 'object' ||
      ('deviceScope' in response.result && response.result.deviceScope === 'mobile')
    ) {
      return 'error'
    }
    saveStoredWebRuntimeEnvironment({
      ...environment,
      runtimeId: response._meta.runtimeId,
      lastUsedAt: Date.now()
    })
    return 'ok'
  } catch (error) {
    return isWebRuntimeUnauthorizedError(error) ? 'unauthorized' : 'error'
  } finally {
    client.close()
  }
}

async function connect(page: DirectEntryPage): Promise<DirectEntryAttempt> {
  // Why twice: another visitor's offer can replace this one before it is used; one fresh offer settles it.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const outcome = await requestDirectEntryOffer(page)
    if (outcome.kind !== 'offer') {
      return outcome
    }
    const probe = await probeAndSave(outcome.offer)
    if (probe === 'ok') {
      return { kind: 'connected' }
    }
    if (probe === 'error' || attempt === 1) {
      return { kind: 'unavailable' }
    }
    await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 400))
  }
  return { kind: 'unavailable' }
}

let inFlight: Promise<DirectEntryAttempt> | null = null

// Why one flight: a remounted root must join the running request, not mint a second device.
export function connectDirectEntry(page: DirectEntryPage): Promise<DirectEntryAttempt> {
  inFlight ??= connect(page).finally(() => {
    inFlight = null
  })
  return inFlight
}
