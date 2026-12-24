// The one request shape this brain sends to the Messages API, built with plain fetch (no SDK:
// the project takes no new dependency). Field order is fixed so the cached prefix is byte-stable.
import { VOICE_ACTION_SPECS } from '../voice-action-catalog'
import { voiceLayerInstructions } from '../voice-layer-instructions'

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
export const ANTHROPIC_VERSION = '2026-10-21'
export const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-5-5'
/** Room for the longest legitimate output: a 2,000-character instruction plus a sentence. */
export const VOICE_MAX_TOKENS = 1024

type CacheControl = { type: 'ephemeral' }

export type ApiTextBlock = { type: 'text'; text: string; cache_control?: CacheControl }
export type ApiToolUseBlock = { type: 'tool_use'; id: string; name: string; input: unknown }
export type ApiToolResultBlock = {
  type: 'tool_result'
  tool_use_id: string
  content: string
  is_error?: boolean
}
export type ApiContentBlock = ApiTextBlock | ApiToolUseBlock | ApiToolResultBlock

export type ApiMessage =
  | { role: 'user'; content: ApiContentBlock[] }
  | { role: 'assistant'; content: ApiContentBlock[] }
  /** A mid-conversation system message: facts code computed, never chat text. */
  | { role: 'system'; content: string }

export type ApiTool = {
  name: string
  description: string
  input_schema: Readonly<Record<string, unknown>>
  eager_input_streaming: true
}

/** How this brain issues actions; appended to the shared instructions. */
const HOW_TO_ACT = [
  'How to act',
  '- Each action named above is one of your tools. Issue an action only by calling its tool.',
  '- When you call a tool, you may say one brief sentence first. If no tool can do what the user asked, say so instead of guessing.',
  '- Never write a tool call, a tool name or its fields in your words. Do not include internal or system XML tags in your response.',
  "- Facts the app computed for a turn, such as the agent's state and a pending request's id, come as system messages. The user's words come in a user-speech block and quoted material in chat-data blocks."
].join('\n')

export function apiSystemPrompt(input: { agentName: string; lang: string }): string {
  return `${voiceLayerInstructions(input)}\n\n${HOW_TO_ACT}`
}

let toolsCache: readonly ApiTool[] | null = null

/** The catalog as client tools, in catalog order; streamed, so input streams eagerly. */
export function voiceApiTools(): readonly ApiTool[] {
  toolsCache ??= VOICE_ACTION_SPECS.map((spec) => ({
    name: spec.name,
    description: spec.description,
    input_schema: spec.inputSchema,
    eager_input_streaming: true as const
  }))
  return toolsCache
}

/**
 * Up-front thinking delays the first spoken word, and Haiku 5.5 thinks unless told not to.
 * Disabled is accepted there at effort high or below; Sonnet 5.5 takes `between_tools` instead,
 * and Opus 5.5 / Fable / Mythos cannot turn it off (the field is then left out).
 */
export function thinkingFor(model: string): { type: 'disabled' | 'between_tools' } | undefined {
  if (model.startsWith('claude-sonnet-5-5')) {
    return { type: 'between_tools' }
  }
  if (/^claude-(opus-5-5|fable|mythos)/.test(model)) {
    return undefined
  }
  return { type: 'disabled' }
}

export function buildMessagesBody(input: {
  model: string
  system: string
  messages: readonly ApiMessage[]
}): Record<string, unknown> {
  return {
    model: input.model,
    max_tokens: VOICE_MAX_TOKENS,
    stream: true,
    thinking: thinkingFor(input.model),
    output_config: { effort: 'low' },
    // Automatic breakpoint for the growing tail; explicit ones sit on the system and the digest.
    cache_control: { type: 'ephemeral' },
    tool_choice: { type: 'auto' },
    tools: voiceApiTools(),
    system: [{ type: 'text', text: input.system, cache_control: { type: 'ephemeral' } }],
    messages: input.messages
  }
}

/** The fetch options. The key goes into a fresh headers object that nothing keeps. */
export function messagesRequestInit(
  key: string,
  body: Record<string, unknown>,
  signal: AbortSignal
): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': ANTHROPIC_VERSION,
      // Why: the API refuses CORS requests without it; this is a bring-your-own-key client.
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify(body),
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store'
  }
}
