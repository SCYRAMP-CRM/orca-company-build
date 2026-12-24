import { useEffect } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { isPhoneLayout } from '@/lib/phone-layout/phone-layout'
import { useAppStore } from '@/store'
import {
  appendHistoryEntry,
  canGoBackWorktreeHistory
} from '@/store/slices/ui/workspace-navigation-history'
import type { QuickView } from '@/store/slices/ui/ui-slice-contract-core'
import { parseRoutableExecutionHostId } from '../../../../shared/execution-host/execution-host'

function currentEntry(): QuickView | null {
  const value: unknown = window.history.state?.orcaQuick
  if (
    !value ||
    typeof value !== 'object' ||
    !('hostId' in value) ||
    typeof value.hostId !== 'string' ||
    !('instanceId' in value) ||
    typeof value.instanceId !== 'string' ||
    !value.instanceId
  ) {
    return null
  }
  const host = parseRoutableExecutionHostId(value.hostId)
  return host ? { kind: 'quick', hostId: host.id, instanceId: value.instanceId } : null
}

function show(quick: QuickView) {
  const phone = isPhoneLayout()
  useAppStore.setState((state) => ({
    ...appendHistoryEntry(state, quick),
    activeView: 'quick',
    activeQuick: quick,
    ...(phone ? { sidebarOpen: false, rightSidebarOpen: false } : {})
  }))
}

export function openQuick(quick: QuickView) {
  const state = useAppStore.getState()
  const same =
    state.activeView === 'quick' &&
    state.activeQuick?.instanceId === quick.instanceId &&
    state.activeQuick.hostId === quick.hostId
  if (same) {
    if (isPhoneLayout()) {
      state.setSidebarOpen(false)
      state.setRightSidebarOpen(false)
    }
    return
  }
  if (isWebClientLocation()) {
    window.history.pushState({ orcaQuick: quick }, '')
  }
  show(quick)
}

function previous() {
  const state = useAppStore.getState()
  if (canGoBackWorktreeHistory(state)) {
    state.goBackWorktree()
  }
  if (
    useAppStore.getState().activeView === 'quick' &&
    useAppStore.getState().activeQuick === state.activeQuick
  ) {
    state.setActiveView('terminal')
  }
}

export function leaveQuick() {
  if (isWebClientLocation() && currentEntry()) {
    window.history.back()
  } else {
    previous()
  }
}

// Browser history stores only the destination. Identity and content are read again on every mount.
export function useQuickNavigation() {
  const ready = useAppStore((s) => s.persistedUIReady)
  useEffect(() => {
    if (!ready || !isWebClientLocation()) {
      return
    }
    let replay = false
    function restore() {
      if (new URLSearchParams(window.location.search).get('page') === 'agents') {
        return
      }
      const target = currentEntry()
      replay = true
      if (target) {
        show(target)
      } else if (useAppStore.getState().activeView === 'quick') {
        previous()
      }
      replay = false
    }
    if (currentEntry()) {
      restore()
    }
    window.addEventListener('popstate', restore)
    const unsub = useAppStore.subscribe((state, old) => {
      if (
        replay ||
        (old.activeView === state.activeView && old.activeQuick === state.activeQuick) ||
        new URLSearchParams(window.location.search).get('page') === 'agents'
      ) {
        return
      }
      if (state.activeView === 'quick' && state.isNavigatingHistory && state.activeQuick) {
        window.history.replaceState({ orcaQuick: state.activeQuick }, '')
      } else if (old.activeView === 'quick' && state.activeView !== 'quick' && currentEntry()) {
        if (state.isNavigatingHistory) {
          window.history.replaceState(null, '')
        } else {
          window.history.pushState(null, '')
        }
      }
    })
    return () => {
      unsub()
      window.removeEventListener('popstate', restore)
    }
  }, [ready])
}
