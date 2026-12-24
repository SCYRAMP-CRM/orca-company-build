// Guarded browser storage: private windows, blocked site data and tests have none.

export type VoiceStorage = {
  read(key: string): string | null
  write(key: string, value: string): void
  remove(key: string): void
}

function local(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export const browserVoiceStorage: VoiceStorage = {
  read(key) {
    try {
      return local()?.getItem(key) ?? null
    } catch {
      return null
    }
  },
  write(key, value) {
    try {
      local()?.setItem(key, value)
    } catch {
      // Quota or blocked storage: the value lives in memory for this page only.
    }
  },
  remove(key) {
    try {
      local()?.removeItem(key)
    } catch {
      // Nothing to remove when storage is blocked.
    }
  }
}

/** In-memory storage for tests and for pages without storage. */
export function createMemoryVoiceStorage(): VoiceStorage & { entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    read: (key) => entries.get(key) ?? null,
    write: (key, value) => {
      entries.set(key, value)
    },
    remove: (key) => {
      entries.delete(key)
    }
  }
}

/** Another tab of this profile changed `key`. */
export function subscribeStorageKey(key: string, changed: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {}
  }
  const onStorage = (event: StorageEvent): void => {
    if (event.key === key || event.key === null) {
      changed()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
