// One streamed model call: sends the request inside the vault, yields the guarded spoken text as it
// arrives and returns what the call produced. Throws only `VoiceFailure`; on abort it just ends.
import type { VoiceApiKeyVault } from '../../contracts'
import { VoiceFailure } from '../../voice-failure'
import { ANTHROPIC_MESSAGES_URL, messagesRequestInit } from './anthropic-request'
import { readSseEvents } from './anthropic-sse'
import { failureForStatus, failureForStreamError } from './api-failures'
import { createTextGuard } from './api-text-guard'

export type ModelToolCall = { id: string; name: string; input: unknown; inputOk: boolean }

export type ModelStepUsage = {
  inputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  outputTokens: number
}

export type ModelStepOutcome = {
  /** Spoken text, after the text guard. */
  spoken: string
  toolCalls: ModelToolCall[]
  stopReason: string | null
  usage: ModelStepUsage
  aborted: boolean
  thinkingSeen: boolean
  leakedTag: boolean
  textAction: boolean
}

export type ModelStepTransport = {
  fetch: typeof fetch
  /** Observer for measurements; receives no request or key material. */
  onStep?: (outcome: ModelStepOutcome) => void
}

type OpenBlock =
  | { kind: 'text' }
  | { kind: 'tool'; id: string; name: string; json: string }
  | { kind: 'other' }

type StreamEvent = { type?: unknown; [key: string]: unknown }

export async function* runModelStep(input: {
  vault: VoiceApiKeyVault
  transport: ModelStepTransport
  body: Record<string, unknown>
  signal: AbortSignal
}): AsyncGenerator<string, ModelStepOutcome> {
  const { signal } = input
  const guard = createTextGuard()
  const blocks = new Map<number, OpenBlock>()
  const outcome: ModelStepOutcome = {
    spoken: '',
    toolCalls: [],
    stopReason: null,
    usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
    aborted: false,
    thinkingSeen: false,
    leakedTag: false,
    textAction: false
  }
  const finish = (aborted: boolean): ModelStepOutcome => {
    outcome.aborted = aborted
    outcome.leakedTag = guard.leakedTag
    outcome.textAction = guard.textAction
    input.transport.onStep?.(outcome)
    return outcome
  }

  const response = await send(input)
  if (!response) {
    return finish(true)
  }
  let complete = false
  for await (const sse of readSseEvents(response, signal)) {
    const event = parseEvent(sse.data)
    switch (event.type) {
      case 'message_start':
        readUsage(outcome.usage, record(record(event.message).usage))
        break
      case 'content_block_start':
        blocks.set(Number(event.index), openBlock(record(event.content_block), outcome))
        break
      case 'content_block_delta': {
        const block = blocks.get(Number(event.index))
        const delta = record(event.delta)
        if (block?.kind === 'text' && delta.type === 'text_delta') {
          const text = guard.push(String(delta.text ?? ''))
          if (text) {
            outcome.spoken += text
            yield text
          }
        } else if (block?.kind === 'tool' && delta.type === 'input_json_delta') {
          block.json += String(delta.partial_json ?? '')
        }
        break
      }
      case 'content_block_stop': {
        const block = blocks.get(Number(event.index))
        if (block?.kind === 'text') {
          const text = guard.flush()
          if (text) {
            outcome.spoken += text
            yield text
          }
        } else if (block?.kind === 'tool') {
          outcome.toolCalls.push(closeTool(block))
        }
        blocks.delete(Number(event.index))
        break
      }
      case 'message_delta':
        outcome.stopReason = stringOrNull(record(event.delta).stop_reason) ?? outcome.stopReason
        readUsage(outcome.usage, record(event.usage))
        break
      case 'message_stop':
        complete = true
        break
      case 'error':
        throw failureForStreamError(record(event.error).type)
      default:
        break
    }
  }
  if (signal.aborted) {
    return finish(true)
  }
  if (!complete) {
    throw new VoiceFailure('layer-failed', 'stream-ended')
  }
  return finish(false)
}

/**
 * Writes the prompt cache for the request about to come and opens the connection: the same body
 * with `max_tokens: 0`, unstreamed (the API rejects that pair with `stream: true`). Only a bad key
 * is reported; anything else is left for the first real turn to find.
 */
export async function sendWarmUp(input: {
  vault: VoiceApiKeyVault
  transport: ModelStepTransport
  body: Record<string, unknown>
  signal: AbortSignal
}): Promise<void> {
  const body = { ...input.body, max_tokens: 0, stream: false }
  try {
    const response = await input.vault.withKey((key) =>
      input.transport.fetch(ANTHROPIC_MESSAGES_URL, messagesRequestInit(key, body, input.signal))
    )
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) {
      throw failureForStatus(response.status)
    }
  } catch (thrown) {
    if (thrown instanceof VoiceFailure && thrown.voiceError.code === 'layer-auth') {
      throw thrown
    }
  }
}

async function send(input: {
  vault: VoiceApiKeyVault
  transport: ModelStepTransport
  body: Record<string, unknown>
  signal: AbortSignal
}): Promise<ReadableStream<Uint8Array> | null> {
  let response: Response
  try {
    // Caught inside the callback: the vault turns a foreign error into 'unknown' (review MIN-33).
    response = await input.vault.withKey((key) =>
      input.transport
        .fetch(ANTHROPIC_MESSAGES_URL, messagesRequestInit(key, input.body, input.signal))
        .catch(() => {
          throw new VoiceFailure('layer-failed', 'network')
        })
    )
  } catch (thrown) {
    if (input.signal.aborted) {
      return null
    }
    // Only our own failure passes through; any other error text may hold request details.
    throw thrown instanceof VoiceFailure ? thrown : new VoiceFailure('layer-failed', 'network')
  }
  if (!response.ok) {
    response.body?.cancel().catch(() => {})
    throw failureForStatus(response.status)
  }
  if (!response.body) {
    throw new VoiceFailure('layer-failed', 'no-body')
  }
  return response.body
}

function parseEvent(data: string): StreamEvent {
  try {
    return record(JSON.parse(data))
  } catch {
    throw new VoiceFailure('layer-failed', 'stream-json')
  }
}

function openBlock(block: Record<string, unknown>, outcome: ModelStepOutcome): OpenBlock {
  switch (block.type) {
    case 'text':
      return { kind: 'text' }
    case 'tool_use':
      return { kind: 'tool', id: String(block.id ?? ''), name: String(block.name ?? ''), json: '' }
    case 'thinking':
    case 'redacted_thinking':
      outcome.thinkingSeen = true
      return { kind: 'other' }
    default:
      return { kind: 'other' }
  }
}

// Eager input streaming means the API did not validate the fragments: parse strictly.
function closeTool(block: { id: string; name: string; json: string }): ModelToolCall {
  const json = block.json.trim()
  if (json === '') {
    return { id: block.id, name: block.name, input: {}, inputOk: true }
  }
  try {
    return { id: block.id, name: block.name, input: JSON.parse(json), inputOk: true }
  } catch {
    return { id: block.id, name: block.name, input: {}, inputOk: false }
  }
}

function readUsage(usage: ModelStepUsage, raw: Record<string, unknown>): void {
  usage.inputTokens = numberOr(raw.input_tokens, usage.inputTokens)
  usage.cacheReadTokens = numberOr(raw.cache_read_input_tokens, usage.cacheReadTokens)
  usage.cacheWriteTokens = numberOr(raw.cache_creation_input_tokens, usage.cacheWriteTokens)
  usage.outputTokens = numberOr(raw.output_tokens, usage.outputTokens)
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {}
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}
