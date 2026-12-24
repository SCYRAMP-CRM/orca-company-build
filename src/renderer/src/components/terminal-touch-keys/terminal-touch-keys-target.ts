import { useSyncExternalStore } from 'react'
import type { ManagedPane } from '@/lib/pane-manager/pane-manager-types'
import { paneIsCoveredByNativeChat } from '@/components/terminal-pane/chat/native-chat-covered-pane'
import {
  findRegisteredTerminalTab,
  subscribeMountedTerminalTabChanges
} from '@/runtime/hosted-terminals/mounted-surfaces/mounted-terminal-tab-registry'
import { selectActiveTerminalChromeState } from '@/app-shell/chrome/active-terminal-chrome-selector'
import { useAppStore } from '@/store/index'

/** The pane a key press goes to: the active workspace's active terminal tab, if one is on screen without a chat over it. */
export function resolveActiveTerminalPane(): ManagedPane | null {
  const state = useAppStore.getState()
  if (state.activeView !== 'terminal') {
    return null
  }
  const chrome = selectActiveTerminalChromeState(state)
  if (!chrome.activeWorktreeId || !chrome.effectiveActiveTabId) {
    return null
  }
  const registered = findRegisteredTerminalTab(chrome.effectiveActiveTabId, chrome.activeWorktreeId)
  const manager = registered?.tab.getManager()
  const pane = manager?.getActivePane() ?? manager?.getPanes()[0]
  if (!pane || paneIsCoveredByNativeChat(pane)) {
    return null
  }
  // A terminal kept mounted behind an editor or browser tab is not on screen.
  return pane.container.getClientRects().length > 0 ? pane : null
}

function snapshot(): string {
  const pane = resolveActiveTerminalPane()
  return pane ? `${pane.id}:${pane.leafId}` : ''
}

function subscribe(onChange: () => void): () => void {
  const unsubscribeStore = useAppStore.subscribe(onChange)
  const unsubscribeTabs = subscribeMountedTerminalTabChanges(onChange)
  return () => {
    unsubscribeStore()
    unsubscribeTabs()
  }
}

/** True while a terminal is on screen for the key row to type into. */
export function useActiveTerminalOnScreen(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => '') !== ''
}
