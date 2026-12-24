import { expect, it } from 'vitest'
import type { AiVaultSession } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { earlierFloorSessions, floorScopePaths, floorWorkspaces } from './floor-chats-model'

const workspace = (id: string, repoId: string, extra: object = {}): Worktree =>
  ({ id, repoId, path: `/w/${id}`, ...extra }) as unknown as Worktree
const session = (id: string, extra: Partial<AiVaultSession> = {}): AiVaultSession =>
  ({
    id,
    sessionId: id,
    subagent: null,
    messageCount: 2,
    previewMessages: [],
    updatedAt: null,
    modifiedAt: '2026-12-01T00:00:00Z',
    ...extra
  }) as unknown as AiVaultSession

const all = [
  workspace('one', 'a'),
  workspace('two', 'a', { isArchived: true }),
  workspace('far', 'a', { hostId: 'ssh:box' }),
  workspace('other', 'b')
]

it('takes every workspace of the Floor on that host, archived ones included', () => {
  expect(floorWorkspaces(all, 'a', 'local').map((w) => w.id)).toEqual(['one', 'two'])
  expect(floorWorkspaces(all, 'a', 'ssh:box').map((w) => w.id)).toEqual(['one', 'two', 'far'])
})

it('looks in the Floor folder and its workspace folders only', () => {
  const paths = floorScopePaths({ path: '/repo' }, floorWorkspaces(all, 'a', 'local'), all)
  expect(paths).toContain('/repo')
  expect(paths).toContain('/w/one')
  expect(paths).toContain('/w/two')
  expect(paths).not.toContain('/w/other')
})

it('lists under Earlier only closed chats of this Floor, newest first', () => {
  const rows = earlierFloorSessions(
    [
      session('old'),
      session('new', { updatedAt: '2026-12-20T00:00:00Z' }),
      session('open'),
      session('elsewhere'),
      session('child', { subagent: {} as AiVaultSession['subagent'] }),
      session('empty', { messageCount: 0 })
    ],
    {
      belongs: (s) => s.id !== 'elsewhere',
      isOpen: (s) => s.id === 'open'
    }
  )
  expect(rows.map((s) => s.id)).toEqual(['new', 'old'])
})
