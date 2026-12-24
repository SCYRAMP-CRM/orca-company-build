// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AiVaultSession } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { FloorChatsRow } from '../../../../../shared/sidebar-list/row-types'

const repo = { id: 'a', displayName: 'Payroll', path: '/repo' }
const workspace = {
  id: 'one',
  repoId: 'a',
  path: '/repo',
  displayName: 'main',
  isMainWorktree: true
}
const chatTab = {
  id: 'tab-1',
  contentType: 'agent-session',
  entityId: 'session-open',
  agentSessionAgent: 'claude',
  label: 'Open plan'
}
const store = {
  unifiedTabsByWorktree: { one: [chatTab] },
  tabsByWorktree: { one: [] },
  settings: {},
  projects: [],
  projectGroups: [],
  repos: [repo]
}

const activate = vi.fn()
const resume = vi.fn()
const listSessions = vi.fn()

vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof store) => unknown) => select(store)
}))
vi.mock('@/store/repos/use-repository-catalog', () => ({ useRepos: () => store.repos }))
vi.mock('@/store/slices/worktrees/listing/use-worktree-catalog', () => ({
  useAllWorktrees: () => [workspace]
}))
vi.mock('@/store/workspaces/catalog/workspace-record-fields', () => ({
  selectFolderWorkspaces: () => [],
  selectWorktreesByRepo: () => ({ a: [workspace] })
}))
vi.mock('@/components/sidebar/other-computers/chat-names-store', () => ({
  useThisComputerName: () => 'Office PC'
}))
vi.mock('@/components/sidebar/workspace-card/activity/useWorktreeAgentRows', () => ({
  useWorktreeAgentRows: () => []
}))
vi.mock('@/components/sidebar/workspace-card/activity/use-worktree-agent-activation', () => ({
  useWorktreeAgentActivation: () => activate
}))
vi.mock('@/runtime/native-chat/naming/structured-chat-name-observation', () => ({
  useStructuredChatTabNames: () => new Map()
}))
vi.mock('@/lib/agent-session/resume/history/ai-vault-resume-target', () => ({
  getAiVaultResumeWorkspaceExecutionHostId: () => 'local'
}))
vi.mock('@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-resume-catalogs', () => ({
  useAiVaultResumeCatalogs: () => undefined
}))
vi.mock(
  '@/components/right-sidebar/ai-vault/session-actions/ai-vault-original-pane-actions',
  () => ({
    useAiVaultOriginalPaneActions: () => ({
      isStructuredSessionOpen: (s: AiVaultSession) => s.sessionId === 'session-open',
      getOriginalPaneTarget: () => null
    })
  })
)
vi.mock(
  '@/components/right-sidebar/ai-vault/session-actions/use-ai-vault-panel-session-resume',
  () => ({
    useAiVaultPanelSessionResume: () => ({
      getSessionWorktreeInfo: (s: AiVaultSession) =>
        s.cwd === '/repo' ? { worktreeId: 'one', label: 'main' } : null,
      getSessionResumeState: () => ({ blocked: false, worktreeId: 'one' })
    })
  })
)
vi.mock(
  '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-launch-actions',
  () => ({ useAiVaultSessionLaunchActions: () => ({ handleResume: resume }) })
)
vi.mock(
  '@/components/right-sidebar/ai-vault/session-list/use-ai-vault-session-display-title',
  () => ({ useAiVaultSessionDisplayTitle: (s: AiVaultSession) => ({ title: s.title }) })
)

import { FloorChatsBlock } from './FloorChatsBlock'
import { useFloorChatsStore } from './floor-chats-store'

const saved = (sessionId: string, title: string, cwd = '/repo'): AiVaultSession =>
  ({
    id: sessionId,
    sessionId,
    executionHostId: 'local',
    agent: 'claude',
    title,
    cwd,
    subagent: null,
    messageCount: 2,
    previewMessages: [],
    updatedAt: '2026-12-20T00:00:00Z',
    modifiedAt: '2026-12-20T00:00:00Z'
  }) as unknown as AiVaultSession

const row = { type: 'floor-chats', key: 'floor-chats:a', repo } as unknown as FloorChatsRow

beforeEach(() => {
  useFloorChatsStore.setState({ earlierOpen: new Set() })
  activate.mockClear()
  resume.mockClear()
  listSessions.mockReset()
  listSessions.mockResolvedValue({
    sessions: [
      saved('session-open', 'Open plan'),
      saved('session-closed', 'Closed worker'),
      saved('session-other', 'Another Floor', '/elsewhere')
    ],
    issues: [],
    scannedAt: '2026-12-20T00:00:00Z'
  })
  Object.assign(window, { api: { aiVault: { listSessions } } })
})
afterEach(cleanup)

it('shows open chats with their computer and reads no history until Earlier is opened', () => {
  render(<FloorChatsBlock row={row} />)
  expect(screen.getByRole('region', { name: 'Chats on Payroll' })).toBeTruthy()
  expect(screen.getByText('Office PC')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Open plan/ }))
  expect(activate).toHaveBeenCalledWith('tab-1', expect.stringContaining('session-open'))
  expect(listSessions).not.toHaveBeenCalled()
})

it("lists only this Floor's closed chats under Earlier and reopens one", async () => {
  render(<FloorChatsBlock row={row} />)
  fireEvent.click(screen.getByRole('button', { name: 'Earlier' }))
  await waitFor(() => screen.getByRole('button', { name: /Closed worker/ }))
  expect(listSessions).toHaveBeenCalledWith(
    expect.objectContaining({ scopeOnly: true, scopePaths: ['/repo'], limit: 50 })
  )
  expect(screen.queryByRole('button', { name: /Another Floor/ })).toBeNull()
  expect(screen.getAllByRole('button', { name: /Open plan/ })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Closed worker/ }))
  expect(resume).toHaveBeenCalledWith(
    expect.objectContaining({ sessionId: 'session-closed' }),
    'one'
  )
})

it('says so when the history cannot be read', async () => {
  listSessions.mockRejectedValue(new Error('Not allowed'))
  render(<FloorChatsBlock row={row} />)
  fireEvent.click(screen.getByRole('button', { name: 'Earlier' }))
  await waitFor(() => screen.getByRole('alert'))
  expect(screen.getByRole('alert').textContent).toContain('Not allowed')
})
