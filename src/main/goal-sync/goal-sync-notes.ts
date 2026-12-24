// One item event as one history line of the goal. Events that only concern Orca (worker links, wait
// bookkeeping) make none.
import { redactForCrm } from './goal-sync-redact'

export type GoalSyncEvent = {
  id: number
  kind: string
  actor: unknown
  data: unknown
  createdAt: number
}

export type GoalSyncNote = { id: number; at: string; text: string }

const NOTE_LIMIT = 16_000

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {}
const words = (value: unknown): string => (typeof value === 'string' ? value : '')
const state = (value: unknown): string => words(value).replace('_', ' ')

function author(actor: unknown, botNames: ReadonlyMap<string, string>): string {
  const who = record(actor)
  if (who.kind === 'bot') {
    return botNames.get(words(who.botId)) ?? 'A bot'
  }
  if (who.kind === 'owner') {
    return words(record(who.person).name) || 'Owner'
  }
  return 'Orca'
}

function attached(data: Record<string, unknown>): string {
  const count =
    (Array.isArray(data.images) ? data.images.length : 0) +
    (Array.isArray(data.files) ? data.files.length : 0)
  return count ? `\n(${count} file${count === 1 ? '' : 's'} kept on the computer)` : ''
}

function questions(data: Record<string, unknown>): string {
  const asked = record(data.ask).questions
  return Array.isArray(asked)
    ? asked.map((question) => `\nAsked: ${words(record(question).prompt)}`).join('')
    : ''
}

function body(event: GoalSyncEvent): string | null {
  const data = record(event.data)
  if (event.kind === 'made') {
    return 'raised this issue.'
  }
  if (event.kind === 'commented') {
    const text = `${words(data.text)}${questions(data)}${attached(data)}`.trim()
    return text ? `\n${text}` : null
  }
  if (event.kind === 'status') {
    const note = words(data.note) || words(data.reason)
    return `changed the state: ${state(data.from)} → ${state(data.to)}.${note ? `\n${note}` : ''}`
  }
  if (event.kind === 'edited') {
    const fields = Object.keys(record(data.fields))
    return fields.length ? `edited the ${fields.join(', ')}.` : null
  }
  return null
}

export function goalSyncNote(
  event: GoalSyncEvent,
  botNames: ReadonlyMap<string, string>
): (GoalSyncNote & { secrets: number; files: number }) | null {
  const said = body(event)
  if (said === null) {
    return null
  }
  const data = record(event.data)
  const { text, secrets } = redactForCrm(`${author(event.actor, botNames)} ${said}`)
  return {
    id: event.id,
    at: new Date(event.createdAt).toISOString(),
    text: text.length > NOTE_LIMIT ? `${text.slice(0, NOTE_LIMIT)}\n(cut)` : text,
    secrets,
    files:
      (Array.isArray(data.images) ? data.images.length : 0) +
      (Array.isArray(data.files) ? data.files.length : 0)
  }
}
