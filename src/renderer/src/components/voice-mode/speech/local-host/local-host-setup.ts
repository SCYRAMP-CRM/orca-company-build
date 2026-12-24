// What the user can fix about local transcription from the voice controls, and doing it. Only the
// computer's own switches: turning voice input on, or downloading the model. A missing recogniser
// needs the computer's server set up and cannot be fixed from a browser.
import type { VoiceError } from '../../contracts'

export type LocalHostSetupAction = 'enable-voice' | 'download-model'

export function localHostSetupAction(error: VoiceError): LocalHostSetupAction | null {
  if (error.code === 'local-stt-voice-off') {
    return 'enable-voice'
  }
  if (error.code === 'local-stt-model-missing' && error.detail !== 'downloading') {
    return 'download-model'
  }
  return null
}

/** `modelId`: the chosen model, the only file a download fetches (after the user saw its size). */
export async function runLocalHostSetup(
  action: LocalHostSetupAction,
  modelId: string
): Promise<void> {
  const { createWebHostDictationTransport } = await import('./local-host-transport')
  const transport = createWebHostDictationTransport()
  await (action === 'enable-voice' ? transport.enableVoice() : transport.downloadModel(modelId))
}
