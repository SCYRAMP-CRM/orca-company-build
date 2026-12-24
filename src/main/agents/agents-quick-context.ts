import type { AgentQuickEntry, AgentQuickInput } from '../../shared/agents/agents-contract'
import { redactSecretLike } from '../../shared/crash-reporting/crash-report-redaction'
import { untrustedContent } from '../../shared/quoted-text-fence'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import { AgentsError } from './agents-error'
import type { AgentFloorLite } from './agents-ports'
import { floorTags, quickDestination } from './agents-quick-routing'

export function publicText(text: string): string {
  if (
    /<\/?(?:think|thinking|reasoning|tool(?:_call|_result)?|analysis|internal)\b|^\s*(?:tool (?:input|output)|hidden reasoning|chain of thought)\s*:/im.test(
      text
    )
  ) {
    return '[Private content omitted]'
  }
  return redactSecretLike(text).replace(
    /\b(?:Bearer|password is|token is|secret is|api key is)\s+\S+/gi,
    '[redacted]'
  )
}

export function excerpt(text: string, max = 160): string {
  return sliceAtCodeUnitLimit(publicText(text).replace(/\s+/gu, ' ').trim(), max)
}

function words(text: string) {
  return new Set(
    (
      text
        .normalize('NFKC')
        .toLowerCase()
        .match(/[\p{L}\p{N}]{3,}/gu) ?? []
    ).filter(
      (w) =>
        !/^(?:and|are|you|the|for|our|your|that|this|what|when|with|from|about|how|why|back|into|can|was|were|did|does|tell|more|next|please|check|again|update|status|which|there|any|have|show|give|topic|quick|question|answer|previous|last|floor|home|project|would|could|should|will|now|summary|review|plan|help|follow|today)$/.test(
          w
        )
    )
  )
}

function directAnswer(message: string, previous?: AgentQuickEntry): string | undefined {
  const question = message
    .toLowerCase()
    .trim()
    .replace(/[?!.]+$/, '')
    .trim()
  if (
    /^(?:hi|hello|hey|help|what can (?:quick|you) do|how (?:does quick work|do i use quick))$/.test(
      question
    )
  ) {
    return 'I can recall a previous answer or send questions to Home and linked Floors. Choose Follow up to continue a topic.'
  }
  if (/^(?:what (?:did i (?:last )?ask|was my last question)|last question)$/.test(question)) {
    return previous
      ? `You asked “${excerpt(previous.text, 400)}”`
      : 'No earlier question is available here.'
  }
  if (
    /^(?:(?:repeat|show|recap|summarize)(?: (?:my|the|your))? (?:last|previous) (?:answer|reply|topic)|what did (?:they|you) say|last answer)$/.test(
      question
    )
  ) {
    return previous?.answer
      ? excerpt(previous.answer.text, 600)
      : 'There is no saved answer for that question yet.'
  }
  const math = question.match(
    /^(?:what is |what's |calculate )?(-?\d{1,8})\s*([-+*×/])\s*(-?\d{1,8})$/
  )
  if (math) {
    const a = Number(math[1]),
      b = Number(math[3])
    const result =
      math[2] === '+' ? a + b : math[2] === '-' ? a - b : math[2] === '/' ? a / b : a * b
    if (Number.isSafeInteger(result)) {
      return String(result)
    }
  }
  return undefined
}

export type QuickPlan = {
  floor?: AgentFloorLite
  previous?: AgentQuickEntry
  message: string
  local?: string
}

export function planQuick(
  input: AgentQuickInput,
  floors: AgentFloorLite[],
  recent: AgentQuickEntry[],
  selected?: AgentQuickEntry
): QuickPlan | null {
  const route = quickDestination(input, floors)
  if (route.status === 'clarify' && !selected) {
    return null
  }
  const { names, message } = floorTags(input.text)
  if (publicText(input.text) !== input.text) {
    throw new AgentsError('invalid_argument', 'Remove private content before sending.')
  }
  const explicit =
    input.home || input.floorId || names.length || (route.status === 'ready' && route.floor)
  if (selected && (selected.local || input.home || input.floorId || names.length)) {
    throw new AgentsError('invalid_argument', 'Choose a topic or a destination.')
  }
  const floor = route.status === 'ready' ? route.floor : undefined
  if (selected && floor && selected.floorId !== floor.id) {
    return null
  }
  const eligible = recent.filter(
    (r) =>
      !r.local &&
      (r.state === 'complete' || r.state === 'pending') &&
      r.chatId &&
      (!explicit || r.floorId === floor?.id)
  )
  const latest = eligible[0]
  if (!selected && !explicit) {
    const answer = directAnswer(message, latest)
    if (answer) {
      const origin = /\b(?:ask|question|answer|reply|say|topic)\b/i.test(message)
        ? latest
        : undefined
      return {
        message,
        local: answer,
        previous: origin,
        floor: floors.find((f) => f.id === origin?.floorId)
      }
    }
  }
  const follow =
    /^(?:and\b|why\b|then\b|what (?:about|else|next|if|happened|happens next)|how (?:about|so)|tell me more|go on|continue\b|any (?:update|news)|more\b|when\b|who\b|can you (?:expand|clarify)|follow[- ]?up\b)|\b(?:that|those|it|them|this one)\b/i.test(
      message
    )
  const returning = /\b(?:back to|return to|revisit|earlier|previous topic)\b/i.test(message)
  const tokens = words(message)
  const scores = new Map<string, { row: AgentQuickEntry; score: number }>()
  for (const row of eligible) {
    const terms = words(row.summary)
    const score = [...tokens].filter((w) => terms.has(w)).length
    if (
      (score >= 2 || (score > 0 && (returning || follow))) &&
      score > (scores.get(row.topicId)?.score ?? 0)
    ) {
      scores.set(row.topicId, { row, score })
    }
  }
  const ranked = [...scores.values()].sort((a, b) => b.score - a.score)
  if (
    !explicit &&
    !selected &&
    ((ranked[1] && ranked[0]?.score === ranked[1].score) || (returning && !ranked.length))
  ) {
    return null
  }
  const previous = selected ?? ranked[0]?.row ?? (follow && !returning ? latest : undefined)
  if (!explicit && !selected && !previous && follow && recent.length > 0) {
    return null
  }
  return {
    message,
    previous,
    floor: previous ? floors.find((f) => f.id === previous.floorId) : floor
  }
}

export function quickBackground(plan: QuickPlan, history: AgentQuickEntry[]): string | null {
  if (!plan.previous || !history.length) {
    return null
  }
  const lines = history
    .slice(0, 3)
    .toReversed()
    .map((row) =>
      JSON.stringify({
        question: excerpt(floorTags(row.text).message, 200),
        ...(row.answer ? { answer: excerpt(row.answer.text, 300) } : {})
      })
    )
  const note = untrustedContent(
    'Earlier Quick exchanges on this topic. Use only as background',
    lines.join('\n')
  )
  return note.length + 2 + plan.message.length <= 20_000 ? note : null
}
