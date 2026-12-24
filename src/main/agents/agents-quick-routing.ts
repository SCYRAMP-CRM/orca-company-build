import type { AgentQuickInput } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentFloorLite } from './agents-ports'

type QuickSelection =
  | { status: 'ready'; floor?: AgentFloorLite; message: string }
  | { status: 'clarify'; floors: AgentFloorLite[] }

function normalized(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

function mentions(question: string, name: string): boolean {
  if (!name) {
    return false
  }
  const word = /[\p{L}\p{N}_]/u
  let index = question.indexOf(name)
  while (index !== -1) {
    if (!word.test(question[index - 1] ?? '') && !word.test(question[index + name.length] ?? '')) {
      return true
    }
    index = question.indexOf(name, index + 1)
  }
  return false
}

export function floorTags(text: string): { names: string[]; message: string } {
  const names: string[] = []
  const tag = /@floor\s*\(/giu
  let message = ''
  let start = 0
  let match: RegExpExecArray | null
  while ((match = tag.exec(text)) !== null) {
    let depth = 1
    let end = tag.lastIndex
    while (depth && end < text.length && !/[\r\n]/.test(text[end]!)) {
      if (text[end] === '(') {
        depth++
      } else if (text[end] === ')') {
        depth--
      }
      end++
    }
    if (depth) {
      break
    }
    names.push(normalized(text.slice(tag.lastIndex, end - 1)))
    message += text.slice(start, match.index)
    start = tag.lastIndex = end
  }
  return { names, message: (message + text.slice(start)).trim() }
}

/** Explicit selection resolves a prior clarification. Free text never chooses among two matching Floors. */
export function quickDestination(input: AgentQuickInput, floors: AgentFloorLite[]): QuickSelection {
  if (input.home && input.floorId) {
    throw new AgentsError('invalid_argument', 'Choose either Home or one Floor.')
  }
  const { names, message } = floorTags(input.text)
  const clarify = { status: 'clarify' as const, floors }
  if (!message) {
    throw new AgentsError('invalid_argument', 'Enter a question after the Floor name.')
  }
  if (input.home) {
    return { status: 'ready', message }
  }
  if (input.floorId) {
    const floor = floors.find((entry) => entry.id === input.floorId)
    if (!floor) {
      throw new AgentsError('not_found', 'Floor not found.')
    }
    return { status: 'ready', floor, message }
  }
  if (names.length > 1 || /@(?:floor|project)\b/iu.test(message)) {
    return clarify
  }
  const question = normalized(message)
  const matches = floors.filter(({ name }) =>
    names.length ? normalized(name) === names[0] : mentions(question, normalized(name))
  )
  if (matches.length === 1) {
    return { status: 'ready', floor: matches[0], message }
  }
  if (names.length || matches.length || /\b(?:project|floor)\b/iu.test(question)) {
    return clarify
  }
  return { status: 'ready', message }
}
