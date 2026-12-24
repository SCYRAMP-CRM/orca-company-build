import type {
  AgentIssue,
  AgentTemplateContent,
  AgentsMethod,
  AgentsRpc
} from '../../../../shared/agents/agents-contract'
import type { FloorOption } from './agents-api'

export const SIM_USERS = [
  { userId: 'u-asha', displayName: 'Asha', role: 'owner' as const },
  { userId: 'u-ravi', displayName: 'Ravi', role: 'member' as const },
  { userId: 'u-meera', displayName: 'Meera', role: 'member' as const }
]

export type SimTemplate = {
  id: string
  name: string
  creator: string
  owner: string
  origin: 'builtin' | 'custom'
  versions: {
    version: number
    by: string
    at: number
    note?: string
    content: AgentTemplateContent
  }[]
  access: { subject: string; level: 'view' | 'use' | 'edit' }[]
  createdAt: number
}
export type SimInstance = {
  id: string
  name: string
  engine: string
  templateId: string | null
  templateVersion: number | null
  creator: string
  owner: string
  homeChatId: string | null
  createdAt: number
  legacy: boolean
}
export type SimLink = {
  instanceId: string
  floorId: string
  state: 'linked' | 'unlinked'
  linkedAt: number
  unlinkedAt: number | null
}
export type SimIssue = {
  id: string
  number: number
  title: string
  description: string | null
  status: AgentIssue['status']
  creator: string
  origin: AgentIssue['origin']
  assigneeInstanceId: string
  participants: AgentIssue['participants']
  floorId: string | null
  crmProjectId: string | null
  createdAt: number
  updatedAt: number
}

export class SimError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message)
  }
}

export const DAY = 86_400_000
export const BASE = Date.now() - 40 * DAY

export function simulatedFloors(count = 1000): FloorOption[] {
  const areas = [
    'Billing',
    'Support',
    'Onboarding',
    'Payroll',
    'Analytics',
    'Website',
    'Mobile',
    'Security'
  ]
  return Array.from({ length: count }, (_, i) => ({
    id: `floor-${String(i + 1).padStart(4, '0')}`,
    name:
      i < areas.length ? areas[i] : `${areas[i % areas.length]} ${Math.floor(i / areas.length) + 1}`
  }))
}
export function chatIdFor(instanceId: string, floorId: string): string {
  let h = 2166136261
  for (const ch of `${instanceId}|${floorId}`) {
    h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  }
  return `floor-chat-${(h >>> 0).toString(16)}`
}
export type SimRequest<M extends AgentsMethod = AgentsMethod> = {
  [K in M]: [method: K, params: AgentsRpc[K][0]]
}[M]

export type SimCatalogRequest = SimRequest<
  Extract<AgentsMethod, `agents.${'templates' | 'instances'}.${string}`>
>
export type SimFloorRequest = SimRequest<
  Extract<AgentsMethod, `agents.${'floors' | 'issues'}.${string}`>
>

export function isSimCatalogRequest(request: SimRequest): request is SimCatalogRequest {
  return request[0].startsWith('agents.templates.') || request[0].startsWith('agents.instances.')
}

export function isSimFloorRequest(request: SimRequest): request is SimFloorRequest {
  return request[0].startsWith('agents.floors.') || request[0].startsWith('agents.issues.')
}
