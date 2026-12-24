import type { Simulation } from './agents-simulation-seed'
import {
  SimError,
  type SIM_USERS,
  type SimTemplate,
  type SimInstance,
  type SimCatalogRequest
} from './agents-simulation-data'
import { simulationViews } from './agents-simulation-views'
export function simulateCatalog(
  data: Simulation,
  user: (typeof SIM_USERS)[number],
  once: (make: () => unknown) => unknown,
  ...[method, p]: SimCatalogRequest
): unknown {
  const me = user.userId
  const {
    levelOf,
    canSeeInstance,
    instTemplate,
    tplSummary,
    tplDetail,
    instSummary,
    page,
    has,
    need,
    execView
  } = simulationViews(data)
  const { templates, instances, links, execOverride } = data
  switch (method) {
    case 'agents.templates.list': {
      const rows = templates
        .filter((t) => levelOf(t, me) && has(t.name, p.query))
        .map((t) => tplSummary(t, me))
      return page(rows, p.cursor, p.limit)
    }
    case 'agents.templates.get': {
      const t = need(
        templates.find((x) => x.id === p.templateId),
        'Template'
      )
      if (!levelOf(t, me)) {
        throw new SimError('forbidden', 'You do not have access to this template.')
      }
      return tplDetail(t, me, p.version)
    }
    case 'agents.templates.create':
      return once(() => {
        if (!String(p.name ?? '').trim()) {
          throw new SimError('invalid_argument', 'A template needs a name.')
        }
        const t: SimTemplate = {
          id: `tpl-sim-${++data.seq}`,
          name: p.name.trim(),
          creator: me,
          owner: me,
          origin: 'custom',
          createdAt: Date.now(),
          access: [],
          versions: [{ version: 1, by: me, at: Date.now(), content: p.content }]
        }
        templates.push(t)
        return tplDetail(t, me)
      })
    case 'agents.templates.addVersion':
      return once(() => {
        const t = need(
          templates.find((x) => x.id === p.templateId),
          'Template'
        )
        const level = levelOf(t, me)
        if (level !== 'owner' && level !== 'edit') {
          throw new SimError('forbidden', 'You can use this template but not change it.')
        }
        if (t.versions.length !== p.baseVersion) {
          throw new SimError(
            'template_changed',
            `Version ${t.versions.length} was saved by someone else. Reload to see it.`
          )
        }
        t.versions.push({
          version: t.versions.length + 1,
          by: me,
          at: Date.now(),
          note: p.note,
          content: p.content
        })
        return tplDetail(t, me)
      })
    case 'agents.templates.setAccess':
      return once(() => {
        const t = need(
          templates.find((x) => x.id === p.templateId),
          'Template'
        )
        if (levelOf(t, me) !== 'owner') {
          throw new SimError('forbidden', 'Only the owner can change access.')
        }
        t.access = p.access
        return tplDetail(t, me)
      })
    case 'agents.instances.list': {
      const rows = instances
        .filter((i) => canSeeInstance(i, me))
        .filter((i) => {
          const t = instTemplate(i)
          return !p.withoutVisibleTemplate || !t || !levelOf(t, me)
        })
        .filter(
          (i) =>
            (!p.templateId ||
              (i.templateId === p.templateId &&
                templates.some((t) => t.id === p.templateId && levelOf(t, me)))) &&
            (!p.mine || i.owner === me) &&
            (!p.ownerUserId || i.owner === p.ownerUserId) &&
            (!p.engine || i.engine === p.engine)
        )
        .filter(
          (i) =>
            !p.floorId ||
            links.some(
              (l) => l.instanceId === i.id && l.floorId === p.floorId && l.state === 'linked'
            )
        )
        .filter((i) => has(i.name, p.query))
        .map((i) => instSummary(i, me))
      return page(rows, p.cursor, p.limit)
    }
    case 'agents.instances.get': {
      const i = need(
        instances.find((x) => x.id === p.instanceId),
        'Instance'
      )
      if (!canSeeInstance(i, me)) {
        throw new SimError('forbidden', 'You do not have access to this instance.')
      }
      return instSummary(i, me)
    }
    case 'agents.instances.create':
      return once(() => {
        const t = need(
          templates.find((x) => x.id === p.templateId),
          'Template'
        )
        const level = levelOf(t, me)
        if (!level || level === 'view') {
          throw new SimError(
            'forbidden',
            'You may view this template but not make instances from it.'
          )
        }
        const id = `bot-sim-${++data.seq}`
        const i: SimInstance = {
          id,
          name: (p.name ?? '').trim() || `${user.displayName}'s ${t.name}`,
          engine: p.engine ?? 'claude',
          templateId: t.id,
          templateVersion: p.templateVersion ?? t.versions.length,
          creator: me,
          owner: me,
          homeChatId: `home-${id}`,
          createdAt: Date.now(),
          legacy: false
        }
        instances.push(i)
        return instSummary(i, me)
      })
    case 'agents.instances.execution': {
      const i = need(
        instances.find((x) => x.id === p.instanceId),
        'Instance'
      )
      if (!canSeeInstance(i, me)) {
        throw new SimError('forbidden', 'You do not have access to this instance.')
      }
      return execView(i)
    }
    case 'agents.instances.upgrade':
      return once(() => {
        const i = need(
          instances.find((x) => x.id === p.instanceId),
          'Instance'
        )
        if (i.owner !== me) {
          throw new SimError('forbidden', 'Only the owner can upgrade it.')
        }
        const t = need(instTemplate(i), 'Template')
        const target = p.templateVersion ?? t.versions.length
        if (!t.versions.some((v) => v.version === target)) {
          throw new SimError('invalid_argument', 'No such template version.')
        }
        i.templateVersion = target
        if (execOverride.get(i.id) === 'failed') {
          execOverride.set(i.id, 'applied')
        }
        return execView(i)
      })
    case 'agents.instances.rename':
      return once(() => {
        const i = need(
          instances.find((x) => x.id === p.instanceId),
          'Instance'
        )
        if (i.owner !== me) {
          throw new SimError('forbidden', 'Only the owner can rename it.')
        }
        i.name = p.name.trim()
        return instSummary(i, me)
      })
  }
}
