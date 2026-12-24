import type { VoiceModeController } from '../contracts'
import { createVoiceModeController } from './voice-controller-core'
import { createRealVoiceCoreDeps } from './voice-core-real-deps'

let controller: VoiceModeController | null = null

/** One controller per page: the session belongs to it, not to a React component. */
export function getVoiceModeController(): VoiceModeController {
  controller ??= createVoiceModeController(createRealVoiceCoreDeps())
  return controller
}
