import { SIM_USERS, SimError } from './agents-simulation-data'
import type { SimIssue, SimFloorRequest } from './agents-simulation-data'
import type { Simulation } from './agents-simulation-seed'
import { simulationViews } from './agents-simulation-views'

export function simulateFloorWork(
  data: Simulation,
  me: string,
  once: (make: () => unknown) => unknown,
  ...[method, p]: SimFloorRequest
): unknown {
  const {
    canSeeInstance,
    instTemplate,
    instSummary,
    issueVisible,
    chatFor,
    linkView,
    issueView,
    page,
    has,
    matchesIssue,
    need
  } = simulationViews(data)
  const { instances, links, issues, floorName } = data
  switch (method) {
    case 'agents.floors.listForInstance': {
      const i = need(
        instances.find((x) => x.id === p.instanceId),
        'Instance'
      )
      if (!canSeeInstance(i, me)) {
        throw new SimError('forbidden', 'You do not have access to this instance.')
      }
      const rows = links
        .filter((l) => l.instanceId === i.id && (p.includeUnlinked || l.state === 'linked'))
        .filter((l) => has(`${floorName.get(l.floorId) ?? ''} ${l.floorId}`, p.query))
        .map(linkView)
      return page(rows, p.cursor, p.limit)
    }
    case 'agents.floors.listForFloor': {
      const floorId = p.floorId ?? p.projectId ?? ''
      const rows = links
        .filter((l) => l.floorId === floorId && l.state === 'linked')
        .map((l) => ({ l, i: instances.find((x) => x.id === l.instanceId)! }))
        .filter(({ i }) => canSeeInstance(i, me) && has(i.name, p.query))
        .map(({ l, i }) => ({ ...instSummary(i, me), link: linkView(l) }))
      return page(rows, p.cursor, p.limit)
    }
    case 'agents.floors.assign':
    case 'agents.floors.unassign':
      return once(() => {
        const floorId = p.floorId ?? p.projectId ?? ''
        const i = need(
          instances.find((x) => x.id === p.instanceId),
          'Instance'
        )
        if (i.owner !== me) {
          throw new SimError('forbidden', 'Only the owner can assign Floors.')
        }
        if (!floorName.has(floorId)) {
          throw new SimError('not_found', 'No such Floor.')
        }
        let l = links.find((x) => x.instanceId === i.id && x.floorId === floorId)
        if (method === 'agents.floors.assign') {
          if (l) {
            l.state = 'linked'
            l.unlinkedAt = null
          } else {
            l = {
              instanceId: i.id,
              floorId,
              state: 'linked',
              linkedAt: Date.now(),
              unlinkedAt: null
            }
            links.push(l)
          }
        } else if (l) {
          l.state = 'unlinked'
          l.unlinkedAt = Date.now()
        } else {
          throw new SimError('not_found', 'That Floor is not assigned.')
        }
        return linkView(l)
      })
    case 'agents.floors.openChat': {
      const floorId = p.floorId ?? p.projectId ?? ''
      const i = need(
        instances.find((x) => x.id === p.instanceId),
        'Instance'
      )
      if (!canSeeInstance(i, me)) {
        throw new SimError('forbidden', 'You do not have access to this instance.')
      }
      need(
        links.find((l) => l.instanceId === i.id && l.floorId === floorId && l.state === 'linked'),
        'Floor assignment'
      )
      return chatFor(i, floorId)
    }
    case 'agents.issues.list': {
      const rows = issues
        .filter((s) => issueVisible(s, me) && matchesIssue(s, p.filter, me))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(issueView)
      return page(rows, p.cursor, p.limit)
    }
    case 'agents.issues.get': {
      const s = need(
        issues.find((x) => x.id === p.issueId),
        'Goal'
      )
      if (!issueVisible(s, me)) {
        throw new SimError('forbidden', 'You do not have access to this goal.')
      }
      return issueView(s)
    }
    case 'agents.issues.create':
      return once(() => {
        if (!String(p.title ?? '').trim()) {
          throw new SimError('invalid_argument', 'A goal needs a title.')
        }
        const a = need(
          instances.find((x) => x.id === p.assigneeInstanceId),
          'Assignee'
        )
        if (!canSeeInstance(a, me)) {
          throw new SimError('forbidden', 'You cannot assign to that instance.')
        }
        const floorId = p.floorId ?? p.projectId ?? null
        if (
          floorId &&
          !links.some((l) => l.instanceId === a.id && l.floorId === floorId && l.state === 'linked')
        ) {
          throw new SimError('invalid_argument', 'That instance is not assigned to this Floor.')
        }
        const from = instances.find((x) => x.id === (p.originInstanceId ?? a.id)) ?? a
        const ot = instTemplate(from)
        const s: SimIssue = {
          id: `iss-sim-${++data.seq}`,
          number: issues.length + 1,
          title: p.title.trim(),
          description: p.description?.trim() || null,
          status: 'planned',
          creator: me,
          origin: {
            chatId: p.originChatId ?? null,
            instanceId: from.id,
            instanceName: from.name,
            templateId: ot?.id ?? null,
            templateName: ot?.name ?? null,
            templateVersion: from.templateVersion
          },
          assigneeInstanceId: a.id,
          participants: [],
          floorId,
          crmProjectId: p.crmProjectId || null,
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
        issues.push(s)
        return issueView(s)
      })
    case 'agents.issues.reassign':
      return once(() => {
        const s = need(
          issues.find((x) => x.id === p.issueId),
          'Goal'
        )
        if (!issueVisible(s, me)) {
          throw new SimError('forbidden', 'You do not have access to this goal.')
        }
        const to = need(
          instances.find((x) => x.id === p.toInstanceId),
          'Assignee'
        )
        if (!canSeeInstance(to, me)) {
          throw new SimError('forbidden', 'You cannot assign to that instance.')
        }
        s.assigneeInstanceId = to.id
        s.updatedAt = Date.now()
        return issueView(s)
      })
    case 'agents.issues.addParticipant':
    case 'agents.issues.removeParticipant':
      return once(() => {
        const s = need(
          issues.find((x) => x.id === p.issueId),
          'Goal'
        )
        if (!issueVisible(s, me)) {
          throw new SimError('forbidden', 'You do not have access to this goal.')
        }
        const { kind, id } = p.participant
        if (method === 'agents.issues.removeParticipant') {
          s.participants = s.participants.filter((x) => !(x.kind === kind && x.id === id))
        } else if (!s.participants.some((x) => x.kind === kind && x.id === id)) {
          const label =
            kind === 'instance'
              ? instances.find((x) => x.id === id)?.name
              : SIM_USERS.find((x) => x.userId === id)?.displayName
          s.participants.push({ kind, id, name: label ?? id, addedAt: Date.now() })
        }
        s.updatedAt = Date.now()
        return issueView(s)
      })
  }
}
