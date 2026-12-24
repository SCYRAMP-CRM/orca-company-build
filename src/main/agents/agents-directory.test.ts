import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeHarness, CONTENT, type Harness } from './agents-test-harness'

const opened: Harness[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const h of opened.splice(0).toReversed()) {
    h.dispose()
  }
})

function fixture() {
  const h = makeHarness()
  opened.push(h)
  return h
}

const draft = { name: 'QA specialist', content: CONTENT, requestKey: 'new-1' }
describe('Agents directory', () => {
  it('keeps a legacy agent and same-named templates distinct while grouping authorized instances', async () => {
    const h = fixture()
    const { owner, service } = h
    h.bots.set('legacy', {
      id: 'legacy',
      name: draft.name,
      agent: 'codex',
      chatSessionId: null,
      createdAt: 1
    })
    const member = h.user('member', 'Member')
    const template = await service.createTemplate(owner, draft)
    await service.createTemplate(owner, { ...draft, requestKey: 'new-2' })
    await service.setTemplateAccess(owner, {
      templateId: template.id,
      access: [{ subject: 'user:member', level: 'use' }],
      requestKey: 'share'
    })
    const mine = await service.createInstance(member, {
      name: 'Private worker',
      templateId: template.id,
      requestKey: 'mine'
    })
    await service.createInstance(owner, {
      name: draft.name,
      templateId: template.id,
      requestKey: 'own'
    })
    expect(service.listTemplates(owner, {}).items.map((t) => t.name)).toEqual([
      draft.name,
      draft.name
    ])
    expect(
      service.listInstances(owner, { withoutVisibleTemplate: true }).items.map((i) => i.id)
    ).toEqual(['legacy'])
    expect(service.listInstances(owner, { templateId: template.id }).total).toBe(2)
    expect(service.listInstances(member, { templateId: template.id }).total).toBe(1)
    expect(service.listInstances(member, { withoutVisibleTemplate: true }).total).toBe(0)
    await service.setTemplateAccess(owner, {
      templateId: template.id,
      access: [],
      requestKey: 'revoke'
    })
    expect(service.listTemplates(member, {}).total).toBe(0)
    expect(service.listInstances(member, { templateId: template.id }).total).toBe(0)
    expect(
      service.listInstances(member, { withoutVisibleTemplate: true, query: draft.name }).total
    ).toBe(0)
    expect(service.listInstances(member, { withoutVisibleTemplate: true }).items).toMatchObject([
      { id: mine.id, templateId: null, templateName: null, templateVersion: null, execution: null }
    ])
  })
  it('resumes the allocated instance after a write failure across restart, without adopting a later version', async () => {
    const h = fixture()
    const template = await h.service.createTemplate(h.owner, draft)
    const request = {
      name: draft.name,
      templateId: template.id,
      templateVersion: 1,
      engine: 'codex',
      requestKey: draft.requestKey
    }
    vi.spyOn(h.store, 'put').mockImplementationOnce(() => {
      throw new Error('temporary write failure')
    })
    await expect(h.service.createInstance(h.owner, request)).rejects.toThrow(
      'temporary write failure'
    )
    expect(h.bots.size).toBe(1)
    const id = [...h.bots.keys()][0]
    const next = h.reopen()
    opened.push(next)
    const { service, owner } = next
    await service.addTemplateVersion(owner, {
      templateId: template.id,
      baseVersion: 1,
      content: { ...CONTENT, instructions: 'Later' },
      requestKey: 'edit'
    })
    expect((await service.createTemplate(owner, draft)).id).toBe(template.id)
    const pair = await Promise.all([
      service.createInstance(owner, request),
      service.createInstance(owner, request)
    ])
    expect(pair.map((x) => x.id)).toEqual([id, id])
    expect(pair[0]).toMatchObject({
      templateVersion: 1,
      engine: 'codex',
      execution: { state: 'applied' }
    })
    await expect(
      service.createInstance(owner, { ...request, name: 'changed' })
    ).rejects.toMatchObject({ code: 'request_key_conflict' })
    expect(next.bots.size).toBe(1)
    expect(service.listInstances(owner, {}).total).toBe(1)
    expect(service.listTemplates(owner, {}).total).toBe(1)
    expect(next.sent).toEqual([])
  })
  it('refuses to dispatch again if the host allocated a bot and then lost its acknowledgement', async () => {
    const h = fixture()
    const template = await h.service.createTemplate(h.owner, draft)
    const request = { templateId: template.id, requestKey: draft.requestKey }
    const create = h.ports.bots.create
    const spy = vi.spyOn(h.ports.bots, 'create').mockImplementationOnce(async (input) => {
      await create(input)
      throw new Error('response lost')
    })
    await expect(h.service.createInstance(h.owner, request)).rejects.toThrow('response lost')
    await expect(h.service.createInstance(h.owner, request)).rejects.toMatchObject({
      code: 'unavailable'
    })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(h.bots.size).toBe(1)
  })
})
