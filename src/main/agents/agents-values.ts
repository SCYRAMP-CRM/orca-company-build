import { createHash } from 'node:crypto'
import type { AgentAccessEntry, AgentTemplateContent } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200
export type Row = Record<string, unknown>

export function isAgentRecord(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function templateAccessLevel(value: unknown): AgentAccessEntry['level'] {
  if (value === 'view' || value === 'use' || value === 'edit') {
    return value
  }
  throw new AgentsError('unavailable', 'The stored template access level is invalid.')
}

export function memoryPolicy(value: unknown): AgentTemplateContent['memory'] {
  if (value === 'none' || value === 'own' || value === 'shared-floor') {
    return value
  }
  throw new AgentsError('not_found', 'Template memory policy is unavailable.')
}

export function capabilityIds(raw: unknown): string[] {
  const values: unknown = typeof raw === 'string' ? JSON.parse(raw) : null
  if (!Array.isArray(values) || !values.every((value) => typeof value === 'string')) {
    throw new AgentsError('unavailable', 'The stored template capabilities are invalid.')
  }
  return values
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))
export const num = (v: unknown): number => Number(v ?? 0)
export const nullableStr = (v: unknown): string | null => (v == null ? null : String(v))

export function limitOf(limit: number | undefined): number {
  return Math.min(Math.max(Math.trunc(limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT)
}
export function offsetOf(cursor: string | undefined): number {
  if (!cursor) {
    return 0
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
    if (
      !isAgentRecord(parsed) ||
      typeof parsed.o !== 'number' ||
      !Number.isSafeInteger(parsed.o) ||
      parsed.o < 0
    ) {
      throw new AgentsError('invalid_argument', 'Bad cursor')
    }
    return parsed.o
  } catch {
    throw new AgentsError('invalid_argument', 'Bad cursor')
  }
}
export function cursorOf(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset }), 'utf8').toString('base64url')
}
export const like = (query: string): string => `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

/** The same chat id for the same pair on every retry, in the shape of a session id (a UUID). */
export function floorChatId(instanceId: string, floorId: string): string {
  const h = createHash('sha256')
    .update(`orca-agents-floor-chat\0${instanceId}\0${floorId}`)
    .digest('hex')
  const variant = ((Number.parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(18, 20)}-${h.slice(20, 32)}`
}

export function deterministicId(
  prefix: string,
  actor: AgentActor,
  action: string,
  key: string
): string {
  const h = createHash('sha256')
    .update(`${actor.userId}\0${action}\0${key}`)
    .digest('hex')
    .slice(0, 24)
  return `${prefix}-${h}`
}
