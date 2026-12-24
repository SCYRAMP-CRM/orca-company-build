import { create } from 'zustand'

/** Which Floors have "Earlier" open. Kept outside the row: the list unmounts rows that scroll away. */
export const useFloorChatsStore = create<{
  earlierOpen: ReadonlySet<string>
  toggleEarlier: (key: string) => void
}>()((set) => ({
  earlierOpen: new Set<string>(),
  toggleEarlier: (key) =>
    set((state) => {
      const earlierOpen = new Set(state.earlierOpen)
      if (!earlierOpen.delete(key)) {
        earlierOpen.add(key)
      }
      return { earlierOpen }
    })
}))
