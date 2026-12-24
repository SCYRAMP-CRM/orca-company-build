// "Local transcription (this PC)": speech to text on the Orca computer this page is connected
// to, with its own Whisper model; nothing goes to a browser or cloud recogniser. The capture and
// host calls load inside availability() and start().
import type { SttEngine } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { voiceTestHooksEnabled } from '../speech-flags'
import { isNemotronModel, localEngineId, type LocalWhisperModelId } from './local-host-model'
import type { HostDictationTransport } from './local-host-transport'
import type { LocalCaptureOpener } from './local-host-capture'
import type { LocalHostTraceEntry } from './local-host-queue'

export type LocalHostEngineEnv = {
  transport: () => Promise<HostDictationTransport>
  openCapture: () => Promise<LocalCaptureOpener>
}

/** Only with the session test flag: the host steps, for end-to-end checks (they hold heard words). */
export const LOCAL_STT_TRACE_GLOBAL = '__orcaLocalSttTrace'

function traceForTests(entry: LocalHostTraceEntry): void {
  const existing: unknown = Reflect.get(window, LOCAL_STT_TRACE_GLOBAL)
  const list: unknown[] = Array.isArray(existing) ? existing : []
  list.push(entry)
  Reflect.set(window, LOCAL_STT_TRACE_GLOBAL, list)
}

const browserEnv: LocalHostEngineEnv = {
  transport: async () => (await import('./local-host-transport')).createWebHostDictationTransport(),
  openCapture: async () => (await import('./local-host-capture')).openLocalCapture
}

/** One engine per catalog model: it only ever transcribes with that model. */
export function createLocalHostSttEngine(
  modelId: LocalWhisperModelId,
  env: LocalHostEngineEnv = browserEnv
): SttEngine {
  return {
    id: localEngineId(modelId),
    echoSafe: false,
    async availability() {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        return { ok: false, error: { code: 'insecure-context' } }
      }
      if (typeof AudioWorkletNode === 'undefined') {
        return { ok: false, error: { code: 'stt-unavailable', detail: 'no AudioWorklet' } }
      }
      const { readLocalHostAvailability } = await import('./local-host-status')
      return readLocalHostAvailability(await env.transport(), modelId)
    },
    // The Orca computer is the user's own; no audio reaches a cloud service from this option.
    async processing() {
      return 'on-device'
    },
    async start({ events, nemotronAfterSpeech }) {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new VoiceFailure('insecure-context')
      }
      const [{ startLocalHostSession }, transport, openCapture] = await Promise.all([
        import('./local-host-session'),
        env.transport(),
        env.openCapture()
      ])
      return startLocalHostSession({
        transport,
        modelId,
        afterSpeech: nemotronAfterSpeech === true && isNemotronModel(modelId),
        openCapture,
        events,
        now: () => performance.now(),
        newId: () => `voice-${createNonSecureContextUuid()}`,
        ...(voiceTestHooksEnabled() ? { trace: traceForTests } : {})
      })
    }
  }
}
