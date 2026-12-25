// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { OtherComputerChat } from '../../../../../shared/chat-names/other-computer-chats'
import type { OtherComputerChatsModel } from './use-other-computer-chats'

const model: { current: OtherComputerChatsModel } = {
  current: { ready: true, connected: true, chats: [], computers: [], saveAddress: vi.fn() }
}
vi.mock('./use-other-computer-chats', () => ({ useOtherComputerChats: () => model.current }))
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => true }))

vi.mock('@/store/index', async () => {
  const { useState } = await import('react')
  const folded = new Set<string>()
  return {
    useAppStore: (select: (state: unknown) => unknown) => {
      const [, redraw] = useState(0)
      return select({
        collapsedGroups: folded,
        toggleCollapsedGroup: (key: string) => {
          folded[folded.has(key) ? 'delete' : 'add'](key)
          redraw((count) => count + 1)
        }
      })
    }
  }
})

import { RemoteAgents } from './RemoteAgents'

const chat = (chatId: string, floorName: string, agent: string): OtherComputerChat => ({
  key: `lap:${chatId}`,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: agent,
  projectName: floorName,
  deviceId: 'lap',
  computerName: 'LAPTOP',
  lastActiveAt: null,
  state: 'offline',
  address: null
})

afterEach(cleanup)

it('lists each agent of the other computer with its chats, and nothing of its Floors', () => {
  model.current = {
    ...model.current,
    chats: [chat('1', 'Bots', 'Helper'), chat('2', 'App', 'ws'), chat('3', 'Bots', 'Helper')]
  }
  render(<RemoteAgents />)
  const agent = document.querySelector('[data-remote-agent="Helper"]')
  expect(agent?.querySelectorAll('[data-other-computer-chat]')).toHaveLength(2)
  expect(agent?.textContent).toContain('LAPTOP')
  expect(screen.queryByText('Chat 2')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Helper' }))
  expect(document.querySelector('[data-other-computer-chat]')).toBeNull()
})

it('follows the agent search', () => {
  model.current = { ...model.current, chats: [chat('1', 'Bots', 'Helper')] }
  expect(render(<RemoteAgents directoryTerm="nobody" />).container.innerHTML).toBe('')
})
