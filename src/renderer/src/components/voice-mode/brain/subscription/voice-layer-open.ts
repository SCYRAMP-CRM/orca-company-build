// Creating and priming the one throwaway auxiliary session of a voice session, in a fixed order:
// registry, create, rename, then the primer whose settled reply is the warm-up.
import { AGENT_SESSION_CREATE_TAB_PLACEMENT_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import { structuredAgentSessionCreateParams } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { createOrcaSessionId } from '../../../../../../shared/agent-session/identity/orca-session-address'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import type { VoiceBrainOptions, VoiceBrainTurnDeps, VoiceChatRef } from '../../contracts'
import { VoiceFailure } from '../../voice-failure'
import { currentMarker, type VoiceLayerBrainState } from './voice-layer-brain-state'
import { runVoiceLayerExchange, type VoiceLayerSession } from './voice-layer-exchange'
import type { VoiceLayerHost, VoiceLayerPresence, VoiceLayerReader } from './voice-layer-host'
import { voiceLayerPrimer, type VoiceLayerWording } from './voice-layer-messages'
import { pickVoiceLayerModel } from './voice-layer-session-policy'
import { VOICE_LAYER_CHAT_NAME } from './voice-layer-name'
import type { VoiceLayerRegistryEntry } from './voice-layer-registry'

export type VoiceLayerOpenPorts = {
  host: VoiceLayerHost
  startReader(target: RuntimeClientTarget, sessionId: string): VoiceLayerReader
  watchPresence(args: {
    target: RuntimeClientTarget
    worktreeId: string
    sessionId: string
    onGone: () => void
  }): VoiceLayerPresence
  /** The last tab of the chat's tab group, to place the new tab beside it. */
  lastTabOfChatGroup(chat: VoiceChatRef): string | null
  /** Writes the registry entry and marks the session live in this page, before the create. */
  register(entry: VoiceLayerRegistryEntry): void
  restoreSelectionAfterCreate: boolean
  /** Extra create options, for experiments (for example `interactionMode`). */
  extraCreateOptions?: Readonly<Record<string, string>>
}

export type VoiceLayerOpenArgs = {
  agent: 'claude' | 'codex'
  configuredModel: string | null
  purpose: VoiceBrainOptions['purpose']
  chat: VoiceChatRef
  deps: Pick<VoiceBrainTurnDeps, 'context'>
  state: VoiceLayerBrainState
  wording: VoiceLayerWording
  signal: AbortSignal
  ports: VoiceLayerOpenPorts
  /** Called once the create call settled (either way), so close() knows when to delete. */
  onCreateSettled: () => void
  ensureAskMode(session: VoiceLayerSession): Promise<void>
  /** The presence watch's `onGone`. */
  onGone: () => void
  /** The session's read and watch exist: close() stops them, also after a failed open. */
  onSessionStarted: (session: VoiceLayerSession) => void
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new VoiceFailure('layer-failed', 'voice layer closed while opening')
  }
}

async function createSession(args: VoiceLayerOpenArgs, sessionId: string): Promise<void> {
  const { chat, ports, state } = args
  const catalog = await ports.host
    .modelCatalog(chat.target, args.agent, chat.worktreeId)
    .catch(() => [])
  const choice = pickVoiceLayerModel(args.agent, args.configuredModel, catalog)
  if (!choice) {
    throw new VoiceFailure('layer-not-configured', `no ${args.agent} model is listed on the host`)
  }
  state.diagnostics.modelRequested = choice.model
  state.diagnostics.effortRequested = choice.effort ?? null
  const placeBeside = (await ports.host
    .supports(chat.target, AGENT_SESSION_CREATE_TAB_PLACEMENT_RUNTIME_CAPABILITY)
    .catch(() => false))
    ? ports.lastTabOfChatGroup(chat)
    : null
  throwIfAborted(args.signal)
  ports.register({
    sessionId,
    target: chat.target,
    worktreeId: chat.worktreeId,
    attachedChatId: chat.sessionId,
    purpose: args.purpose,
    createdAtMs: Date.now()
  })
  const params = structuredAgentSessionCreateParams({
    sessionId,
    worktree: toRuntimeWorktreeSelector(chat.worktreeId),
    agent: args.agent,
    options: {
      model: choice.model,
      permissionMode: 'ask',
      ...(choice.effort ? { effort: choice.effort } : {}),
      ...ports.extraCreateOptions
    },
    optionsMode: 'replace-model-selection',
    ...(placeBeside ? { tabPlacement: { afterTabId: placeBeside } } : {}),
    randomUuid: createNonSecureContextUuid
  })
  try {
    const created = await ports.host.create(chat.target, params)
    if (!created.ok) {
      throw new VoiceFailure('layer-failed', `voice layer create refused: ${created.refusal.code}`)
    }
  } finally {
    args.onCreateSettled()
  }
}

/** Opens the session and waits for the primer's reply. Returns the session the turns use. */
export async function openVoiceLayerSession(args: VoiceLayerOpenArgs): Promise<VoiceLayerSession> {
  const { chat, ports, state, signal } = args
  const openedAt = performance.now()
  const sessionId = createOrcaSessionId(createNonSecureContextUuid)
  if (sessionId === chat.sessionId) {
    throw new VoiceFailure('layer-failed', 'voice layer session id collided with the chat')
  }
  state.diagnostics.auxSessionId = sessionId
  await createSession(args, sessionId)
  state.diagnostics.createdMs = performance.now() - openedAt
  throwIfAborted(signal)
  await ports.host.rename(chat.target, sessionId, VOICE_LAYER_CHAT_NAME)
  if (ports.restoreSelectionAfterCreate) {
    await ports.host
      .restoreSelection(chat.target, chat.worktreeId, chat.sessionId)
      .catch((error: unknown) => console.warn('[voice-layer] could not restore the tab', error))
  }
  throwIfAborted(signal)
  const reader = ports.startReader(chat.target, sessionId)
  const presence = ports.watchPresence({
    target: chat.target,
    worktreeId: chat.worktreeId,
    sessionId,
    onGone: () => {
      args.onGone()
      reader.wake()
    }
  })
  const session: VoiceLayerSession = {
    target: chat.target,
    sessionId,
    attachedChatId: chat.sessionId,
    host: ports.host,
    reader,
    presence
  }
  args.onSessionStarted(session)
  void reader.liveText().then((live) => (state.diagnostics.liveText = live))
  await args.ensureAskMode(session)
  const context = await args.deps.context()
  throwIfAborted(signal)
  const primer = voiceLayerPrimer(args.wording, { marker: currentMarker(state), context })
  const exchange = runVoiceLayerExchange({
    session,
    text: primer,
    marker: currentMarker(state),
    signal,
    onSent: () => {
      state.lastRevision = context.revision
      state.lastLang = context.speakLang
    },
    onPoison: (reason) => {
      state.diagnostics.poisonedTurns += 1
      state.diagnostics.poisonReasons.push(`primer:${reason}`)
    }
  })
  let step = await exchange.next()
  while (!step.done) {
    step = await exchange.next()
  }
  if (step.value.kind === 'aborted') {
    throw new VoiceFailure('layer-failed', 'voice layer closed while opening')
  }
  if (step.value.failed && !step.value.spoke) {
    throw new VoiceFailure('layer-failed', 'voice layer did not answer its primer')
  }
  state.diagnostics.primedMs = performance.now() - openedAt
  state.diagnostics.modelRan = ports.host.statusSummary(chat.target, sessionId)?.model ?? null
  return session
}
