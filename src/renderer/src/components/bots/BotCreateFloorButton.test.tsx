// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../../shared/bots/bot.test-fixture'
import { BotCreateFloorButton } from './BotCreateFloorButton'
import { orderedChatRows } from './OrderedAgentChats'

const rig = vi.hoisted(() => ({
  call: vi.fn(),
  focus: vi.fn(),
  workspaces: vi.fn(),
  upsert: vi.fn()
}))
vi.mock('@/lib/bot-hosts', () => ({ callBotRpc: rig.call, botTarget: () => ({ kind: 'local' }) }))
vi.mock('@/lib/bot-catalog', () => ({ refreshBotHost: async () => {} }))
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ fetchFolderWorkspaces: rig.workspaces }) }
}))
vi.mock('@/components/sidebar/project-admission/completion/add-repo-store-upsert', () => ({
  upsertAddedRepoWithFloorHostSetup: rig.upsert
}))
vi.mock('./bot-floor-chat-open', () => ({ openBotChatTabIn: rig.focus }))
vi.mock('./BotSidebarChatGroup', () => ({ sidebarChatTitle: () => '' }))
const bot = makeTestBot({ id: 'agent1', name: 'Aster', hostId: 'local' })
const request = (method: string) => rig.call.mock.calls.filter((row) => row[1] === method)
let failOnce = false
let denied = false
let existing = false
beforeEach(() => {
  vi.clearAllMocks()
  failOnce = false
  denied = false
  existing = false
  rig.focus.mockResolvedValue(true)
  rig.call.mockImplementation(async (_bot: unknown, method: string) => {
    switch (method) {
      case 'repo.defaultCreateParent':
        return { parentPath: '/workspace' }
      case 'agents.whoami':
        return { role: denied ? 'member' : 'owner', userId: 'owner', organizationId: 'org' }
      case 'agents.instances.get':
        return { id: 'agent1' }
      case 'repo.list':
        return { repos: existing ? [{ id: 'repo1' }] : [] }
      case 'repo.create':
        return { repo: { id: 'repo1' } }
      case 'project.list':
        return {
          projects: [
            { id: 'floor1', sourceRepoIds: ['repo1'] },
            { id: 'other', isStandalone: true, sourceRepoIds: ['repo1'] }
          ]
        }
      case 'agents.floors.assign':
        if (failOnce) {
          failOnce = false
          throw new Error('Disconnected')
        }
        return {
          instanceId: 'agent1',
          floorId: 'floor1',
          state: 'linked',
          chat: { chatId: 'lead' }
        }
      case 'agents.chat.open':
        return {
          instanceId: 'agent1',
          floorId: 'floor1',
          role: 'lead',
          main: true,
          chatId: 'lead',
          workspaceId: 'folder:billing'
        }
      default:
        throw new Error(method)
    }
  })
})
afterEach(cleanup)

async function form() {
  render(<BotCreateFloorButton bot={bot} />)
  fireEvent.click(screen.getByRole('button', { name: 'Create New Floor' }))
  const dialog = within(await screen.findByRole('dialog'))
  await dialog.findByDisplayValue('/workspace')
  fireEvent.change(dialog.getByLabelText('Floor name'), { target: { value: 'Billing' } })
  return dialog
}
it('uses the selected agent and mapped Floor, retrying the link without creating a second folder', async () => {
  failOnce = true
  const d = await form()
  const create = d.getByRole('button', { name: 'Create New Floor' })
  fireEvent.click(create)
  fireEvent.click(create)
  const retry = await d.findByRole('button', { name: 'Retry' })
  expect(request('repo.create')).toHaveLength(1)
  fireEvent.click(retry)
  await vi.waitFor(() => expect(rig.focus).toHaveBeenCalledWith(bot, 'lead', 'billing'))
  expect(request('repo.create')).toHaveLength(1)
  const assigned = request('agents.floors.assign')
  expect(assigned).toHaveLength(2)
  expect(assigned[0]?.[2]).toEqual(assigned[1]?.[2])
  expect(assigned[0]?.[2]).toMatchObject({ instanceId: bot.id, floorId: 'floor1' })
  expect(rig.call.mock.calls.every(([target]) => target === bot)).toBe(true)
})
it('cancel and path separators never create a folder', async () => {
  const d = await form()
  fireEvent.change(d.getByLabelText('Floor name'), { target: { value: '../outside' } })
  expect(d.getByRole('button', { name: 'Create New Floor' }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(d.getByRole('button', { name: 'Cancel' }))
  expect(request('repo.create')).toHaveLength(0)
})
it('does not create when permissions changed', async () => {
  denied = true
  const d = await form()
  fireEvent.click(d.getByRole('button', { name: 'Create New Floor' }))
  await d.findByRole('alert')
  expect(request('repo.create')).toHaveLength(0)
})
it('does not silently attach an existing folder', async () => {
  existing = true
  const d = await form()
  fireEvent.click(d.getByRole('button', { name: 'Create New Floor' }))
  await d.findByRole('alert')
  expect(request('agents.floors.assign')).toHaveLength(0)
})
it('keeps the saved order in the current chat group and ignores retired or foreign chats', () => {
  const rows = ['main', 'second', 'new'].map((id) => ({ id, name: id, content: null }))
  expect(orderedChatRows(rows, ['other', 'second', 'second', 'main']).map((row) => row.id)).toEqual(
    ['second', 'main', 'new']
  )
  expect(rows.map((row) => row.id)).toEqual(['main', 'second', 'new'])
})
