import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type {
  AgentIssue,
  AgentIssueFilter,
  AgentIssueStatus,
  AgentTemplateContent
} from '../../../../shared/agents/agents-contract'

/** One id per click; reused on a retry so the server returns the first result instead of acting twice. */
export function newRequestKey(): string {
  return createNonSecureContextUuid()
}

export const EMPTY_TEMPLATE_CONTENT: AgentTemplateContent = {
  instructions: '',
  context: '',
  skills: [],
  memory: 'none',
  tools: []
}

export const STATUS_DEFAULTS: Record<AgentIssueStatus, string> = {
  planned: 'Planned',
  working: 'Working',
  waiting: 'Waiting',
  needs_you: 'Needs you',
  done: 'Done',
  canceled: 'Canceled'
}

export const OPEN_STATUSES: AgentIssueStatus[] = ['planned', 'working', 'waiting', 'needs_you']

/** "a, b ,,c" -> ["a","b","c"]; ids in a list keep their order and appear once. */
export function parseIdList(text: string): string[] {
  const seen = new Set<string>()
  for (const part of text.split(/[\n,]/)) {
    const id = part.trim()
    if (id) {
      seen.add(id)
    }
  }
  return [...seen]
}

export function contentEquals(a: AgentTemplateContent, b: AgentTemplateContent): boolean {
  return (
    a.instructions === b.instructions &&
    a.context === b.context &&
    a.memory === b.memory &&
    a.skills.join('\n') === b.skills.join('\n') &&
    a.tools.join('\n') === b.tools.join('\n')
  )
}

export type IssueFilterFields = {
  query: string
  status: AgentIssueStatus[]
  templateId: string
  instanceId: string
  assigneeInstanceId: string
  floorId: string
  crmProjectId: string
  /** `any`: all issues; `standalone`: only issues with no Floor. */
  scope: 'any' | 'standalone'
  /** '' anyone, 'me' the caller, otherwise a user id. */
  creator: string
}

export const EMPTY_ISSUE_FILTERS: IssueFilterFields = {
  query: '',
  status: [],
  templateId: '',
  instanceId: '',
  assigneeInstanceId: '',
  floorId: '',
  crmProjectId: '',
  scope: 'any',
  creator: ''
}

export function buildIssueFilter(fields: IssueFilterFields): AgentIssueFilter {
  const filter: AgentIssueFilter = {}
  if (fields.query.trim()) {
    filter.query = fields.query.trim()
  }
  if (fields.status.length > 0) {
    filter.status = fields.status
  }
  if (fields.templateId) {
    filter.templateId = fields.templateId
  }
  if (fields.instanceId) {
    filter.instanceId = fields.instanceId
  }
  if (fields.assigneeInstanceId) {
    filter.assigneeInstanceId = fields.assigneeInstanceId
  }
  if (fields.scope === 'standalone') {
    filter.standalone = true
  } else if (fields.floorId) {
    filter.floorId = fields.floorId
  }
  if (fields.crmProjectId.trim()) {
    filter.crmProjectId = fields.crmProjectId.trim()
  }
  if (fields.creator === 'me') {
    filter.creator = 'me'
  } else if (fields.creator) {
    filter.creatorUserId = fields.creator
  }
  return filter
}

export function activeFilterCount(fields: IssueFilterFields): number {
  const { query: _query, ...rest } = fields
  return Object.entries(rest).filter(([key, value]) => {
    if (key === 'scope') {
      return value !== 'any'
    }
    return Array.isArray(value) ? value.length > 0 : Boolean(value)
  }).length
}

/** The visible name of an issue's place: the Floor, or "Standalone" when it has none. */
export function issuePlace(issue: AgentIssue): { kind: 'floor' | 'standalone'; label: string } {
  return issue.floor
    ? { kind: 'floor', label: issue.floor.name ?? issue.floor.id }
    : { kind: 'standalone', label: '' }
}

/** True when someone other than the original creator holds it now: shown as the shared marker. */
export function isSharedIssue(issue: AgentIssue): boolean {
  return issue.participants.length > 0
}

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric'
}

export function formatWhen(ms: number, now = Date.now()): string {
  const diff = Math.max(0, now - ms)
  const minute = 60_000
  if (diff < minute) {
    return 'just now'
  }
  if (diff < 60 * minute) {
    return `${Math.floor(diff / minute)} min ago`
  }
  if (diff < 24 * 60 * minute) {
    return `${Math.floor(diff / (60 * minute))} h ago`
  }
  return uiDateTimeFormat(DATE_OPTIONS).format(ms)
}

/** The route state kept in the address so reload and Back return to the same place. */
export type AgentsSelection =
  | { kind: 'templates' | 'instances' }
  | { kind: 'home' }
  | { kind: 'new-template' }
  | { kind: 'pending'; id: string }
  | { kind: 'template'; id: string }
  | { kind: 'instance'; id: string }
  | { kind: 'chat'; id: string }
  | { kind: 'quick'; id: string }

export function selectionToParam(selection: AgentsSelection): string {
  return selection.kind === 'pending' ||
    selection.kind === 'template' ||
    selection.kind === 'instance' ||
    selection.kind === 'chat' ||
    selection.kind === 'quick'
    ? `${selection.kind}:${selection.id}`
    : selection.kind
}

export function selectionFromParam(value: string | null): AgentsSelection {
  if (!value || value === 'templates' || value === 'instances') {
    return { kind: value === 'instances' ? 'instances' : 'templates' }
  }
  if (value === 'home') {
    return { kind: 'home' }
  }
  if (value === 'new-template') {
    return { kind: 'new-template' }
  }
  const colon = value.indexOf(':')
  const kind = value.slice(0, colon)
  const id = value.slice(colon + 1)
  if (
    (kind === 'pending' ||
      kind === 'template' ||
      kind === 'instance' ||
      kind === 'chat' ||
      kind === 'quick') &&
    id
  ) {
    return { kind, id }
  }
  return { kind: 'home' }
}
