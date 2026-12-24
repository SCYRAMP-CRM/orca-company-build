import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { isWindowVisible } from '@/lib/window-activity/window-visibility-interval'
import { setCrmAccountStorageScope } from './crm-account-storage'

const profileSchema = z.object({
  displayName: z.string().trim().min(1).max(128),
  initials: z.string().trim().min(1).max(2),
  epoch: z.string().regex(/^[a-f0-9]{32}$/),
  storageScope: z.string().regex(/^[a-f0-9]{64}$/),
  devAccess: z
    .object({
      owner: z.boolean(),
      connected: z.boolean(),
      enabled: z.boolean().default(false),
      shares: z.array(z.object({ id: z.string(), name: z.string(), canSend: z.boolean() })).max(64)
    })
    .optional(),
  photoUrl: z
    .string()
    .regex(/^\/orca-auth\/photo\/[a-zA-Z0-9._/-]+$/)
    .optional()
})

export type CrmBrowserProfile = z.infer<typeof profileSchema>

const browserEnabled = (): boolean =>
  typeof document !== 'undefined' &&
  document.querySelector('meta[name="orca-crm-gated"][content="dev"]') !== null

const CHANNEL_NAME = 'orca-crm-dev-session'
const PAGE_ID = createNonSecureContextUuid()

export function broadcastCrmSession(
  message: { type: 'logout' } | { type: 'changed'; epoch: string }
): void {
  if (typeof BroadcastChannel === 'undefined') {
    return
  }
  const channel = new BroadcastChannel(CHANNEL_NAME)
  channel.postMessage({ ...message, source: PAGE_ID })
  channel.close()
}

export function listenCrmSession(listener: (message: unknown) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {}
  }
  const channel = new BroadcastChannel(CHANNEL_NAME)
  channel.onmessage = (event) => {
    if (event.data?.source !== PAGE_ID) {
      listener(event.data)
    }
  }
  return () => channel.close()
}

export function createCrmProfileStore({
  fetchImpl = fetch,
  enabled = browserEnabled,
  redirect = () => {
    window.location.reload()
  },
  reload = () => window.location.reload(),
  onEpoch = (value: string) => broadcastCrmSession({ type: 'changed', epoch: value }),
  intervalMs = 5000
}: {
  fetchImpl?: typeof fetch
  enabled?: () => boolean
  redirect?: () => void
  reload?: () => void
  onEpoch?: (value: string) => void
  intervalMs?: number
} = {}): {
  getSnapshot: () => CrmBrowserProfile | null
  subscribe: (listener: () => void) => () => void
  refresh: () => Promise<void>
  refreshIfDue: () => Promise<void>
  invalidate: () => Promise<void>
  suspend: () => void
  stop: () => void
} {
  let profile: CrmBrowserProfile | null = null
  let epoch: string | null = null
  let pending: Promise<void> | null = null
  let controller: AbortController | null = null
  let generation = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let nextCheckAt = 0
  const listeners = new Set<() => void>()
  const getSnapshot = (): CrmBrowserProfile | null => (enabled() ? profile : null)
  const setProfile = (next: CrmBrowserProfile | null): void => {
    setCrmAccountStorageScope(next?.storageScope ?? null)
    if (
      JSON.stringify(profile?.devAccess) === JSON.stringify(next?.devAccess) &&
      profile?.epoch === next?.epoch &&
      profile?.storageScope === next?.storageScope &&
      profile?.displayName === next?.displayName &&
      profile?.initials === next?.initials &&
      profile?.photoUrl === next?.photoUrl
    ) {
      return
    }
    profile = next
    listeners.forEach((listener) => listener())
  }
  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }
  const schedule = (): void => {
    if (timer === null && nextCheckAt > 0 && listeners.size && isWindowVisible()) {
      timer = setTimeout(
        () => {
          timer = null
          void refreshIfDue()
        },
        Math.max(0, nextCheckAt - Date.now())
      )
    }
  }
  const refresh = (): Promise<void> => {
    if (!enabled()) {
      setProfile(null)
      return Promise.resolve()
    }
    if (pending) {
      return pending
    }
    clearTimer()
    const current = ++generation
    const requestController = new AbortController()
    controller = requestController
    const request = (async () => {
      let next: CrmBrowserProfile | null = null
      let denied = false
      try {
        const response = await fetchImpl('/orca-auth/profile', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          headers: { accept: 'application/json' },
          signal: requestController.signal
        })
        denied = response.status === 401 || response.status === 403
        if (response.ok) {
          const parsed = profileSchema.safeParse(await response.json())
          if (parsed.success) {
            next = parsed.data
          }
        }
      } catch {
        // Retry a temporary failure without discarding the signed-in workspace.
      }
      if (current !== generation) {
        return
      }
      if (!next) {
        if (denied) {
          setProfile(null)
          nextCheckAt = 0
          redirect()
        } else {
          nextCheckAt = Date.now() + intervalMs
        }
        return
      }
      if (
        epoch &&
        (next.epoch !== epoch || (profile && next.storageScope !== profile.storageScope))
      ) {
        setProfile(null)
        onEpoch(next.epoch)
        reload()
        return
      }
      if (!epoch) {
        onEpoch(next.epoch)
      }
      epoch = next.epoch
      nextCheckAt = Date.now() + intervalMs
      setProfile(next)
    })()
    pending = request.finally(() => {
      if (current === generation) {
        pending = null
        controller = null
        schedule()
      }
    })
    return pending
  }
  const refreshIfDue = (): Promise<void> => {
    if (isWindowVisible()) {
      if (pending) {
        return pending
      }
      if (Date.now() >= nextCheckAt) {
        return refresh()
      }
      schedule()
    }
    return Promise.resolve()
  }
  const suspend = (): void => {
    generation++
    controller?.abort()
    controller = null
    pending = null
    clearTimer()
    nextCheckAt = 0
    setProfile(null)
  }
  const invalidate = (): Promise<void> => {
    suspend()
    return refresh()
  }
  const subscribe = (listener: () => void): (() => void) => {
    if (!enabled()) {
      return () => {}
    }
    listeners.add(listener)
    if (listeners.size === 1) {
      void refreshIfDue()
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        clearTimer()
      }
    }
  }
  const stop = (): void => {
    listeners.clear()
    suspend()
  }
  return { getSnapshot, subscribe, refresh, refreshIfDue, invalidate, suspend, stop }
}

const browserStore = createCrmProfileStore()

export function useCrmBrowserProfile(): CrmBrowserProfile | null {
  return useSyncExternalStore(browserStore.subscribe, browserStore.getSnapshot, () => null)
}

export const refreshCrmBrowserProfile = (): Promise<void> => browserStore.refresh()
export const refreshCrmBrowserProfileIfDue = (): Promise<void> => browserStore.refreshIfDue()
export const invalidateCrmBrowserProfile = (): Promise<void> => browserStore.invalidate()
export const suspendCrmBrowserProfile = (): void => browserStore.suspend()
export const currentCrmBrowserProfile = (): CrmBrowserProfile | null => browserStore.getSnapshot()
export const crmBrowserGateEnabled = browserEnabled
