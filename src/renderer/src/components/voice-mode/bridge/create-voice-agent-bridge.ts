import type { VoiceChatRef } from '../contracts'
import type { VoiceAgentBridge } from './voice-agent-bridge-types'
import type { VoiceClock } from './voice-bridge-ports'
import { createVoiceAgentBridge } from './voice-agent-bridge'
import {
  createRealVoiceBridgeSources,
  createRealVoiceBridgeWrites
} from './voice-bridge-real-ports'

/** The bridge on the running app's read owner, host feeds and chat RPC. */
export function createRealVoiceAgentBridge(
  chat: VoiceChatRef,
  clock: VoiceClock
): VoiceAgentBridge {
  return createVoiceAgentBridge(chat, {
    sources: createRealVoiceBridgeSources(chat),
    writes: createRealVoiceBridgeWrites(chat),
    clock
  })
}
