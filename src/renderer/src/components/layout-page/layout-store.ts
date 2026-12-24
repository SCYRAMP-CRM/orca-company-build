import { create } from 'zustand'
import {
  LAYOUT_STORAGE_KEY,
  defaultLayout,
  parseLayout,
  serializeLayout,
  setCount,
  setFocused,
  setPane,
  type LayoutPaneRef,
  type LayoutState
} from './layout-model'

/** Where the layout is kept: this browser only (per viewer). A blocked or empty store just means the default layout. */
export type LayoutStorage = Pick<Storage, 'getItem' | 'setItem'>

function browserStorage(): LayoutStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readSavedLayout(storage: LayoutStorage | null = browserStorage()): LayoutState {
  if (!storage) {
    return defaultLayout()
  }
  try {
    const raw = storage.getItem(LAYOUT_STORAGE_KEY)
    return raw === null ? defaultLayout() : parseLayout(JSON.parse(raw))
  } catch {
    return defaultLayout()
  }
}

export function writeSavedLayout(
  state: LayoutState,
  storage: LayoutStorage | null = browserStorage()
): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, serializeLayout(state))
  } catch {
    // The page works without saving; the layout is then kept only until the page closes.
  }
}

export type LayoutStore = LayoutState & {
  pickChat: (index: number, ref: LayoutPaneRef) => void
  clearPane: (index: number) => void
  changeCount: (count: number) => void
  focusPane: (index: number) => void
}

/** A store of its own, not part of the app store: the layout is a per-browser view setting, never sent anywhere. */
export function createLayoutStore(storage: LayoutStorage | null = browserStorage()) {
  const store = create<LayoutStore>((set, get) => {
    const apply = (next: LayoutState): void => {
      const current = get()
      if (next === current) {
        return
      }
      set({ count: next.count, panes: next.panes, focusedIndex: next.focusedIndex })
      writeSavedLayout(next, storage)
    }
    return {
      ...readSavedLayout(storage),
      pickChat: (index, ref) => apply(setPane(get(), index, ref)),
      clearPane: (index) => apply(setPane(get(), index, null)),
      changeCount: (count) => apply(setCount(get(), count)),
      focusPane: (index) => apply(setFocused(get(), index))
    }
  })
  return store
}

export const useLayoutStore = createLayoutStore()
