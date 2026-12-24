// The controller's snapshot: a new object only when something changed (safe for
// useSyncExternalStore), and the microphone level on its own channel.
import type { VoiceSessionSnapshot } from '../contracts'

export const OFF_SNAPSHOT: VoiceSessionSnapshot = {
  phase: 'off',
  chat: null,
  callId: null,
  chatTitle: null,
  layer: null,
  muted: false,
  userCaption: '',
  userCaptionFinal: false,
  assistantCaption: '',
  agentWork: 'idle',
  error: null,
  notice: null,
  hint: null,
  interruptBy: 'button',
  testInput: false,
  lastEndReason: null,
  lastFirstWordMs: null,
  lastFirstAudioMs: null
}

export type VoiceSnapshotStore = {
  get(): VoiceSessionSnapshot
  patch(change: Partial<VoiceSessionSnapshot>): void
  /** A new snapshot object with the same content, so readers of derived state re-render. */
  touch(): void
  subscribe(listener: () => void): () => void
  emitLevel(level: number): void
  subscribeLevel(listener: (level: number) => void): () => void
}

export function createVoiceSnapshotStore(): VoiceSnapshotStore {
  let snapshot = OFF_SNAPSHOT
  const listeners = new Set<() => void>()
  const levelListeners = new Set<(level: number) => void>()
  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }
  return {
    get: () => snapshot,
    touch() {
      snapshot = { ...snapshot }
      notify()
    },
    patch(change) {
      let changed = false
      for (const key of Object.keys(change)) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: keys come from the patch, which is a Partial of the snapshot type.
        const field = key as keyof VoiceSessionSnapshot
        if (!Object.is(snapshot[field], change[field])) {
          changed = true
          break
        }
      }
      if (!changed) {
        return
      }
      snapshot = { ...snapshot, ...change }
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emitLevel(level) {
      for (const listener of levelListeners) {
        listener(level)
      }
    },
    subscribeLevel(listener) {
      levelListeners.add(listener)
      return () => levelListeners.delete(listener)
    }
  }
}
