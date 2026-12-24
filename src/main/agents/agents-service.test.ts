import { rmSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentsError, floorChatId } from './agents-service'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'

const open: Harness[] = []
function harness(): Harness {
  const h = makeHarness()
  open.push(h)
  return h
}
afterEach(() => {
  for (const h of open.splice(0).toReversed()) {
    h.dispose()
    rmSync(h.dir, { recursive: true, force: true })
  }
})

let key = 0
const k = () => `req-${++key}`

async function setup() {
  const h = harness()
  h.floors.set('proj-1', { id: 'proj-1', name: 'Billing' })
  h.floors.set('proj-2', { id: 'proj-2', name: 'Payroll' })
  const asha = h.user('u-asha', 'Asha')
  const ravi = h.user('u-ravi', 'Ravi')
  const tpl = await h.service.createTemplate(asha, {
    name: 'PR reviewer',
    content: CONTENT,
    requestKey: k()
  })
  await h.service.setTemplateAccess(asha, {
    templateId: tpl.id,
    access: [{ subject: 'org', level: 'use' }],
    requestKey: k()
  })
  return { h, asha, ravi, tpl }
}

describe('templates and users', () => {
  it('two users share one template and make different instances', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const a = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'Asha reviewer',
      requestKey: k()
    })
    const r = await h.service.createInstance(ravi, {
      templateId: tpl.id,
      name: 'Ravi reviewer',
      engine: 'codex',
      requestKey: k()
    })
    expect(a.templateId).toBe(tpl.id)
    expect(r.templateId).toBe(tpl.id)
    expect(r.engine).toBe('codex')
    expect(a.id).not.toBe(r.id)
    expect(r.creatorName).toBe('Ravi')
    // each sees their own instance, not the other's
    const rList = h.service.listInstances(ravi, {})
    expect(rList.items.map((i) => i.name)).toEqual(['Ravi reviewer'])
    expect(rList.total).toBe(1)
    expect(() => h.service.getInstance(ravi, a.id)).toThrowError(AgentsError)
    // the owner sees both
    expect(h.service.listInstances(h.owner, {}).total).toBe(2)
    // the template count reflects only what each caller may see
    expect(h.service.getTemplate(ravi, tpl.id).instanceCount).toBe(1)
    expect(h.service.getTemplate(h.owner, tpl.id).instanceCount).toBe(2)
  })

  it('versions content in the object store and detects concurrent edits', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const next = await h.service.addTemplateVersion(asha, {
      templateId: tpl.id,
      baseVersion: 1,
      content: { ...CONTENT, instructions: 'v2' },
      note: 'tone',
      requestKey: k()
    })
    expect(next.currentVersion).toBe(2)
    expect(next.content.instructions).toBe('v2')
    expect(h.store.getText(`templates/${tpl.id}/1/instructions.md`)).toBe(CONTENT.instructions)
    expect(h.service.getTemplate(asha, tpl.id, 1).content.instructions).toBe(CONTENT.instructions)
    await expect(
      h.service.addTemplateVersion(asha, {
        templateId: tpl.id,
        baseVersion: 1,
        content: CONTENT,
        requestKey: k()
      })
    ).rejects.toMatchObject({ code: 'template_changed' })
    await expect(
      h.service.addTemplateVersion(ravi, {
        templateId: tpl.id,
        baseVersion: 2,
        content: CONTENT,
        requestKey: k()
      })
    ).rejects.toMatchObject({ code: 'forbidden' })
    // an instance stays on the version it was made from
    const inst = await h.service.createInstance(ravi, {
      templateId: tpl.id,
      templateVersion: 1,
      requestKey: k()
    })
    expect(inst.templateVersion).toBe(1)
  })

  it('hides a template from a user without access', async () => {
    const { h, asha, ravi } = await setup()
    const secret = await h.service.createTemplate(asha, {
      name: 'Secret',
      content: CONTENT,
      requestKey: k()
    })
    expect(() => h.service.getTemplate(ravi, secret.id)).toThrowError(/not found/i)
    expect(h.service.listTemplates(ravi, {}).items.map((t) => t.name)).not.toContain('Secret')
    await expect(
      h.service.createInstance(ravi, { templateId: secret.id, requestKey: k() })
    ).rejects.toMatchObject({
      code: 'not_found'
    })
  })

  it('retries a create with the same key without duplicating, and refuses a changed request', async () => {
    const { h, asha } = await setup()
    const key1 = k()
    const [a, b] = await Promise.all([
      h.service.createTemplate(asha, { name: 'Once', content: CONTENT, requestKey: key1 }),
      h.service.createTemplate(asha, { name: 'Once', content: CONTENT, requestKey: key1 })
    ])
    expect(a.id).toBe(b.id)
    expect(h.service.listTemplates(asha, { query: 'Once' }).total).toBe(1)
    await expect(
      h.service.createTemplate(asha, { name: 'Other', content: CONTENT, requestKey: key1 })
    ).rejects.toMatchObject({
      code: 'request_key_conflict'
    })
    // the same key from another user is a different request
    const ravi = h.user('u-ravi', 'Ravi')
    const c = await h.service.createTemplate(ravi, {
      name: 'Once',
      content: CONTENT,
      requestKey: key1
    })
    expect(c.id).not.toBe(a.id)
  })
})

describe('floors and main chats', () => {
  it('assigns many-to-many, creates one persisted chat named after the Floor, and keeps it on unlink', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'Rev',
      requestKey: k()
    })
    const link = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    expect(link.state).toBe('linked')
    expect(link.chat?.name).toBe('Billing')
    // An assignment is a link and a row only: no session, no workspace (lazy).
    expect(link.chat?.persisted).toBe(false)
    expect(link.chat?.workspaceId).toBeNull()
    expect(link.chat?.chatId).toBe(floorChatId(inst.id, 'proj-1'))
    expect(h.persistedChats.size).toBe(0)
    expect(h.workspaceCalls.count).toBe(0)
    const opened = await h.service.openFloorChat(asha, { instanceId: inst.id, floorId: 'proj-1' })
    expect(opened.persisted).toBe(true)
    expect(opened.workspaceId).toMatch(/^folder:fw-/)
    expect(h.persistedChats.has(link.chat!.chatId)).toBe(true)
    await h.service.assignFloor(asha, { instanceId: inst.id, projectId: 'proj-2', requestKey: k() })
    expect(h.service.getInstance(asha, inst.id).floorCount).toBe(2)
    const un = await h.service.unassignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    expect(un.state).toBe('unlinked')
    expect(un.chat?.chatId).toBe(link.chat?.chatId)
    expect(h.service.getInstance(asha, inst.id).floorCount).toBe(1)
    const again = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    expect(again.chat?.chatId).toBe(link.chat?.chatId)
    // a replayed old key never undoes a later change
    const key2 = k()
    await h.service.assignFloor(asha, { instanceId: inst.id, floorId: 'proj-2', requestKey: key2 })
    await h.service.unassignFloor(asha, { instanceId: inst.id, floorId: 'proj-2', requestKey: k() })
    const replay = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-2',
      requestKey: key2
    })
    expect(replay.state).toBe('unlinked')
  })

  it('rejects a floorId that disagrees with projectId and unknown or hidden floors', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const inst = await h.service.createInstance(ravi, { templateId: tpl.id, requestKey: k() })
    await expect(
      h.service.assignFloor(ravi, {
        instanceId: inst.id,
        floorId: 'proj-1',
        projectId: 'proj-2',
        requestKey: k()
      })
    ).rejects.toMatchObject({ code: 'floor_id_conflict' })
    await expect(
      h.service.assignFloor(ravi, { instanceId: inst.id, floorId: 'nope', requestKey: k() })
    ).rejects.toMatchObject({
      code: 'not_found'
    })
    h.hiddenFloors.set('u-ravi', new Set(['proj-2']))
    await expect(
      h.service.assignFloor(ravi, { instanceId: inst.id, floorId: 'proj-2', requestKey: k() })
    ).rejects.toMatchObject({
      code: 'not_found'
    })
    // another user cannot assign someone else's agent
    await expect(
      h.service.assignFloor(asha, { instanceId: inst.id, floorId: 'proj-1', requestKey: k() })
    ).rejects.toMatchObject({
      code: 'not_found'
    })
  })

  it('repeated concurrent assignment ends with one link and one chat', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        h.service.assignFloor(asha, { instanceId: inst.id, floorId: 'proj-1', requestKey: k() })
      )
    )
    expect(new Set(results.map((r) => r.chat?.chatId)).size).toBe(1)
    expect(h.persistedChats.size).toBe(0) // assignment makes no session
    const rows = h.service.listFloorsForInstance(asha, {
      instanceId: inst.id,
      includeUnlinked: true
    })
    expect(rows.total).toBe(1)
    // opening the Floor reaches the one persisted chat
    const opened = await h.service.openFloorChat(asha, { instanceId: inst.id, floorId: 'proj-1' })
    expect(opened.chatId).toBe(results[0]!.chat!.chatId)
    expect(opened.persisted).toBe(true)
    expect(h.persistedChats.size).toBe(1)
  })

  it('routes each (instance, Floor) chat to its own lazily made workspace, apart from the Home and from each other', async () => {
    const { h, asha, tpl } = await setup()
    const a = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'A',
      requestKey: k()
    })
    const b = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'B',
      requestKey: k()
    })
    for (const inst of [a, b]) {
      for (const f of ['proj-1', 'proj-2']) {
        await h.service.assignFloor(asha, { instanceId: inst.id, floorId: f, requestKey: k() })
      }
    }
    expect(h.workspaceCalls.count).toBe(0)
    expect(h.persistedChats.size).toBe(0)
    // simultaneous opens of the same pair end in one workspace and one session
    const same = await Promise.all(
      Array.from({ length: 12 }, () =>
        h.service.openFloorChat(asha, { instanceId: a.id, floorId: 'proj-1' })
      )
    )
    expect(new Set(same.map((c) => c.workspaceId)).size).toBe(1)
    expect(h.workspaceCalls.count).toBe(1)
    expect(h.persistedChats.size).toBe(1)
    // the other pairs open into workspaces of their own
    const others = await Promise.all([
      h.service.openFloorChat(asha, { instanceId: a.id, floorId: 'proj-2' }),
      h.service.openFloorChat(asha, { instanceId: b.id, floorId: 'proj-1' }),
      h.service.openFloorChat(asha, { instanceId: b.id, floorId: 'proj-2' })
    ])
    const all = new Set([same[0]!.workspaceId, ...others.map((c) => c.workspaceId)])
    expect(all.size).toBe(4)
    expect(h.workspaceCalls.count).toBe(4)
    // none is the Home: the Home is never given to a Floor chat
    for (const w of all) {
      expect(w).toMatch(/^folder:fw-/)
    }
    // unlink + relink and a reload keep the same chat id and the same workspace; nothing is made again
    const before = same[0]!
    await h.service.unassignFloor(asha, { instanceId: a.id, floorId: 'proj-1', requestKey: k() })
    await h.service.assignFloor(asha, { instanceId: a.id, floorId: 'proj-1', requestKey: k() })
    const again = await h.service.openFloorChat(asha, { instanceId: a.id, floorId: 'proj-1' })
    expect(again.chatId).toBe(before.chatId)
    expect(again.workspaceId).toBe(before.workspaceId)
    expect(h.workspaceCalls.count).toBe(4)
    expect(h.persistedChats.size).toBe(4)
  })

  it('keeps a chat already stored elsewhere where it is (an earlier mapping is reused, nothing is moved or duplicated)', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    const chatId = floorChatId(inst.id, 'proj-1')
    h.chatLocations.set(chatId, 'folder:old-home')
    h.persistedChats.add(chatId)
    await h.service.assignFloor(asha, { instanceId: inst.id, floorId: 'proj-1', requestKey: k() })
    const opened = await h.service.openFloorChat(asha, { instanceId: inst.id, floorId: 'proj-1' })
    expect(opened.workspaceId).toBe('folder:old-home')
    expect(h.workspaceCalls.count).toBe(0)
  })

  it('makes a Floor chat the first time something is written in it', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    const link = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    expect(h.persistedChats.size).toBe(0)
    await h.service.sendChat(asha, { chatId: link.chat!.chatId, text: 'hello', requestKey: k() })
    expect(h.persistedChats.has(link.chat!.chatId)).toBe(true)
    expect(h.workspaceCalls.count).toBe(1)
    expect(h.sent).toHaveLength(1)
  })

  it('pages 1,000 Floors lazily with search', async () => {
    const { h, asha, tpl } = await setup()
    for (let n = 0; n < 1000; n += 1) {
      h.floors.set(`f-${n}`, { id: `f-${n}`, name: `Floor ${String(n).padStart(4, '0')}` })
    }
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    for (let n = 0; n < 1000; n += 1) {
      await h.service.assignFloor(asha, { instanceId: inst.id, floorId: `f-${n}`, requestKey: k() })
    }
    const first = h.service.listFloorsForInstance(asha, { instanceId: inst.id, limit: 50 })
    expect(first.items).toHaveLength(50)
    expect(first.total).toBe(1000)
    expect(first.nextCursor).toBeTruthy()
    const second = h.service.listFloorsForInstance(asha, {
      instanceId: inst.id,
      limit: 50,
      cursor: first.nextCursor
    })
    expect(second.items[0]!.floorName).not.toBe(first.items[0]!.floorName)
    const hit = h.service.listFloorsForInstance(asha, { instanceId: inst.id, query: 'Floor 0420' })
    expect(hit.items.map((i) => i.floorId)).toEqual(['f-420'])
    // 1,000 assignments make no session and no workspace
    expect(h.persistedChats.size).toBe(0)
    expect(h.workspaceCalls.count).toBe(0)
    // a Floor lists its agents
    const reverse = h.service.listInstancesForFloor(asha, { floorId: 'f-7' })
    expect(reverse.items.map((i) => i.id)).toEqual([inst.id])
  })
})

describe('issues', () => {
  it('keeps creator and origin on reassignment; standalone vs Floor; participants separate from assignee', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const mine = await h.service.createInstance(ravi, {
      templateId: tpl.id,
      name: 'Ravi A',
      requestKey: k()
    })
    const second = await h.service.createInstance(ravi, {
      templateId: tpl.id,
      name: 'Ravi B',
      requestKey: k()
    })
    await h.service.assignFloor(ravi, { instanceId: mine.id, floorId: 'proj-1', requestKey: k() })
    const onFloor = await h.service.createIssue(ravi, {
      title: 'Fix rounding',
      floorId: 'proj-1',
      crmProjectId: 'crm-9',
      assigneeInstanceId: mine.id,
      requestKey: k()
    })
    expect(onFloor.floor).toEqual({ id: 'proj-1', name: 'Billing' })
    expect(onFloor.crmProject?.id).toBe('crm-9')
    expect(onFloor.creatorName).toBe('Ravi')
    expect(onFloor.origin.templateVersion).toBe(1)
    const standalone = await h.service.createIssue(ravi, {
      title: 'Loose end',
      assigneeInstanceId: mine.id,
      requestKey: k()
    })
    expect(standalone.floor).toBeNull()
    expect(standalone.crmProject).toBeNull()
    // legacy item row is the one the CLI reads
    expect(h.items.get(onFloor.id)?.ownerBotId).toBe(mine.id)
    expect(h.items.get(onFloor.id)?.number).toBe(onFloor.number)
    // reassign
    await h.service.assignFloor(ravi, { instanceId: second.id, floorId: 'proj-1', requestKey: k() })
    const moved = await h.service.reassignIssue(ravi, {
      issueId: onFloor.id,
      toInstanceId: second.id,
      requestKey: k()
    })
    expect(moved.assignee.instanceId).toBe(second.id)
    expect(moved.creatorUserId).toBe('u-ravi')
    expect(moved.origin.instanceId).toBe(mine.id)
    expect(h.items.get(onFloor.id)?.ownerBotId).toBe(second.id)
    // participant
    const withPerson = await h.service.changeParticipant(
      ravi,
      { issueId: onFloor.id, participant: { kind: 'user', id: 'u-asha' }, requestKey: k() },
      true
    )
    expect(withPerson.participants.map((p) => p.name)).toEqual(['Asha'])
    expect(withPerson.assignee.instanceId).toBe(second.id)
    // Asha now sees that issue but not the standalone one
    expect(h.service.getIssue(asha, onFloor.id).title).toBe('Fix rounding')
    expect(() => h.service.getIssue(asha, standalone.id)).toThrowError(/not found/i)
  })

  it('filters, counts each issue once, and never counts unauthorized ones', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const a = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'A',
      requestKey: k()
    })
    const r = await h.service.createInstance(ravi, {
      templateId: tpl.id,
      name: 'R',
      requestKey: k()
    })
    await h.service.assignFloor(asha, { instanceId: a.id, floorId: 'proj-1', requestKey: k() })
    await h.service.assignFloor(ravi, { instanceId: r.id, floorId: 'proj-2', requestKey: k() })
    const i1 = await h.service.createIssue(asha, {
      title: 'one',
      floorId: 'proj-1',
      crmProjectId: 'crm-1',
      assigneeInstanceId: a.id,
      requestKey: k()
    })
    await h.service.createIssue(asha, { title: 'two', assigneeInstanceId: a.id, requestKey: k() })
    await h.service.createIssue(ravi, {
      title: 'three',
      floorId: 'proj-2',
      assigneeInstanceId: r.id,
      requestKey: k()
    })
    // add a participant to i1 twice and two instances: still one row
    await h.service.changeParticipant(
      asha,
      { issueId: i1.id, participant: { kind: 'user', id: 'u-ravi' }, requestKey: k() },
      true
    )
    await h.service.changeParticipant(
      asha,
      { issueId: i1.id, participant: { kind: 'instance', id: a.id }, requestKey: k() },
      true
    )
    await h.service.changeParticipant(
      asha,
      { issueId: i1.id, participant: { kind: 'user', id: 'u-ravi' }, requestKey: k() },
      true
    )
    expect(h.service.listIssues(asha, {}).total).toBe(2)
    expect(
      h.service
        .listIssues(ravi, {})
        .items.map((i) => i.title)
        .toSorted()
    ).toEqual(['one', 'three'])
    expect(h.service.listIssues(h.owner, {}).total).toBe(3)
    expect(
      h.service.listIssues(asha, { filter: { standalone: true } }).items.map((i) => i.title)
    ).toEqual(['two'])
    expect(
      h.service.listIssues(asha, { filter: { crmProjectId: 'crm-1' } }).items.map((i) => i.title)
    ).toEqual(['one'])
    expect(h.service.listIssues(asha, { filter: { floorId: 'proj-1' } }).total).toBe(1)
    expect(h.service.listIssues(h.owner, { filter: { creator: 'me' } }).total).toBe(0)
    expect(h.service.listIssues(h.owner, { filter: { creatorUserId: 'u-ravi' } }).total).toBe(1)
    expect(h.service.listIssues(h.owner, { filter: { templateId: tpl.id } }).total).toBe(3)
    expect(h.service.listIssues(h.owner, { filter: { assigneeInstanceId: r.id } }).total).toBe(1)
    expect(h.service.counts(ravi)).toMatchObject({ openIssues: 2, instances: 2, myInstances: 1 })
    expect(h.service.counts(h.owner).openIssues).toBe(3)
    // a different filter combination never leaks the unauthorized issue
    expect(
      h.service.listIssues(ravi, { filter: { creatorUserId: 'u-asha' } }).items.map((i) => i.title)
    ).toEqual(['one'])
    // retry returns the same issue, no duplicate item
    const key1 = k()
    const x = await h.service.createIssue(asha, {
      title: 'dupe',
      assigneeInstanceId: a.id,
      requestKey: key1
    })
    const y = await h.service.createIssue(asha, {
      title: 'dupe',
      assigneeInstanceId: a.id,
      requestKey: key1
    })
    expect(x.id).toBe(y.id)
    expect(h.service.listIssues(asha, { filter: { query: 'dupe' } }).total).toBe(1)
  })

  it("refuses writes on another user's issue and agent", async () => {
    const { h, asha, ravi, tpl } = await setup()
    const a = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'A',
      requestKey: k()
    })
    const issue = await h.service.createIssue(asha, {
      title: 'mine',
      assigneeInstanceId: a.id,
      requestKey: k()
    })
    await expect(
      h.service.createIssue(ravi, { title: 'x', assigneeInstanceId: a.id, requestKey: k() })
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      h.service.reassignIssue(ravi, { issueId: issue.id, toInstanceId: a.id, requestKey: k() })
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      h.service.renameInstance(ravi, { instanceId: a.id, name: 'hax', requestKey: k() })
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('legacy mapping', () => {
  it('maps bots, Home, and existing items once, without changing ids or duplicating', async () => {
    const h = harness()
    h.floors.set('proj-1', { id: 'proj-1', name: 'Billing' })
    h.bots.set('legacy-1', {
      id: 'legacy-1',
      name: 'Old bot',
      agent: 'claude',
      chatSessionId: 'home-old',
      projectId: 'proj-1',
      createdAt: 5,
      templateId: 'support'
    })
    h.bots.set('legacy-2', {
      id: 'legacy-2',
      name: 'Other bot',
      agent: 'codex',
      chatSessionId: null,
      createdAt: 6
    })
    h.items.add(
      {
        ownerBotId: 'legacy-1',
        chatId: 'home-old',
        source: { kind: 'home', title: null },
        title: 'Old issue',
        status: 'planned',
        links: []
      },
      { kind: 'bot', botId: 'legacy-1', chatId: 'home-old' }
    )
    const before = h.items.newestNumber()
    const first = h.service.mapLegacy(h.owner)
    expect(first.instancesMapped).toBe(2)
    expect(first.issuesMapped).toBe(1)
    const second = h.service.mapLegacy(h.owner)
    expect(second.instancesMapped).toBe(0)
    expect(second.issuesMapped).toBe(0)
    expect(h.items.newestNumber()).toBe(before)
    const list = h.service.listInstances(h.owner, {})
    expect(list.items.map((i) => i.id).toSorted()).toEqual(['legacy-1', 'legacy-2'])
    const one = list.items.find((i) => i.id === 'legacy-1')!
    expect(one.legacy).toBe(true)
    expect(one.homeChatId).toBe('home-old')
    expect(one.templateName).toBe('Support triage')
    expect(one.floorCount).toBe(1)
    const issues = h.service.listIssues(h.owner, {})
    expect(issues.total).toBe(1)
    expect(issues.items[0]!.assignee.instanceId).toBe('legacy-1')
    // the member sees nothing of it
    const ravi = h.user('u-ravi', 'Ravi')
    expect(h.service.listInstances(ravi, {}).total).toBe(0)
    expect(h.service.listIssues(ravi, {}).total).toBe(0)
    await expect(
      h.service.openFloorChat(h.owner, { instanceId: 'legacy-1', floorId: 'proj-1' })
    ).resolves.toMatchObject({ persisted: true, name: 'Billing' })
  })

  it('maps a bot created by the CLI after the first map, lazily', async () => {
    const h = harness()
    h.bots.set('cli-1', {
      id: 'cli-1',
      name: 'CLI bot',
      agent: 'claude',
      chatSessionId: 'home-c',
      createdAt: 1
    })
    expect(h.service.listInstances(h.owner, {}).total).toBe(1)
    h.bots.set('cli-2', {
      id: 'cli-2',
      name: 'CLI bot 2',
      agent: 'claude',
      chatSessionId: 'home-c2',
      createdAt: 2
    })
    expect(h.service.listInstances(h.owner, {}).total).toBe(2)
  })
})

describe('instance content in the object store', () => {
  it('stores a copy of the template version under scoped keys that survive a cache purge', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    const base = `users/u-asha/instances/${inst.id}`
    expect(h.store.getText(`${base}/instructions.md`)).toBe(CONTENT.instructions)
    expect(h.store.getText(`${base}/context.md`)).toBe(CONTENT.context)
    const manifest = JSON.parse(h.store.getText(`${base}/manifest.json`)!)
    expect(manifest).toMatchObject({
      templateId: tpl.id,
      templateVersion: 1,
      skills: ['pr-review-checklist'],
      tools: ['github'],
      memory: 'own'
    })
    // the template moving on does not change the instance's copy
    await h.service.addTemplateVersion(asha, {
      templateId: tpl.id,
      baseVersion: 1,
      content: { ...CONTENT, instructions: 'v2' },
      requestKey: k()
    })
    expect(h.store.getText(`${base}/instructions.md`)).toBe(CONTENT.instructions)
    h.store.purgeCache()
    expect(h.store.getText(`${base}/manifest.json`)).toBeTruthy()
    expect(h.store.list(`users/u-asha/instances/${inst.id}`)).toEqual([
      `${base}/context.md`,
      `${base}/instructions.md`,
      `${base}/manifest.json`
    ])
  })
})

describe('members: grants, chats and revocation', () => {
  it('a member uses only granted Floors', async () => {
    const h = harness()
    h.floors.set('proj-1', { id: 'proj-1', name: 'Billing' })
    h.floors.set('proj-2', { id: 'proj-2', name: 'Payroll' })
    const asha = h.user('u-asha', 'Asha')
    h.service.setFloorGrants(h.owner, { userId: 'u-asha', floorIds: ['proj-1'] })
    const tpl = await h.service.createTemplate(asha, {
      name: 'T',
      content: CONTENT,
      requestKey: k()
    })
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    await expect(
      h.service.assignFloor(asha, { instanceId: inst.id, floorId: 'proj-2', requestKey: k() })
    ).rejects.toMatchObject({ code: 'not_found' })
    const link = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    h.service.setFloorGrants(h.owner, { userId: 'u-asha', floorIds: [] })
    await expect(
      h.service.openFloorChat(asha, { instanceId: inst.id, floorId: 'proj-1' })
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(h.service.chatView(asha, { chatId: link.chat!.chatId })).rejects.toMatchObject({
      code: 'not_found'
    })
    expect(() =>
      h.service.setFloorGrants(asha, { userId: 'u-asha', floorIds: ['*'] })
    ).toThrowError(/owner/i)
  })

  it('reads and writes only authorized chats, and nothing after unlink', async () => {
    const { h, asha, ravi, tpl } = await setup()
    const a = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    const r = await h.service.createInstance(ravi, { templateId: tpl.id, requestKey: k() })
    const la = await h.service.assignFloor(asha, {
      instanceId: a.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    const lr = await h.service.assignFloor(ravi, {
      instanceId: r.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    await h.service.sendChat(ravi, { chatId: lr.chat!.chatId, text: 'hello', requestKey: k() })
    const view = await h.service.chatView(ravi, { chatId: lr.chat!.chatId })
    expect(view.messages.map((m) => m.text)).toEqual(['hello'])
    expect(view.name).toBe('Billing')
    // never the other person's chat, by read or by write
    await expect(h.service.chatView(ravi, { chatId: la.chat!.chatId })).rejects.toMatchObject({
      code: 'not_found'
    })
    await expect(
      h.service.sendChat(ravi, { chatId: la.chat!.chatId, text: 'x', requestKey: k() })
    ).rejects.toMatchObject({ code: 'not_found' })
    expect(h.sent.every((m) => m.chatId === lr.chat!.chatId)).toBe(true)
    // the owner may read any
    expect((await h.service.chatView(h.owner, { chatId: la.chat!.chatId })).instanceId).toBe(a.id)
    // a retried send with the same key is one message
    const key1 = k()
    await h.service.sendChat(ravi, { chatId: lr.chat!.chatId, text: 'once', requestKey: key1 })
    await h.service.sendChat(ravi, { chatId: lr.chat!.chatId, text: 'once', requestKey: key1 })
    expect(h.sent.filter((m) => m.text === 'once')).toHaveLength(1)
    // unlinking cuts the chat off
    await h.service.unassignFloor(ravi, { instanceId: r.id, floorId: 'proj-1', requestKey: k() })
    await expect(h.service.chatView(ravi, { chatId: lr.chat!.chatId })).rejects.toMatchObject({
      code: 'not_found'
    })
  })

  it('a revoked device stays restricted and acts as nobody until the owner provisions it again', () => {
    const h = harness()
    h.service.provisionDevice({ deviceId: 'd1', userId: 'u-x', displayName: 'X' })
    expect(h.service.deviceRole('d1')).toBe('member')
    expect(h.service.actorOfDevice('d1')?.userId).toBe('u-x')
    expect(h.service.unbindDevice(h.owner, 'd1')).toEqual({ unbound: true })
    expect(h.service.deviceRole('d1')).toBe('revoked')
    expect(h.service.actorOfDevice('d1')).toBeNull()
    expect(h.service.deviceRole('never-seen')).toBeNull()
    // locally revoking a device nobody bound still tombstones it
    expect(h.service.revokeDeviceLocal('d2')).toBe(true)
    expect(h.service.deviceRole('d2')).toBe('revoked')
    h.service.provisionDevice({ deviceId: 'd1', userId: 'u-x', displayName: 'X' })
    expect(h.service.deviceRole('d1')).toBe('member')
    // a member cannot unbind anyone
    expect(() => h.service.unbindDevice(h.service.actorOf('u-x')!, 'd1')).toThrowError(/owner/i)
  })
})

describe('instance creation races', () => {
  it("a list by another caller while a bot is being created never makes it the owner's legacy instance", async () => {
    const { h, asha, ravi, tpl } = await setup()
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    h.createDelay.beforeCreate = async () => {
      entered.resolve()
      await release.promise
    }
    const creating = h.service.createInstance(ravi, {
      templateId: tpl.id,
      name: 'Ravi racer',
      requestKey: k()
    })
    await entered.promise
    // the owner lists (and so maps lazily) while the bot exists but its Agents row does not yet
    h.bots.set('bot-early', {
      id: 'bot-early',
      name: 'Early',
      agent: 'claude',
      chatSessionId: null,
      createdAt: 1
    })
    h.service.listInstances(h.owner, {})
    release.resolve()
    const made = await creating
    expect(made.ownerName).toBe('Ravi')
    expect(h.service.getInstance(ravi, made.id).creatorUserId).toBe('u-ravi')
    expect(() => h.service.getInstance(asha, made.id)).toThrowError(/not found/i)
    // and the bot made outside Agents is mapped on the next list, to the owner
    expect(
      h.service.listInstances(h.owner, {}).items.some((i) => i.id === 'bot-early' && i.legacy)
    ).toBe(true)
  })
})

describe('deleted bots', () => {
  it('hides the instance of a deleted bot and never treats an empty bot list as deletion', async () => {
    const { h, asha, tpl } = await setup()
    const keep = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'Keep',
      requestKey: k()
    })
    const drop = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'Drop',
      requestKey: k()
    })
    expect(h.service.listInstances(asha, {}).total).toBe(2)
    h.bots.delete(drop.id)
    expect(h.service.listInstances(asha, {}).items.map((i) => i.id)).toEqual([keep.id])
    expect(() => h.service.getInstance(asha, drop.id)).toThrowError(/not found/i)
    const saved = new Map(h.bots)
    h.bots.clear()
    expect(h.service.listInstances(asha, {}).total).toBe(1)
    for (const [id, bot] of saved) {
      h.bots.set(id, bot)
    }
    expect(h.service.listInstances(asha, {}).total).toBe(1)
  })
})

describe('restart and object store', () => {
  it('keeps everything across a restart and survives deleting the disposable cache', async () => {
    const { h, asha, tpl } = await setup()
    const inst = await h.service.createInstance(asha, {
      templateId: tpl.id,
      name: 'Keep',
      requestKey: k()
    })
    const link = await h.service.assignFloor(asha, {
      instanceId: inst.id,
      floorId: 'proj-1',
      requestKey: k()
    })
    expect(h.store.getText(`templates/${tpl.id}/1/instructions.md`)).toBe(CONTENT.instructions)
    const removed = h.store.purgeCache()
    expect(removed).toBeGreaterThan(0)
    expect(h.store.getText(`templates/${tpl.id}/1/instructions.md`)).toBe(CONTENT.instructions)
    const restarted = h.reopen()
    open.push(restarted)
    const again = restarted.service.actorOf('u-asha')!
    expect(restarted.service.getInstance(again, inst.id).name).toBe('Keep')
    expect(restarted.service.getTemplate(again, tpl.id).content.instructions).toBe(
      CONTENT.instructions
    )
    expect(
      restarted.service.listFloorsForInstance(again, { instanceId: inst.id }).items[0]!.chat?.chatId
    ).toBe(link.chat?.chatId)
  })

  it('rejects keys that leave the scope and refuses to purge a folder that is not a cache', async () => {
    const { h } = await setup()
    for (const bad of [
      '../x',
      'templates/../../x',
      '/etc/passwd',
      'templates\\x',
      'other/x',
      'templates'
    ]) {
      expect(() => h.store.put(bad, 'x')).toThrowError()
    }
  })
})
