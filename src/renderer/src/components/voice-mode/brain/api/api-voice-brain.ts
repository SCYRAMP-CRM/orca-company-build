// The API method of the voice layer: Anthropic Messages API, streamed, called from the browser with
// the user's own key. The transport is injectable for tests and the speed bench.
import type {
  VoiceAction,
  VoiceApiKeyVault,
  VoiceBrain,
  VoiceBrainEvent,
  VoiceBrainInput,
  VoiceBrainOptions,
  VoiceBrainTurnDeps,
  VoiceChatContext,
  VoiceModeSettingsStore
} from '../../contracts'
import { VoiceFailure } from '../../voice-failure'
import { createVoiceDataFraming } from '../voice-data-framing'
import type { ApiContentBlock, ApiToolResultBlock } from './anthropic-request'
import { apiSystemPrompt, buildMessagesBody, DEFAULT_ANTHROPIC_MODEL } from './anthropic-request'
import { runToolCall } from './api-action-runner'
import type { ModelStepOutcome, ModelStepTransport, ModelToolCall } from './api-model-step'
import { runModelStep, sendWarmUp } from './api-model-step'
import { eventText, factsText, pendingBlock, pendingKey } from './api-voice-context'
import { createVoiceHistory } from './api-voice-history'

export type ApiBrainTransport = ModelStepTransport & {
  now: () => number
  /** One cache-writing request inside `open()`. Off unless measured to shorten the first reply. */
  warmUpOnOpen?: boolean
}

/** Model calls per turn at most; a turn that still calls actions after that ends there. */
const MAX_STEPS = 4
/** Re-base on a fresh digest once the tail passes this (about 20K tokens). */
const REBASE_TAIL_CHARS = 80_000
const CHAT_CHANGING = new Set<VoiceAction['type']>([
  'send_to_agent',
  'interrupt_agent',
  'answer_approval',
  'answer_question'
])
const TEXT_ACTION_NOTE =
  '- Your last reply wrote an action out as words instead of calling its tool, so it did not happen. If the user asked for it, call the tool now; otherwise tell the user plainly that it did not happen.'

export function createApiVoiceBrainWith(
  settings: VoiceModeSettingsStore,
  vault: VoiceApiKeyVault,
  _options: VoiceBrainOptions,
  transport: ApiBrainTransport
): VoiceBrain {
  const framing = createVoiceDataFraming()
  const history = createVoiceHistory()
  const closing = new AbortController()
  let opened: Promise<void> | null = null
  let model = DEFAULT_ANTHROPIC_MODEL
  let system = ''
  let lang = ''
  let agentName = ''

  const rebase = (context: VoiceChatContext): void => {
    lang = context.speakLang
    agentName = context.agentName
    system = apiSystemPrompt({ agentName, lang })
    const blocks: ApiContentBlock[] = [
      { type: 'text', text: framing.data('chat summary', context.digest) }
    ]
    if (context.workSummary) {
      blocks.push({
        type: 'text',
        text: framing.data('host-reported current task', context.workSummary)
      })
    }
    if (context.relatedWork) {
      blocks.push({
        type: 'text',
        text: framing.data('delegated work status', context.relatedWork)
      })
    }
    if (context.pending) {
      blocks.push(pendingBlock(framing, context.pending))
    }
    history.rebase(blocks, context.revision, pendingKey(context.pending))
  }

  const readContext = async (
    deps: Pick<VoiceBrainTurnDeps, 'context'>,
    since?: number
  ): Promise<VoiceChatContext> => {
    try {
      return await deps.context(since === undefined ? undefined : { since })
    } catch (thrown) {
      throw thrown instanceof VoiceFailure ? thrown : new VoiceFailure('layer-failed', 'context')
    }
  }

  // Builds this turn's user blocks from what changed since the last turn.
  const beginTurn = (input: VoiceBrainInput, context: VoiceChatContext): void => {
    const stale = context.changes === null && context.revision !== history.knownRevision
    if (
      stale ||
      context.speakLang !== lang ||
      context.agentName !== agentName ||
      history.tailChars() > REBASE_TAIL_CHARS
    ) {
      rebase(context)
    }
    const blocks: ApiContentBlock[] = []
    if (context.changes && context.revision !== history.knownRevision) {
      blocks.push({ type: 'text', text: framing.data('chat changes', context.changes) })
    }
    if (context.workSummary) {
      blocks.push({
        type: 'text',
        text: framing.data('host-reported current task', context.workSummary)
      })
    }
    if (context.relatedWork) {
      blocks.push({
        type: 'text',
        text: framing.data('delegated work status', context.relatedWork)
      })
    }
    const key = pendingKey(context.pending)
    if (context.pending && key !== history.pendingKey) {
      blocks.push(pendingBlock(framing, context.pending))
    }
    if (input.kind === 'user') {
      blocks.push({ type: 'text', text: framing.userSpeech(input.text) })
    } else {
      for (const event of input.events) {
        blocks.push({ type: 'text', text: framing.data('agent event', eventText(event)) })
      }
    }
    const facts = factsText({
      cause: input.kind,
      context,
      cutShort: history.takeCutShort()
    })
    history.begin({ blocks, facts, revision: context.revision, pendingKey: key })
  }

  async function* turn(
    input: VoiceBrainInput,
    deps: VoiceBrainTurnDeps
  ): AsyncGenerator<VoiceBrainEvent> {
    const startedAt = transport.now()
    if (!opened) {
      throw new VoiceFailure('layer-failed', 'not-open')
    }
    await opened
    // Aborted by the core, by close(), or here when the consumer stops early: cancels the stream.
    const turnAbort = linkedAbort(deps.signal, closing.signal)
    const { signal } = turnAbort
    if (signal.aborted) {
      return
    }
    if (input.kind === 'user' && input.replacesAbortedTurn) {
      history.dropAbortedTurn()
    }
    const context = await readContext(deps, history.knownRevision)
    if (signal.aborted) {
      return
    }
    beginTurn(input, context)

    let firstTextMs: number | null = null
    let inflight: string | null = null
    let committed = false
    let textActionNoted = false
    const unconfirmed = new Set<VoiceAction['type']>()
    try {
      for (let step = 0; step < MAX_STEPS; step += 1) {
        const body = buildMessagesBody({ model, system, messages: history.messages() })
        const stream = runModelStep({ vault, transport, body, signal })
        inflight = ''
        let outcome: ModelStepOutcome
        for (;;) {
          const next = await stream.next()
          if (next.done) {
            outcome = next.value
            break
          }
          firstTextMs ??= Math.round(transport.now() - startedAt)
          inflight += next.value
          yield { type: 'text', delta: next.value }
        }
        inflight = null
        if (outcome.aborted) {
          history.addStep(spokenStep(outcome.spoken), false)
          return
        }
        if (outcome.stopReason === 'refusal') {
          throw new VoiceFailure('layer-failed', 'refusal')
        }
        // Words before an action must reach the speaker before it runs, and a next model call must
        // not be glued to them: end the step's text with a line break (review MAJ-2, MAJ-25).
        if (outcome.spoken.trim() && (outcome.toolCalls.length > 0 || outcome.textAction)) {
          yield { type: 'text', delta: '\n' }
        }
        if (outcome.toolCalls.length === 0) {
          if (outcome.textAction && !textActionNoted) {
            textActionNoted = true
            history.amendFacts(TEXT_ACTION_NOTE)
            continue
          }
          history.addStep(spokenStep(outcome.spoken), false)
          break
        }
        const results: ApiToolResultBlock[] = []
        let acted = false
        let again = false
        for (const call of outcome.toolCalls) {
          const ran = await runToolCall({
            call,
            stopReason: outcome.stopReason,
            unconfirmed,
            deps,
            framing,
            pendingRequestId: context.pending?.requestId ?? null
          })
          results.push(ran.result)
          again ||= ran.continueTurn
          if (ran.event) {
            acted ||= ran.event.result.ok && CHAT_CHANGING.has(ran.event.action.type)
            if (!signal.aborted) {
              yield ran.event
            }
          }
        }
        history.addStep({ ...spokenStep(outcome.spoken, outcome.toolCalls), results }, acted)
        if (signal.aborted || !again) {
          break
        }
      }
      history.commit(signal.aborted)
      committed = true
      if (!signal.aborted) {
        yield { type: 'done', firstTextMs }
      }
    } catch (thrown) {
      history.commit(false)
      committed = true
      if (signal.aborted) {
        return
      }
      throw thrown instanceof VoiceFailure ? thrown : new VoiceFailure('layer-failed', 'internal')
    } finally {
      if (!committed) {
        if (inflight !== null) {
          history.addStep(spokenStep(inflight), false)
        }
        history.commit(true)
      }
      turnAbort.abort()
    }
  }

  return {
    id: 'api-anthropic',
    method: 'api',
    availability() {
      return Promise.resolve(
        vault.has() ? { ok: true } : { ok: false, error: { code: 'layer-not-configured' } }
      )
    },
    open(_chat, deps) {
      opened ??= (async () => {
        if (!vault.has()) {
          throw new VoiceFailure('layer-not-configured')
        }
        model = settings.get().anthropicModel.trim() || DEFAULT_ANTHROPIC_MODEL
        rebase(await readContext(deps))
        if (transport.warmUpOnOpen) {
          const body = buildMessagesBody({ model, system, messages: history.messages() })
          await sendWarmUp({ vault, transport, body, signal: closing.signal })
        }
      })()
      return opened
    },
    turn,
    noteSpoken(heardText) {
      history.noteSpoken(heardText)
    },
    close() {
      closing.abort()
      return Promise.resolve()
    }
  }
}

function spokenStep(spoken: string, calls: readonly ModelToolCall[] = []) {
  const text = spoken.trim()
  const content: ApiContentBlock[] = text ? [{ type: 'text', text }] : []
  for (const call of calls) {
    content.push({ type: 'tool_use', id: call.id, name: call.name, input: call.input })
  }
  return { content, spoken: text }
}

function linkedAbort(a: AbortSignal, b: AbortSignal): AbortController {
  const controller = new AbortController()
  const stop = (): void => controller.abort()
  if (a.aborted || b.aborted) {
    stop()
    return controller
  }
  a.addEventListener('abort', stop, { once: true })
  b.addEventListener('abort', stop, { once: true })
  controller.signal.addEventListener(
    'abort',
    () => {
      a.removeEventListener('abort', stop)
      b.removeEventListener('abort', stop)
    },
    { once: true }
  )
  return controller
}
