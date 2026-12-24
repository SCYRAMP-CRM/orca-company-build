import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'

const open: Harness[] = []
afterEach(() => {
  for (const h of open.splice(0).toReversed()) {
    h.dispose()
  }
})
let key = 0
const k = () => `x-${++key}`

async function setup(content: AgentTemplateContent = CONTENT) {
  const h = makeHarness()
  open.push(h)
  const asha = h.user('u-asha', 'Asha') // a member, no capability grants
  const tpl = await h.service.createTemplate(h.owner, {
    name: 'Reviewer',
    content,
    requestKey: k()
  })
  await h.service.setTemplateAccess(h.owner, {
    templateId: tpl.id,
    access: [{ subject: 'org', level: 'use' }],
    requestKey: k()
  })
  return { h, asha, tpl }
}
const soulOf = (h: Harness, id: string) => readFileSync(join(h.home(id), 'SOUL.md'), 'utf8')

describe('legacy bots are never touched', () => {
  it('a bot made before Agents (even from a built-in template) keeps its own files, tools and settings', async () => {
    const h = makeHarness()
    open.push(h)
    h.bots.set('legacy-1', {
      id: 'legacy-1',
      name: 'Old',
      agent: 'claude',
      chatSessionId: 'home-old',
      createdAt: 1,
      templateId: 'support'
    })
    mkdirSync(h.home('legacy-1'), { recursive: true })
    writeFileSync(join(h.home('legacy-1'), 'SOUL.md'), 'Legacy soul, untouched.\n')
    h.floors.set('f1', { id: 'f1', name: 'Billing' })
    const listed = h.service.listInstances(h.owner, {})
    expect(listed.items[0]).toMatchObject({ id: 'legacy-1', legacy: true, execution: null })
    await h.service.assignFloor(h.owner, { instanceId: 'legacy-1', floorId: 'f1', requestKey: k() })
    const chat = h.service.listFloorsForInstance(h.owner, { instanceId: 'legacy-1' }).items[0]!
      .chat!
    await h.service.sendChat(h.owner, { chatId: chat.chatId, text: 'hi', requestKey: k() })
    expect(readFileSync(join(h.home('legacy-1'), 'SOUL.md'), 'utf8')).toBe(
      'Legacy soul, untouched.\n'
    )
    expect(h.botSettings.has('legacy-1')).toBe(false)
    expect(h.toolLists.size).toBe(0)
  })
})

describe('template to instance: what really runs', () => {
  it('applies the pinned version, and the owner gets the skills and tools the template permits', async () => {
    const { h, tpl } = await setup()
    h.service.putCapability(h.owner, {
      kind: 'tool',
      id: 'github',
      name: 'github-mcp',
      url: 'https://mcp.example.test/gh'
    })
    const inst = await h.service.createInstance(h.owner, {
      templateId: tpl.id,
      name: 'Owner reviewer',
      requestKey: k()
    })
    const soul = soulOf(h, inst.id)
    expect(soul).toContain('Review pull requests carefully.')
    expect(soul).toContain('Team prefers small PRs.')
    expect(soul).toContain('version 1')
    expect(
      readFileSync(join(h.home(inst.id), 'skills', 'pr-review-checklist', 'SKILL.md'), 'utf8')
    ).toContain('Built-in text')
    expect(h.toolLists.get(h.home(inst.id))).toEqual([
      { name: 'github-mcp', url: 'https://mcp.example.test/gh' }
    ])
    expect(inst.execution).toMatchObject({
      state: 'applied',
      templateVersion: 1,
      skills: ['pr-review-checklist'],
      tools: ['github'],
      memory: 'own',
      denied: []
    })
    expect(h.botSettings.get(inst.id)).toMatchObject({ hostMcp: false, firstRunEnded: true })
  })

  it("a member gets the intersection: nothing the owner has not granted, and never the host owner's tools", async () => {
    const { h, asha, tpl } = await setup()
    h.service.putCapability(h.owner, {
      kind: 'tool',
      id: 'github',
      name: 'github-mcp',
      url: 'https://mcp.example.test/gh'
    })
    const inst = await h.service.createInstance(asha, { templateId: tpl.id, requestKey: k() })
    expect(inst.execution?.skills).toEqual([])
    expect(inst.execution?.tools).toEqual([])
    expect(inst.execution?.denied).toEqual([
      { kind: 'skill', ref: 'pr-review-checklist', reason: 'not_authorized' },
      { kind: 'tool', ref: 'github', reason: 'not_authorized' }
    ])
    expect(inst.execution?.limitations.join(' ')).toMatch(/not authorized|not apply/i)
    expect(existsSync(join(h.home(inst.id), 'skills', 'pr-review-checklist'))).toBe(false)
    expect(h.toolLists.get(h.home(inst.id))).toEqual([])
    expect(soulOf(h, inst.id)).toContain('Skills in force: none.')
    expect(h.botSettings.get(inst.id)?.hostMcp).toBe(false)
    // the owner grants the skill: it is in force at once, the tool stays out
    await h.service.setCapabilityGrants(h.owner, {
      userId: 'u-asha',
      kind: 'skill',
      refs: ['pr-review-checklist']
    })
    expect(existsSync(join(h.home(inst.id), 'skills', 'pr-review-checklist', 'SKILL.md'))).toBe(
      true
    )
    expect(h.service.instanceExecution(asha, inst.id)).toMatchObject({
      skills: ['pr-review-checklist'],
      tools: []
    })
    // and withdrawing it removes it again
    await h.service.setCapabilityGrants(h.owner, { userId: 'u-asha', kind: 'skill', refs: [] })
    expect(existsSync(join(h.home(inst.id), 'skills', 'pr-review-checklist'))).toBe(false)
    await expect(
      h.service.setCapabilityGrants(asha, { userId: 'u-asha', kind: 'tool', refs: ['*'] })
    ).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('two instances of one template stay on their own versions, and upgrade moves one', async () => {
    const { h, tpl } = await setup()
    const a = await h.service.createInstance(h.owner, {
      templateId: tpl.id,
      name: 'A',
      requestKey: k()
    })
    await h.service.addTemplateVersion(h.owner, {
      templateId: tpl.id,
      baseVersion: 1,
      content: { ...CONTENT, instructions: 'Second version rules.', skills: [], memory: 'none' },
      requestKey: k()
    })
    const b = await h.service.createInstance(h.owner, {
      templateId: tpl.id,
      name: 'B',
      requestKey: k()
    })
    expect(h.service.getInstance(h.owner, a.id).templateVersion).toBe(1)
    expect(b.templateVersion).toBe(2)
    expect(soulOf(h, a.id)).toContain('Review pull requests carefully.')
    expect(soulOf(h, a.id)).not.toContain('Second version rules.')
    expect(soulOf(h, b.id)).toContain('Second version rules.')
    expect(b.execution).toMatchObject({ templateVersion: 2, memory: 'none', skills: [] })
    expect(h.botSettings.get(b.id)?.tidyUp).toBe(false)
    expect(h.botSettings.get(a.id)?.tidyUp).toBe(true)
    // the owner's own SOUL text outside the block survives an upgrade
    writeFileSync(
      join(h.home(a.id), 'SOUL.md'),
      `My own notes.\n\n${soulOf(h, a.id)}\nMore of mine.\n`
    )
    const up = await h.service.upgradeInstance(h.owner, { instanceId: a.id, requestKey: k() })
    expect(up).toMatchObject({ state: 'applied', templateVersion: 2 })
    const upgraded = soulOf(h, a.id)
    expect(upgraded).toContain('My own notes.')
    expect(upgraded).toContain('More of mine.')
    expect(upgraded).toContain('Second version rules.')
    expect(upgraded).not.toContain('Review pull requests carefully.')
    expect((upgraded.match(/orca-agents:begin/g) ?? []).length).toBe(1)
  })

  it('denies what it cannot enforce and shows the limitation', async () => {
    const { h, tpl } = await setup({
      ...CONTENT,
      memory: 'shared-floor' as const,
      skills: ['nope'],
      tools: ['missing']
    })
    const inst = await h.service.createInstance(h.owner, { templateId: tpl.id, requestKey: k() })
    expect(inst.execution?.memory).toBe('none')
    expect(inst.execution?.denied).toEqual(
      expect.arrayContaining([
        { kind: 'skill', ref: 'nope', reason: 'not_defined' },
        { kind: 'tool', ref: 'missing', reason: 'not_defined' },
        { kind: 'memory', ref: 'shared-floor', reason: 'unsupported' }
      ])
    )
    expect(inst.execution?.limitations.join(' ')).toMatch(/Shared Floor memory is not supported/)
    // a tool with a credential in its URL is refused outright
    expect(() =>
      h.service.putCapability(h.owner, {
        kind: 'tool',
        id: 'bad',
        name: 'bad',
        url: 'https://user:pw@x.test/mcp'
      })
    ).toThrowError(/credentials/)
  })

  it('fails closed: a failed apply is shown, blocks the chat, and recovers on the next try', async () => {
    const { h, tpl } = await setup()
    h.boundary.fail = true
    const inst = await h.service.createInstance(h.owner, { templateId: tpl.id, requestKey: k() })
    expect(inst.execution?.state).toBe('failed')
    h.floors.set('f1', { id: 'f1', name: 'Billing' })
    // An assignment is only a link now; opening the chat is what needs the template in force, and it is blocked.
    const ok = await h.service.assignFloor(h.owner, {
      instanceId: inst.id,
      floorId: 'f1',
      requestKey: k()
    })
    await expect(
      h.service.openFloorChat(h.owner, { instanceId: inst.id, floorId: 'f1' })
    ).rejects.toMatchObject({ code: 'unavailable' })
    h.boundary.fail = false
    await h.service.openFloorChat(h.owner, { instanceId: inst.id, floorId: 'f1' })
    expect(h.service.getInstance(h.owner, inst.id).execution?.state).toBe('applied')
    h.boundary.fail = true
    await h.service.addTemplateVersion(h.owner, {
      templateId: tpl.id,
      baseVersion: 1,
      content: CONTENT,
      requestKey: k()
    })
    await h.service.upgradeInstance(h.owner, { instanceId: inst.id, requestKey: k() })
    await expect(
      h.service.sendChat(h.owner, { chatId: ok.chat!.chatId, text: 'hi', requestKey: k() })
    ).rejects.toMatchObject({ code: 'unavailable' })
    expect(h.sent).toHaveLength(0)
  })

  it('survives a restart and deleting the disposable cache', async () => {
    const { h, tpl } = await setup()
    h.service.putCapability(h.owner, {
      kind: 'skill',
      id: 'house-style',
      text: '# House style\nUse short words.'
    })
    expect(
      h.service.putCapability(h.owner, {
        kind: 'skill',
        id: 'house-style',
        text: '# House style v2'
      }).version
    ).toBe(2)
    await h.service.addTemplateVersion(h.owner, {
      templateId: tpl.id,
      baseVersion: 1,
      content: { ...CONTENT, skills: ['house-style'] },
      requestKey: k()
    })
    const inst = await h.service.createInstance(h.owner, { templateId: tpl.id, requestKey: k() })
    expect(inst.execution?.skills).toEqual(['house-style'])
    expect(h.store.getText('skills/house-style/2/SKILL.md')).toBe('# House style v2')
    h.store.purgeCache()
    const next = h.reopen()
    open.push(next)
    const view = next.service.instanceExecution(next.owner, inst.id)
    expect(view).toMatchObject({ state: 'applied', skills: ['house-style'] })
    expect(next.store.getText('skills/house-style/2/SKILL.md')).toBe('# House style v2')
    expect(next.service.listCapabilities().capabilities.map((c) => c.id)).toEqual(
      expect.arrayContaining(['house-style', 'pr-review-checklist'])
    )
    mkdirSync(next.home(inst.id), { recursive: true })
  })
})
