// Measurement harness for the Subscription brain on an isolated test instance. Loaded only through
// `window.__orcaVoiceLayerBench` while the voice-mode test flag is set in this tab.
import { toVoiceError } from '../../../voice-failure'
import { createVoiceLayerBrain } from '../voice-layer-brain'
import type { VoiceLayerDiagnostics } from '../voice-layer-brain-state'
import { defaultVoiceLayerPorts } from '../voice-layer-default-ports'
import type { VoiceLayerReader } from '../voice-layer-host'
import { firstSentenceEndIndex } from './voice-layer-bench-fixture'
import {
  benchChatRef,
  benchContext,
  benchState,
  type BenchRun,
  refuseAll,
  settingsStore,
  tracedHost
} from './voice-layer-bench-run'

export * from './voice-layer-bench-probes'

type BenchTurn = {
  question: string
  firstWordMs: number | null
  firstSentenceMs: number | null
  doneMs: number
  text: string
  actions: string[]
  error?: string
  visibility: DocumentVisibilityState
}

export async function benchOpen(args: {
  sessionId: string
  agent: 'claude' | 'codex'
  model?: string | null
  restoreSelection?: boolean
  purpose?: 'session' | 'speed-test'
  createOptions?: Record<string, string>
}): Promise<{ ok: boolean; openMs: number; error?: unknown; diagnostics: VoiceLayerDiagnostics }> {
  const chat = benchChatRef(args.sessionId)
  if (!chat) {
    throw new Error('chat tab not found in this page')
  }
  benchState.agentName = args.agent === 'claude' ? 'Claude' : 'Codex'
  const ports = defaultVoiceLayerPorts()
  let reader: VoiceLayerReader | null = null
  const made = createVoiceLayerBrain({
    agent: args.agent,
    settings: settingsStore(
      args.agent === 'claude'
        ? { subscriptionClaudeModel: args.model ?? null }
        : { subscriptionCodexModel: args.model ?? null }
    ),
    options: { purpose: args.purpose ?? 'speed-test' },
    ports: {
      ...ports,
      host: tracedHost(ports.host),
      restoreSelectionAfterCreate: args.restoreSelection ?? false,
      ...(args.createOptions ? { extraCreateOptions: args.createOptions } : {}),
      startReader: (target, id) => {
        reader = ports.startReader(target, id)
        if (benchState.run) {
          benchState.run.reader = reader
        }
        return reader
      }
    }
  })
  const openStartedAt = performance.now()
  const run: BenchRun = { ...made, reader: null, chat, revision: 1, openStartedAt }
  benchState.run = run
  try {
    await made.brain.open(chat, { context: async () => benchContext(1) })
    run.reader = reader
    return { ok: true, openMs: performance.now() - openStartedAt, diagnostics: made.diagnostics() }
  } catch (error) {
    run.reader = reader
    return {
      ok: false,
      openMs: performance.now() - openStartedAt,
      error: toVoiceError(error),
      diagnostics: made.diagnostics()
    }
  }
}

function watchTimeline(reader: VoiceLayerReader | null, startedAt: number): () => unknown[] {
  const frames: unknown[] = []
  let stopped = false
  void (async () => {
    while (reader && !stopped) {
      const seen = reader.version()
      await reader.changedSince(seen)
      const state = reader.state()
      const last = state.items.at(-1)
      frames.push({
        t: Math.round(performance.now() - startedAt),
        working: Reflect.get(state, 'working'),
        latest: state.latestTurn ? `${state.latestTurn.turn.state}` : undefined,
        items: state.items.length,
        last: last ? `${last.body.kind}@${last.sequence}` : undefined,
        texts: state.items
          .filter((item) => item.body.kind === 'message' && item.body.role !== 'user')
          .slice(-3)
          .map((item) =>
            item.body.kind === 'message'
              ? `${item.body.role[0]}${item.sequence}:${item.body.blocks.map((b) => (b.type === 'text' ? b.text.length : b.type)).join('+')}`
              : ''
          )
          .join(',')
      })
    }
  })()
  return () => {
    stopped = true
    reader?.wake()
    return frames
  }
}

export async function benchTurn(
  question: string,
  options: { abortAfterMs?: number; timeline?: boolean; closeAuxAfterMs?: number } = {}
): Promise<BenchTurn & { sinceOpenMs: number; timeline?: unknown[]; aborted?: boolean }> {
  const current = benchState.run
  if (!current) {
    throw new Error('open first')
  }
  current.revision += 1
  const revision = current.revision
  const startedAt = performance.now()
  let text = ''
  let firstWordMs: number | null = null
  let firstSentenceMs: number | null = null
  const arrivals: { endLength: number; at: number }[] = []
  const arrivalOf = (index: number): number | null =>
    arrivals.find((arrival) => arrival.endLength > index)?.at ?? null
  const actions: string[] = []
  let error: string | undefined
  const abort = new AbortController()
  const abortTimer =
    options.abortAfterMs === undefined
      ? null
      : setTimeout(() => abort.abort(), options.abortAfterMs)
  const stopTimeline = options.timeline ? watchTimeline(current.reader, startedAt) : null
  const auxId = current.diagnostics().auxSessionId
  if (options.closeAuxAfterMs !== undefined && auxId) {
    // What closing the voice layer's tab does: the session's close, from outside the brain.
    setTimeout(() => {
      void defaultVoiceLayerPorts().host.close(current.chat.target, auxId)
    }, options.closeAuxAfterMs)
  }
  try {
    for await (const event of current.brain.turn(
      { kind: 'user', text: question },
      {
        context: async (options) => benchContext(revision, options?.since),
        act: refuseAll,
        signal: abort.signal
      }
    )) {
      if (event.type === 'text') {
        const now = performance.now() - startedAt
        text += event.delta
        arrivals.push({ endLength: text.length, at: now })
        if (firstWordMs === null && text.trim().length > 0) {
          firstWordMs = now
        }
        const end = firstSentenceMs === null ? firstSentenceEndIndex(text, false) : null
        if (end !== null) {
          firstSentenceMs = arrivalOf(end)
        }
      } else if (event.type === 'action') {
        actions.push(event.action.type)
      }
    }
  } catch (thrown) {
    error = JSON.stringify(toVoiceError(thrown))
  }
  if (abortTimer) {
    clearTimeout(abortTimer)
  }
  const timeline = stopTimeline?.()
  const doneMs = performance.now() - startedAt
  const finalEnd = firstSentenceMs === null ? firstSentenceEndIndex(text, true) : null
  if (finalEnd !== null) {
    firstSentenceMs = arrivalOf(finalEnd)
  }
  return {
    question,
    firstWordMs,
    firstSentenceMs,
    doneMs,
    text,
    actions,
    ...(error ? { error } : {}),
    visibility: document.visibilityState,
    sinceOpenMs: startedAt - current.openStartedAt,
    ...(timeline ? { timeline } : {}),
    ...(abort.signal.aborted ? { aborted: true } : {})
  }
}

export async function benchClose(): Promise<VoiceLayerDiagnostics | null> {
  const current = benchState.run
  benchState.run = null
  if (!current) {
    return null
  }
  await current.brain.close()
  return current.diagnostics()
}

export function benchDiagnostics(): VoiceLayerDiagnostics | null {
  return benchState.run?.diagnostics() ?? null
}
