import { beforeEach, expect, it, vi } from 'vitest'
import {
  closeIssuesPanel,
  issuesPanelShown,
  readIssuesPanel
} from '@/components/bots/items/issues-panel-state'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { sidebarShortcutHandlers } from './sidebar-shortcut-handlers'

// The one workspace with a bot: its Alt+L is the bot's own Home list.
vi.mock('@/lib/bot-catalog', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readBots: () => [{ id: 'b1', folderWorkspaceId: 'bot-home', hostId: 'local' }]
}))

function press(action: string): void {
  const handlers = sidebarShortcutHandlers(
    (_id, run) => {
      run()
      return true
    },
    'terminal',
    () => useAppStore.getState().toggleRightSidebar()
  )
  handlers.find(([id]) => id === action)![1]()
}
/** Ctrl+L and Alt+T. */
const ordinary = (): void => press('sidebar.right.toggle')
const altL = (): void => press('sidebar.issues.chat')
const altG = (): void => press('sidebar.issues.all')

/** What the right sidebar is showing. */
function showing(): 'closed' | 'ordinary' | 'floor' | 'all' | 'lead' {
  const app = useAppStore.getState()
  if (!app.rightSidebarOpen) {
    return 'closed'
  }
  const panel = readIssuesPanel()
  if (!panel.scope || !issuesPanelShown(panel, app)) {
    return 'ordinary'
  }
  return panel.scope.kind
}

const inFloorChat = (on: boolean): void => {
  useAppStore.setState({
    activeWorktreeId: on ? 'w1' : null,
    repos: [{ id: 'r1', displayName: 'Floor one' }] as unknown as AppState['repos'],
    worktreesByRepo: { r1: [{ id: 'w1', repoId: 'r1' }] } as unknown as AppState['worktreesByRepo']
  })
}

beforeEach(() => {
  closeIssuesPanel()
  useAppStore.setState({ activeView: 'terminal', rightSidebarOpen: true })
  inFloorChat(false)
})

it('keeps Ctrl+L and Alt+T the ordinary sidebar, even in a chat that has issues', () => {
  inFloorChat(true)
  ordinary()
  expect(showing()).toBe('closed')
  ordinary()
  expect(showing()).toBe('ordinary')
})

it('switches from either panel to the ordinary sidebar, then closes it', () => {
  inFloorChat(true)
  for (const open of [altG, altL]) {
    open()
    ordinary()
    expect(showing()).toBe('ordinary')
    ordinary()
    expect(showing()).toBe('closed')
    ordinary()
    expect(showing()).toBe('ordinary')
  }
})

it('opens a Floor chat’s issues on Alt+L and closes them on the next', () => {
  inFloorChat(true)
  useAppStore.setState({ rightSidebarOpen: false })
  altL()
  expect(showing()).toBe('floor')
  altL()
  expect(showing()).toBe('closed')
})

it('leaves the sidebar alone on Alt+L where the chat has no issues of its own', () => {
  altL()
  expect(showing()).toBe('ordinary')
})

it('opens every bot’s issues on Alt+G from any chat, and closes it on the next', () => {
  for (const floor of [false, true]) {
    useAppStore.setState({ rightSidebarOpen: false })
    inFloorChat(floor)
    altG()
    expect(showing()).toBe('all')
    altG()
    expect(showing()).toBe('closed')
  }
})

it('opens a bot chat’s Home list on Alt+L, and closes the sidebar on the next', () => {
  useAppStore.setState({
    activeWorktreeId: 'folder:bot-home',
    rightSidebarOpen: false,
    rightSidebarTab: 'explorer'
  })
  altL()
  expect(showing()).toBe('ordinary')
  expect(useAppStore.getState().rightSidebarTab).toBe('bot-activity')
  altL()
  expect(showing()).toBe('closed')
})
