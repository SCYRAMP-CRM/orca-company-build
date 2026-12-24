// Voice choices for a host that has no desktop Voice pane (a headless orcad started by a launcher),
// from that launcher's environment. Unset or invalid values change nothing.
//   ORCA_SPEECH_GPU=off                       run recognizers on the CPU (like Voice > GPU off)
//   ORCA_SPEECH_UNLOAD_AFTER_MINUTES=<0|5|15|60|never>
//                                             "unload the model after"; 0 also means no pre-warm, so a
//                                             recognizer runs only while a dictation needs it
import { UNLOAD_MODEL_AFTER_MINUTES_CHOICES } from '../../shared/speech/models/voice-model-unload'

type Env = Readonly<Record<string, string | undefined>>

export function hostSpeechGpuOff(env: Env = process.env): boolean {
  return env.ORCA_SPEECH_GPU === 'off'
}

/** The operator's idle unload delay in ms (null keeps the model loaded), or undefined if not set. */
export function hostUnloadDelayMs(env: Env = process.env): number | null | undefined {
  const raw = env.ORCA_SPEECH_UNLOAD_AFTER_MINUTES?.trim()
  if (raw === 'never') {
    return null
  }
  if (!raw || !/^\d+$/.test(raw)) {
    return undefined
  }
  const minutes = Number(raw)
  return UNLOAD_MODEL_AFTER_MINUTES_CHOICES.some((choice) => choice === minutes)
    ? minutes * 60_000
    : undefined
}
