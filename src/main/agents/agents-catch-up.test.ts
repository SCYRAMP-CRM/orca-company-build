import { afterEach, expect, it } from 'vitest'
import { makeHarness, type Harness } from './agents-test-harness'

const open: Harness[] = []
afterEach(() => {
  for (const h of open.splice(0)) {
    h.dispose()
  }
})

it('registers a new bot when a screen opens but lists no task until asked', () => {
  const h = makeHarness()
  open.push(h)
  h.bots.set('legacy-1', {
    id: 'legacy-1',
    name: 'Helper',
    agent: 'claude',
    chatSessionId: 'home-old',
    createdAt: 5
  })
  h.items.add(
    {
      ownerBotId: 'legacy-1',
      chatId: 'home-old',
      source: { kind: 'home', title: null },
      title: 'Private task',
      status: 'planned',
      links: []
    },
    { kind: 'bot', botId: 'legacy-1', chatId: 'home-old' }
  )
  // The reads that run the catch-up, starting with the one the Create Floor form makes.
  expect(h.service.getInstance(h.owner, 'legacy-1').id).toBe('legacy-1')
  h.service.listTemplates(h.owner, {})
  h.service.listInstances(h.owner, {})
  h.service.search(h.owner, { query: 'Helper' })
  expect(h.service.counts(h.owner)).toMatchObject({ instances: 1, openIssues: 0 })
  expect(h.service.listIssues(h.owner, {}).total).toBe(0)
  expect(h.service.listInstances(h.owner, {}).total).toBe(1)
  expect(h.service.mapLegacy(h.owner).issuesMapped).toBe(1)
  expect(h.service.listIssues(h.owner, {}).total).toBe(1)
})
