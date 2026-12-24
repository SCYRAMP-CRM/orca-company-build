import { describe, expect, it } from 'vitest'
import {
  createLayoutStore,
  readSavedLayout,
  writeSavedLayout,
  type LayoutStorage
} from './layout-store'
import { LAYOUT_STORAGE_KEY, defaultLayout } from './layout-model'

function memoryStorage(initial?: string): LayoutStorage & { value: string | null } {
  const box = { value: initial ?? null }
  return {
    get value() {
      return box.value
    },
    getItem: () => box.value,
    setItem: (_key: string, value: string) => {
      box.value = value
    }
  } as LayoutStorage & { value: string | null }
}

const ref = (worktreeId: string, sessionId: string) => ({
  worktreeId,
  sessionId,
  tabId: `t-${sessionId}`
})

describe('layout store', () => {
  it('saves every change and starts from what was saved', () => {
    const storage = memoryStorage()
    const store = createLayoutStore(storage)
    store.getState().changeCount(3)
    store.getState().pickChat(0, ref('wt-a', 's1'))
    store.getState().pickChat(2, ref('wt-b', 's2'))
    const reopened = createLayoutStore(storage)
    expect(reopened.getState().count).toBe(3)
    expect(reopened.getState().panes[0]).toEqual(ref('wt-a', 's1'))
    expect(reopened.getState().panes[2]).toEqual(ref('wt-b', 's2'))
  })

  it('empties a window without touching the others', () => {
    const store = createLayoutStore(memoryStorage())
    store.getState().pickChat(0, ref('wt-a', 's1'))
    store.getState().pickChat(1, ref('wt-b', 's2'))
    store.getState().clearPane(0)
    expect(store.getState().panes[0]).toBeNull()
    expect(store.getState().panes[1]).toEqual(ref('wt-b', 's2'))
  })

  it('works when the browser store is missing, empty or broken', () => {
    expect(readSavedLayout(null)).toEqual(defaultLayout())
    expect(readSavedLayout(memoryStorage('not json'))).toEqual(defaultLayout())
    const throwing: LayoutStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      }
    }
    expect(readSavedLayout(throwing)).toEqual(defaultLayout())
    expect(() => writeSavedLayout(defaultLayout(), throwing)).not.toThrow()
    const store = createLayoutStore(throwing)
    store.getState().pickChat(0, ref('wt-a', 's1'))
    expect(store.getState().panes[0]).toEqual(ref('wt-a', 's1'))
  })

  it('writes under one key', () => {
    const storage = memoryStorage()
    createLayoutStore(storage).getState().changeCount(4)
    expect(storage.value).toContain('"count":4')
    expect(LAYOUT_STORAGE_KEY).toBe('orca:layout-columns:v1')
  })
})
