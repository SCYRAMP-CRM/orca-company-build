// The right sidebar's Issues panel: a Floor's issues, for Alt+L in a chat that has no bot Home to list
// them, and Alt+G's panel. Screen only: it is never saved, and a press of any sidebar tab (or a chat
// switch, for a Floor) puts the sidebar back as it was.
import { useSyncExternalStore } from 'react'
import { shownPluginPanelTab } from '@/components/right-sidebar/plugin-panels/plugin-panel-retention'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { readBots, readBotsEnabled } from '@/lib/bot-catalog'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { useAppStore } from '@/store'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import { getIndexedWorktreeMap } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { AppState } from '@/store/types'
import { botOfHomeWorkspace } from '../../../../../shared/bots/bot-homes'
import { physicalWorkspaceOf } from '../../../../../shared/workspace/identity/person-workspace-key'
import { setBotSettingsPlace } from '../settings-view/bot-settings-place'
import { findBotByWorkspace } from '../bot-workspace'
import { focusBotItemList, returnBotItemListKeyboard } from './bot-item-list-keys'

/** Whose issues the panel lists: every bot's (Alt+G), the Lead Bot's list (Ctrl+L), or one Floor's. */
export type IssueListScope =
  | { kind: 'all' }
  | { kind: 'lead' }
  | { kind: 'floor'; repoId: string; name: string }

export type IssuesPanelState = {
  scope: IssueListScope | null
  /** The sidebar's route when the panel opened; any later route press leaves the panel. */
  routeRequestId: number
  workspaceId: string | null
  /** Goes up on each press that opens the panel, which hands it the keyboard. */
  focusRequest: number
}

const CLOSED: IssuesPanelState = {
  scope: null,
  routeRequestId: 0,
  workspaceId: null,
  focusRequest: 0
}

let opens = 0
let focusTaken = 0
/** Where the keyboard was before the panel took it, usually the chat box. */
let returnTo: HTMLElement | null = null

let current: IssuesPanelState = CLOSED
const listeners = new Set<() => void>()

export function readIssuesPanel(): IssuesPanelState {
  return current
}

export function updateIssuesPanel(patch: Partial<IssuesPanelState>): void {
  current = { ...current, ...patch }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useIssuesPanel(): IssuesPanelState {
  return useSyncExternalStore(subscribe, readIssuesPanel, readIssuesPanel)
}

export function issuesPanelShown(
  panel: IssuesPanelState,
  app: Pick<AppState, 'rightSidebarRouteRequestId' | 'activeWorktreeId'>
): boolean {
  return (
    panel.scope !== null &&
    panel.routeRequestId === app.rightSidebarRouteRequestId &&
    (panel.scope.kind !== 'floor' || panel.workspaceId === app.activeWorktreeId)
  )
}

export function useIssuesPanelShown(): boolean {
  const panel = useIssuesPanel()
  const routeRequestId = useAppStore((s) => s.rightSidebarRouteRequestId)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  return issuesPanelShown(panel, {
    rightSidebarRouteRequestId: routeRequestId,
    activeWorktreeId
  })
}

/** The plugin panel to show: none while the Issues panel has the sidebar. */
export function useShownPluginPanelTab(sidebarShowsPanels: boolean, tab: string): string | null {
  const issuesShown = useIssuesPanelShown()
  return shownPluginPanelTab(sidebarShowsPanels && !issuesShown, tab)
}

function sameScope(a: IssueListScope, b: IssueListScope): boolean {
  if (a.kind === 'floor' && b.kind === 'floor') {
    return a.repoId === b.repoId
  }
  return a.kind === b.kind
}

/** True once per opening press: coming back to a chat must not take the keyboard from it. */
export function takeIssuesFocus(): boolean {
  const wanted = current.focusRequest > focusTaken
  focusTaken = current.focusRequest
  return wanted
}

function inPanel(element: Element | null): boolean {
  return Boolean(element?.closest('[data-issues-panel]'))
}

function focusedElement(): HTMLElement | null {
  const element = typeof document === 'undefined' ? null : document.activeElement
  return element && element !== document.body ? (element as HTMLElement) : null
}

/** Opens the sidebar on `scope`'s issues; the same press again closes the sidebar. */
export function toggleIssues(scope: IssueListScope): void {
  const app = useAppStore.getState()
  // Ctrl+L on a page with no right sidebar draws its list over the page, and leaves the sidebar be.
  const over = scope.kind === 'lead' && !canShowRightSidebarForView(app.activeView)
  if (
    (over || app.rightSidebarOpen) &&
    issuesPanelShown(current, app) &&
    current.scope &&
    sameScope(current.scope, scope)
  ) {
    closeIssuesPanel()
    return
  }
  const focused = focusedElement()
  if (focused && !inPanel(focused)) {
    returnTo = focused
  }
  opens += 1
  forgetWhenSidebarCloses()
  if (!over) {
    app.setRightSidebarOpen(true)
  }
  updateIssuesPanel({
    ...CLOSED,
    scope,
    routeRequestId: useAppStore.getState().rightSidebarRouteRequestId,
    workspaceId: app.activeWorktreeId,
    focusRequest: opens
  })
}

/** Puts the sidebar back to what it was, and the keyboard back where it was. */
function dismiss(): void {
  const focused = focusedElement()
  // Someone already typing elsewhere keeps the keyboard.
  const giveBack = !focused || inPanel(focused)
  updateIssuesPanel(CLOSED)
  if (giveBack && returnTo?.isConnected) {
    returnTo.focus({ preventScroll: true })
  }
  returnTo = null
}

let watchingSidebar = false

/** However the sidebar is closed, it must not reopen on these issues. */
function forgetWhenSidebarCloses(): void {
  if (!watchingSidebar) {
    watchingSidebar = true
    useAppStore.subscribe((app, before) => {
      if (before.rightSidebarOpen && !app.rightSidebarOpen && current.scope) {
        dismiss()
      }
    })
  }
}

export function closeIssuesPanel(): void {
  dismiss()
  const app = useAppStore.getState()
  if (canShowRightSidebarForView(app.activeView)) {
    app.setRightSidebarOpen(false)
  }
}

/** Swaps the issues on screen for the ordinary sidebar; false where none are on screen. */
export function leaveIssuesPanel(): boolean {
  const app = useAppStore.getState()
  if (!app.rightSidebarOpen || !issuesPanelShown(current, app)) {
    return false
  }
  dismiss()
  return true
}

/** Alt+G: every bot's issues under the four selects, from any chat. */
export function toggleAllIssues(): boolean {
  if (!canShowRightSidebarForView(useAppStore.getState().activeView)) {
    return false
  }
  toggleIssues({ kind: 'all' })
  return true
}

/** Ctrl+L: the Lead Bot's list, from any chat or page. */
export function toggleLeadIssues(): void {
  toggleIssues({ kind: 'lead' })
}

/** Alt+L: this chat's issues, as the bot's Home lists them (the Lead Bot's Home lists every bot's).
 *  A Floor's chat has no Home list, so it gets the panel. The same press again closes the sidebar;
 *  false where the chat has no issues of its own. */
export function toggleIssueList(): boolean {
  const app = useAppStore.getState()
  const workspaceId = app.activeWorktreeId
  if (!workspaceId || !canShowRightSidebarForView(app.activeView)) {
    return false
  }
  const bot = findBotByWorkspace(readBots(), workspaceId)
  const group =
    !bot && readBotsEnabled()
      ? botOfHomeWorkspace(readBotGroups(), physicalWorkspaceOf(workspaceId))
      : null
  if (bot || group) {
    const onPanel = issuesPanelShown(current, app)
    if (app.rightSidebarOpen && !onPanel && app.rightSidebarTab === 'bot-activity') {
      returnBotItemListKeyboard()
      app.setRightSidebarOpen(false)
      return true
    }
    if (onPanel) {
      dismiss()
    }
    // Settings open in Home's place would hide the list.
    setBotSettingsPlace('panel', null)
    app.setRightSidebarTab('bot-activity')
    app.setRightSidebarOpen(true)
    focusBotItemList()
    return true
  }
  const repoId = getIndexedWorktreeMap(selectWorktreesByRepo(app)).get(workspaceId)?.repoId
  if (!repoId) {
    return false
  }
  toggleIssues({
    kind: 'floor',
    repoId,
    name: getIndexedRepoMap(app.repos).get(repoId)?.displayName ?? ''
  })
  return true
}

/** A Floor's chats as this window knows them: the chat tabs open in its workspaces. */
export function selectFloorChatIds(
  app: Pick<AppState, 'worktreesByRepo' | 'unifiedTabsByWorktree'>,
  repoId: string
): string[] {
  return (app.worktreesByRepo[repoId] ?? []).flatMap((worktree) =>
    (app.unifiedTabsByWorktree[worktree.id] ?? []).flatMap((tab) =>
      tab.contentType === 'agent-session' ? [tab.entityId] : []
    )
  )
}
