// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { workspaceRanks } from './workspace-order'
import { saveRanks } from './sidebar-save-ranks'

const rows = [1, 2, 3].map((id) =>
  makeWorktree({ id: String(id), repoId: 'r', hostId: 'local', manualOrder: id * 1000 })
)

it('a drop from automatic order seeds the displayed siblings even with old manual ranks', () => {
  expect([...workspaceRanks(rows, 0, 1, 9000)]).toEqual([
    ['local|2', { manualOrder: 9000 }],
    ['local|1', { manualOrder: 8000 }],
    ['local|3', { manualOrder: 7000 }]
  ])
  expect([...workspaceRanks(rows.toReversed(), 0, 1, 9000)]).toEqual([
    ['local|3', { manualOrder: 1500 }]
  ])
})

it('refuses no-op, ambiguous and cross-host writes', () => {
  expect(workspaceRanks(rows, 1, 1, 9000).size).toBe(0)
  expect(workspaceRanks([rows[0]!, rows[0]!], 0, 1, 9000).size).toBe(0)
  expect(workspaceRanks([rows[0]!, { ...rows[1]!, hostId: 'runtime:b' }], 0, 1, 9000).size).toBe(0)
})

it('waits for late successes before restoring partial writes and refreshing host truth', async () => {
  const events: string[] = []
  const pending = Promise.withResolvers<void>()
  const save = saveRanks(
    [
      {
        save: async () => {
          throw new Error('denied')
        },
        restore: async () => {
          events.push('unexpected')
        }
      },
      {
        save: async () => {
          await pending.promise
          events.push('saved')
        },
        restore: async () => {
          events.push('restored')
        }
      }
    ],
    async () => {
      events.push('reloaded')
    }
  )
  await Promise.resolve()
  pending.resolve()
  await expect(save).rejects.toThrow('denied')
  expect(events).toEqual(['saved', 'restored', 'reloaded'])
})
