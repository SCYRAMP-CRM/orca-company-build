import type { VoiceChatRef } from '../contracts'

export function sameVoiceChat(a: VoiceChatRef | null, b: VoiceChatRef | null): boolean {
  if (a === null || b === null) {
    return a === b
  }
  if (a.sessionId !== b.sessionId || a.target.kind !== b.target.kind) {
    return false
  }
  if (a.target.kind === 'environment' && b.target.kind === 'environment') {
    return a.target.environmentId === b.target.environmentId
  }
  return true
}
