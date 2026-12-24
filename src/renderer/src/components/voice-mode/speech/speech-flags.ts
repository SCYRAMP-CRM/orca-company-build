import { VOICE_MODE_STORAGE_KEYS } from '../contracts'

function readStorage(storage: () => Storage | undefined, key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null
  } catch {
    // Storage access throws in some sandboxed and privacy modes: the flag is then off.
    return null
  }
}

/** Session storage on purpose: a test flag never outlives its tab. */
export function voiceTestHooksEnabled(): boolean {
  return (
    readStorage(
      () => (typeof sessionStorage === 'undefined' ? undefined : sessionStorage),
      VOICE_MODE_STORAGE_KEYS.testHooks
    ) === '1'
  )
}

export function neuralTtsEnabled(): boolean {
  return (
    readStorage(
      () => (typeof localStorage === 'undefined' ? undefined : localStorage),
      VOICE_MODE_STORAGE_KEYS.neuralTts
    ) === '1'
  )
}
