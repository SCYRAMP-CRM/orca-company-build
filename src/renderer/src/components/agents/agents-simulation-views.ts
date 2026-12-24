import type {
  AgentFloorChat,
  AgentFloorLink,
  AgentInstanceSummary,
  AgentIssue,
  AgentIssueFilter,
  AgentPage,
  AgentTemplateDetail,
  AgentExecutionView,
  AgentTemplateSummary
} from '../../../../shared/agents/agents-contract'
import type { SimChatPlace } from './agents-simulation-chat'
import { SIM_USERS, SimError, chatIdFor, DAY, BASE } from './agents-simulation-data'
import type { SimIssue, SimLink, SimTemplate, SimInstance } from './agents-simulation-data'
import type { Simulation } from './agents-simulation-seed'

export function simulationViews(data: Simulation) {
  const { templates, instances, links, issues, sharedInstances, floorName, execOverride } = data
  const name = (id: string): string => SIM_USERS.find((u) => u.userId === id)?.displayName ?? id
  const levelOf = (t: SimTemplate, me: string): 'owner' | 'edit' | 'use' | 'view' | null => {
    if (
      t.owner === me ||
      t.creator === me ||
      SIM_USERS.some((user) => user.userId === me && user.role === 'owner')
    ) {
      return 'owner'
    }
    const hit = t.access
      .filter((a) => a.subject === 'org' || a.subject === `user:${me}`)
      .map((a) => a.level)
    return (['edit', 'use', 'view'] as const).find((l) => hit.includes(l)) ?? null
  }
  const canSeeInstance = (i: SimInstance, me: string): boolean =>
    i.owner === me ||
    i.creator === me ||
    (sharedInstances[i.id] ?? []).includes(me) ||
    SIM_USERS.find((u) => u.userId === me)?.role === 'owner'
  const instTemplate = (i: SimInstance): SimTemplate | undefined =>
    templates.find((t) => t.id === i.templateId)
  const issueVisible = (s: SimIssue, me: string): boolean => {
    if (s.creator === me || s.participants.some((p) => p.kind === 'user' && p.id === me)) {
      return true
    }
    const a = instances.find((i) => i.id === s.assigneeInstanceId)
    const o = instances.find((i) => i.id === s.origin.instanceId)
    return Boolean((a && canSeeInstance(a, me)) || (o && canSeeInstance(o, me)))
  }

  function tplSummary(t: SimTemplate, me: string): AgentTemplateSummary {
    const last = t.versions.at(-1)!
    return {
      id: t.id,
      name: t.name,
      currentVersion: last.version,
      creatorUserId: t.creator,
      ownerUserId: t.owner,
      creatorName: name(t.creator),
      ownerName: name(t.owner),
      origin: t.origin,
      instanceCount: instances.filter((i) => i.templateId === t.id && canSeeInstance(i, me)).length,
      createdAt: t.createdAt,
      updatedAt: last.at
    }
  }
  function tplDetail(t: SimTemplate, me: string, version?: number): AgentTemplateDetail {
    const v = t.versions.find((x) => x.version === (version ?? t.versions.length))
    if (!v) {
      throw new SimError('not_found', 'No such version')
    }
    const level = levelOf(t, me)
    return {
      ...tplSummary(t, me),
      versions: t.versions.map((x) => ({
        version: x.version,
        createdByUserId: x.by,
        createdAt: x.at,
        note: x.note,
        contentKeys: {
          instructions: `templates/${t.id}/${x.version}/instructions.md`,
          context: `templates/${t.id}/${x.version}/context.md`
        }
      })),
      content: { ...v.content, version: v.version },
      access: level === 'owner' || level === 'edit' ? t.access : [],
      myLevel: level ?? 'view'
    }
  }
  /** What the host would report for the instance: its pinned template version, cut down to what the owner may use. */
  function execView(i: SimInstance): AgentExecutionView | null {
    const t = instTemplate(i)
    const v = t?.versions.find((x) => x.version === i.templateVersion)
    if (!t || !v || i.templateVersion === null) {
      return null
    }
    const state = execOverride.get(i.id) ?? 'applied'
    const base = { templateId: t.id, templateVersion: i.templateVersion }
    if (state === 'pending') {
      return {
        ...base,
        state,
        appliedAt: null,
        instructions: false,
        context: false,
        skills: [],
        tools: [],
        memory: 'none',
        denied: [],
        limitations: ['This Agent Instance has not been applied yet.']
      }
    }
    if (state === 'failed') {
      return {
        ...base,
        state,
        appliedAt: null,
        instructions: false,
        context: false,
        skills: [],
        tools: [],
        memory: 'none',
        denied: [],
        limitations: [
          'The Agent Template could not be applied on this computer. Nothing from it is in force.'
        ]
      }
    }
    const ownerIsOwner = SIM_USERS.find((u) => u.userId === i.owner)?.role === 'owner'
    const tools = v.content.tools.filter((x) => x !== 'calendar' || ownerIsOwner)
    const denied: AgentExecutionView['denied'] = v.content.tools
      .filter((x) => !tools.includes(x))
      .map((ref) => ({ kind: 'tool' as const, ref, reason: 'not_authorized' as const }))
    if (v.content.memory === 'shared-floor') {
      denied.push({ kind: 'memory', ref: 'shared-floor', reason: 'unsupported' })
    }
    return {
      ...base,
      state,
      appliedAt: i.createdAt,
      instructions: v.content.instructions.trim() !== '',
      context: v.content.context.trim() !== '',
      skills: v.content.skills,
      tools,
      memory: v.content.memory === 'own' ? 'own' : 'none',
      denied,
      limitations:
        denied.length > 0
          ? ['Some of what the template asks for is not in force for this owner.']
          : []
    }
  }

  function instSummary(i: SimInstance, me: string): AgentInstanceSummary {
    const linked = instTemplate(i)
    const t = linked && levelOf(linked, me) ? linked : undefined
    return {
      execution: t ? execView(i) : null,
      id: i.id,
      name: i.name,
      engine: i.engine,
      templateId: t?.id ?? null,
      templateName: t?.name ?? null,
      templateVersion: t ? i.templateVersion : null,
      creatorUserId: i.creator,
      ownerUserId: i.owner,
      creatorName: name(i.creator),
      ownerName: name(i.owner),
      floorCount: links.filter((l) => l.instanceId === i.id && l.state === 'linked').length,
      openIssueCount: issues.filter(
        (s) =>
          s.assigneeInstanceId === i.id &&
          !['done', 'canceled'].includes(s.status) &&
          issueVisible(s, me)
      ).length,
      homeChatId: i.homeChatId,
      createdAt: i.createdAt,
      legacy: i.legacy
    }
  }
  function chatFor(i: SimInstance, floorId: string): AgentFloorChat {
    return {
      chatId: chatIdFor(i.id, floorId),
      name: floorName.get(floorId) ?? floorId,
      instanceId: i.id,
      instanceName: i.name,
      floorId,
      persisted: true,
      workspaceId: `folder:sim-${i.id}-${floorId}`,
      createdAt: BASE + 6 * DAY
    }
  }
  function linkView(l: SimLink): AgentFloorLink {
    const i = instances.find((x) => x.id === l.instanceId)!
    return { ...l, floorName: floorName.get(l.floorId) ?? null, chat: chatFor(i, l.floorId) }
  }
  function issueView(s: SimIssue): AgentIssue {
    const a = instances.find((i) => i.id === s.assigneeInstanceId)
    return {
      id: s.id,
      number: s.number,
      title: s.title,
      description: s.description,
      status: s.status,
      creatorUserId: s.creator,
      creatorName: name(s.creator),
      origin: s.origin,
      assignee: {
        instanceId: s.assigneeInstanceId,
        instanceName: a?.name ?? s.assigneeInstanceId,
        templateId: a?.templateId ?? null
      },
      participants: s.participants,
      floor: s.floorId ? { id: s.floorId, name: floorName.get(s.floorId) ?? null } : null,
      crmProject: s.crmProjectId
        ? {
            id: s.crmProjectId,
            name: s.crmProjectId === 'crm-123' ? 'Acme invoicing (CRM)' : null
          }
        : null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt
    }
  }
  function page<T>(rows: T[], cursor: string | undefined, limit = 50): AgentPage<T> {
    const start = cursor ? Number(cursor) : 0
    const items = rows.slice(start, start + limit)
    const next = start + limit < rows.length ? String(start + limit) : undefined
    return { items, total: rows.length, ...(next ? { nextCursor: next } : {}) }
  }
  const has = (text: string, q?: string): boolean =>
    !q || text.toLowerCase().includes(q.trim().toLowerCase())
  function matchesIssue(s: SimIssue, f: AgentIssueFilter | undefined, me: string): boolean {
    if (!f) {
      return true
    }
    const a = instances.find((i) => i.id === s.assigneeInstanceId)
    return (
      (!f.creator || s.creator === me) &&
      (!f.creatorUserId || s.creator === f.creatorUserId) &&
      (!f.instanceId ||
        s.assigneeInstanceId === f.instanceId ||
        s.origin.instanceId === f.instanceId) &&
      (!f.assigneeInstanceId || s.assigneeInstanceId === f.assigneeInstanceId) &&
      (!f.templateId || a?.templateId === f.templateId || s.origin.templateId === f.templateId) &&
      (!f.floorId || s.floorId === f.floorId) &&
      (!f.standalone || s.floorId === null) &&
      (!f.crmProjectId || s.crmProjectId === f.crmProjectId) &&
      (!f.status?.length || f.status.includes(s.status)) &&
      (!f.query || has(s.title, f.query) || String(s.number) === f.query.trim())
    )
  }
  function need<T>(v: T | undefined, what: string): T {
    if (!v) {
      throw new SimError('not_found', `${what} not found`)
    }
    return v
  }

  /** The chat as the server resolves it: a Floor chat of a linked Floor, or an instance's Home chat, of an instance the caller may see. */
  function placeOf(chatId: string, me: string): SimChatPlace {
    for (const i of instances) {
      const base = { chatId, instanceId: i.id, instanceName: i.name }
      if (i.homeChatId === chatId) {
        if (!canSeeInstance(i, me)) {
          throw new SimError('forbidden', 'You do not have access to this chat.')
        }
        return { ...base, name: 'Home', floorId: null }
      }
      for (const l of links) {
        if (l.instanceId === i.id && chatIdFor(i.id, l.floorId) === chatId) {
          if (!canSeeInstance(i, me) || l.state !== 'linked') {
            throw new SimError('forbidden', 'You do not have access to this chat.')
          }
          return { ...base, name: floorName.get(l.floorId) ?? l.floorId, floorId: l.floorId }
        }
      }
    }
    throw new SimError('not_found', 'No such chat.')
  }
  return {
    levelOf,
    canSeeInstance,
    instTemplate,
    issueVisible,
    tplSummary,
    tplDetail,
    instSummary,
    chatFor,
    linkView,
    issueView,
    page,
    has,
    matchesIssue,
    need,
    placeOf,
    execView,
    name
  }
}
