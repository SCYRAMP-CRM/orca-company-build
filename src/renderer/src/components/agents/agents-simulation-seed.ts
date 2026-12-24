import type { AgentIssue, AgentTemplateContent } from '../../../../shared/agents/agents-contract'
import { translate } from '@/i18n/i18n'
import type { FloorOption } from './agents-api'
import { chatIdFor, DAY, BASE } from './agents-simulation-data'
import type { SimIssue, SimLink, SimTemplate, SimInstance } from './agents-simulation-data'

export function seedSimulation(floors: FloorOption[]) {
  const rev = (
    v: number,
    by: string,
    content: Partial<AgentTemplateContent>,
    note?: string
  ): SimTemplate['versions'][number] => ({
    version: v,
    by,
    at: BASE + v * DAY,
    note,
    content: {
      instructions: '',
      context: '',
      skills: [],
      memory: 'none',
      tools: [],
      ...content
    }
  })
  const templates: SimTemplate[] = [
    {
      id: 'tpl-pr-review',
      name: 'PR reviewer',
      creator: 'u-asha',
      owner: 'u-asha',
      origin: 'custom',
      createdAt: BASE,
      access: [{ subject: 'org', level: 'use' }],
      versions: [
        rev(1, 'u-asha', {
          instructions: 'Review pull requests for correctness.',
          tools: ['github']
        }),
        rev(
          2,
          'u-asha',
          {
            instructions: 'Review pull requests for correctness and tests.',
            skills: ['pr-review-checklist'],
            tools: ['github']
          },
          'Add the checklist'
        ),
        rev(
          3,
          'u-asha',
          {
            instructions: 'Review pull requests for correctness, tests and tone.',
            context: 'Be kind. Link the line.',
            skills: ['pr-review-checklist'],
            memory: 'own',
            tools: ['github']
          },
          'Tighten tone'
        )
      ]
    },
    {
      id: 'tpl-release',
      name: 'Release helper',
      creator: 'u-ravi',
      owner: 'u-ravi',
      origin: 'custom',
      createdAt: BASE + DAY,
      access: [{ subject: 'user:u-meera', level: 'view' }],
      versions: [
        rev(1, 'u-ravi', {
          instructions: 'Prepare release notes and the checklist.',
          memory: 'shared-floor',
          tools: ['github', 'calendar']
        })
      ]
    },
    {
      id: 'tpl-private',
      name: 'Finance drafts (private)',
      creator: 'u-asha',
      owner: 'u-asha',
      origin: 'custom',
      createdAt: BASE + 2 * DAY,
      access: [],
      versions: [rev(1, 'u-asha', { instructions: 'Draft finance replies.' })]
    }
  ]
  const inst = (
    id: string,
    n: string,
    engine: string,
    templateId: string | null,
    templateVersion: number | null,
    who: string,
    legacy = false
  ): SimInstance => ({
    id,
    name: n,
    engine,
    templateId,
    templateVersion,
    creator: who,
    owner: who,
    homeChatId: `home-${id}`,
    createdAt: BASE + 3 * DAY,
    legacy
  })
  const instances: SimInstance[] = [
    inst('bot-asha-rev', "Asha's reviewer", 'claude', 'tpl-pr-review', 3, 'u-asha'),
    inst('bot-ravi-rev', "Ravi's reviewer", 'codex', 'tpl-pr-review', 2, 'u-ravi'),
    inst('bot-ravi-rel', 'Release bot', 'claude', 'tpl-release', 1, 'u-ravi'),
    inst('bot-legacy', 'Old helper', 'claude', null, null, 'u-asha', true)
  ]
  const sharedInstances: Record<string, string[]> = { 'bot-asha-rev': ['u-ravi'] }
  const links: SimLink[] = []
  const link = (instanceId: string, floorId: string): void => {
    links.push({
      instanceId,
      floorId,
      state: 'linked',
      linkedAt: BASE + 6 * DAY,
      unlinkedAt: null
    })
  }
  link('bot-ravi-rev', 'floor-0001')
  link('bot-ravi-rev', 'floor-0002')
  link('bot-asha-rev', 'floor-0001')
  // One instance assigned to every Floor: paging and search must keep working at this size.
  for (const f of floors) {
    link('bot-ravi-rel', f.id)
  }
  const issues: SimIssue[] = []
  const origin = (
    instanceId: string,
    instanceName: string,
    templateId: string | null,
    templateName: string | null,
    templateVersion: number | null,
    chatId: string | null
  ): AgentIssue['origin'] => ({
    chatId,
    instanceId,
    instanceName,
    templateId,
    templateName,
    templateVersion
  })
  const mk = (n: number, title: string, p: Partial<SimIssue>): void => {
    issues.push({
      id: `iss-${n}`,
      number: n,
      title,
      description: null,
      status: 'planned',
      creator: 'u-ravi',
      origin: origin(
        'bot-ravi-rev',
        "Ravi's reviewer",
        'tpl-pr-review',
        'PR reviewer',
        2,
        chatIdFor('bot-ravi-rev', 'floor-0001')
      ),
      assigneeInstanceId: 'bot-ravi-rev',
      participants: [],
      floorId: 'floor-0001',
      crmProjectId: null,
      createdAt: BASE + (10 + n) * DAY,
      updatedAt: BASE + (10 + n) * DAY,
      ...p
    })
  }
  mk(1, 'Fix invoice rounding', {
    status: 'working',
    crmProjectId: 'crm-123',
    description: translate('agents.simulation.invoiceDifference', 'Totals differ by one paisa.')
  })
  mk(2, 'Review the retry PR', { status: 'needs_you', floorId: 'floor-0002' })
  mk(3, 'Write the December release notes', {
    assigneeInstanceId: 'bot-ravi-rel',
    floorId: null,
    origin: origin('bot-ravi-rel', 'Release bot', 'tpl-release', 'Release helper', 1, null)
  })
  mk(4, 'Check the onboarding emails', {
    creator: 'u-asha',
    assigneeInstanceId: 'bot-asha-rev',
    status: 'waiting',
    participants: [
      { kind: 'instance', id: 'bot-ravi-rev', name: "Ravi's reviewer", addedAt: BASE + 20 * DAY }
    ],
    origin: origin(
      'bot-asha-rev',
      "Asha's reviewer",
      'tpl-pr-review',
      'PR reviewer',
      3,
      chatIdFor('bot-asha-rev', 'floor-0001')
    )
  })
  mk(5, 'Archive the old board', {
    creator: 'u-asha',
    assigneeInstanceId: 'bot-legacy',
    status: 'done',
    floorId: null,
    origin: origin('bot-legacy', 'Old helper', null, null, null, null)
  })

  return {
    templates,
    instances,
    links,
    issues,
    sharedInstances,
    seq: 0,
    execOverride: new Map<string, 'applied' | 'failed' | 'pending'>(),
    floorName: new Map(floors.map((f) => [f.id, f.name]))
  }
}
export type Simulation = ReturnType<typeof seedSimulation>
