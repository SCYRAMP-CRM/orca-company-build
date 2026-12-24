// Whether the Subscription layer can run for a chat: the agent is installed and signed in on the host,
// the host has the calls it needs, and the chat has run a turn.
import {
  AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY,
  AGENT_SESSION_CREATE_OPTIONS_MODE_RUNTIME_CAPABILITY
} from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import type { VoiceAvailability, VoiceChatRef } from '../../contracts'
import type { VoiceLayerHost } from './voice-layer-host'

const AGENT_NAMES = { claude: 'Claude', codex: 'Codex' } as const

export async function voiceLayerAvailability(
  host: VoiceLayerHost,
  agent: 'claude' | 'codex',
  chat: VoiceChatRef
): Promise<VoiceAvailability> {
  try {
    const [createMessage, optionsMode, rename] = await Promise.all([
      host.supports(chat.target, AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY),
      host.supports(chat.target, AGENT_SESSION_CREATE_OPTIONS_MODE_RUNTIME_CAPABILITY),
      host.supports(chat.target, STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY)
    ])
    if (!createMessage || !optionsMode || !rename) {
      return {
        ok: false,
        error: {
          code: 'layer-not-configured',
          detail: 'The Orca server is too old to run a voice layer chat. Update it and try again.'
        }
      }
    }
    const support = await host.createSupport(chat.target, chat.worktreeId, agent)
    if (!support.supported) {
      return {
        ok: false,
        error: {
          code: 'layer-not-configured',
          detail: `${AGENT_NAMES[agent]} is not installed or not signed in on the Orca computer${
            support.reason ? `: ${support.reason}` : '.'
          }`
        }
      }
    }
    const summary = host.statusSummary(chat.target, chat.sessionId)
    const neverStarted = summary
      ? summary.status === null
      : (await host.readOptions(chat.target, chat.sessionId)).sessionNeverStarted === true
    if (neverStarted) {
      return {
        ok: false,
        error: {
          code: 'chat-not-started',
          detail: 'Send the chat its first message before starting voice mode with this layer.'
        }
      }
    }
    return { ok: true }
  } catch (error) {
    console.warn('[voice-layer] availability check failed', error)
    return {
      ok: false,
      error: { code: 'chat-unavailable', detail: 'Could not reach the Orca server for this chat.' }
    }
  }
}
