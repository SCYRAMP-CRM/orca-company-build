// Shared brief 3.8: no status frame for 45 s while live -> ask `agentSession.currentRequests` with
// a 5 s timeout; a failed probe means the connection is lost until a frame or a probe answers.
import type { VoiceBridgeConnection } from './voice-agent-bridge-types'

const SILENCE_MS = 45_000
const PROBE_TIMEOUT_MS = 5_000

export type VoiceBridgeLiveness = {
  frame(nowMs: number): void
  tick(nowMs: number): void
  connection(): VoiceBridgeConnection
}

export function createVoiceBridgeLiveness(input: {
  startedAtMs: number
  probe(timeoutMs: number): Promise<boolean>
  changed(state: VoiceBridgeConnection): void
  now(): number
}): VoiceBridgeLiveness {
  let lastSignalAt = input.startedAtMs
  let probing = false
  let state: VoiceBridgeConnection = 'ok'

  const set = (next: VoiceBridgeConnection): void => {
    if (next !== state) {
      state = next
      input.changed(next)
    }
  }

  return {
    frame(nowMs) {
      lastSignalAt = nowMs
      set('ok')
    },
    tick(nowMs) {
      if (probing || nowMs - lastSignalAt < SILENCE_MS) {
        return
      }
      probing = true
      void input.probe(PROBE_TIMEOUT_MS).then(
        (answered) => {
          probing = false
          // Either way the next probe waits another silence window.
          lastSignalAt = input.now()
          set(answered ? 'ok' : 'lost')
        },
        () => {
          probing = false
          lastSignalAt = input.now()
          set('lost')
        }
      )
    },
    connection: () => state
  }
}
