import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'

/** The Layout button splits the open chat view in place into 1 to 6 columns (like the window count of the Agentic app). */
export const LAYOUT_MIN_PANES = 1
export const LAYOUT_MAX_PANES = 6
export const LAYOUT_DEFAULT_PANES = 1
export const LAYOUT_STORAGE_KEY = 'orca:layout-columns:v1'

/** A column only POINTS at an existing chat: the workspace it lives in and its session. It never owns or creates one. */
export type LayoutPaneRef = {
  worktreeId: string
  sessionId: string
  /** The tab id the chat had when it was picked; the session id is what identifies the chat. */
  tabId: string
}

export type LayoutState = {
  /** How many columns are shown (1 to 6); column 1 is always the open chat view itself. Chats of columns past the count are kept, so growing the count again brings them back. */
  count: number
  /** Always LAYOUT_MAX_PANES long; index 0 (column 1, the open chat view) is never used; null is an empty column. */
  panes: (LayoutPaneRef | null)[]
  focusedIndex: number
}

export function emptyPanes(): (LayoutPaneRef | null)[] {
  return Array.from({ length: LAYOUT_MAX_PANES }, () => null)
}

export function defaultLayout(): LayoutState {
  return { count: LAYOUT_DEFAULT_PANES, panes: emptyPanes(), focusedIndex: 0 }
}

export function clampCount(value: unknown): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : LAYOUT_DEFAULT_PANES
  return Math.min(LAYOUT_MAX_PANES, Math.max(LAYOUT_MIN_PANES, n))
}

function parseRef(value: unknown): LayoutPaneRef | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const { worktreeId, sessionId, tabId } = value as Record<string, unknown>
  if (
    typeof worktreeId !== 'string' ||
    !worktreeId ||
    typeof sessionId !== 'string' ||
    !sessionId ||
    typeof tabId !== 'string'
  ) {
    return null
  }
  return { worktreeId, sessionId, tabId }
}

/** Tolerant: anything unreadable gives the default layout, one bad entry empties only its own window. */
export function parseLayout(raw: unknown): LayoutState {
  if (!raw || typeof raw !== 'object') {
    return defaultLayout()
  }
  const value = raw as Record<string, unknown>
  const panes = emptyPanes()
  const stored = Array.isArray(value.panes) ? value.panes : []
  const seen = new Set<string>()
  for (let index = 0; index < LAYOUT_MAX_PANES; index += 1) {
    const ref = parseRef(stored[index])
    // A chat sits in one window only; a hand-edited duplicate keeps its first window.
    const key = ref ? `${ref.worktreeId}\u0000${ref.sessionId}` : null
    if (ref && key && !seen.has(key)) {
      seen.add(key)
      panes[index] = ref
    }
  }
  const count = clampCount(value.count)
  const focused = typeof value.focusedIndex === 'number' ? Math.floor(value.focusedIndex) : 0
  return { count, panes, focusedIndex: Math.min(count - 1, Math.max(0, focused)) }
}

export function serializeLayout(state: LayoutState): string {
  return JSON.stringify({
    count: state.count,
    panes: state.panes,
    focusedIndex: state.focusedIndex
  })
}

/** A removed workspace has no record to name it; its id ends in the folder name, which is what the owner knows it by. */
export function workspaceFallbackName(worktreeId: string): string {
  const parts = worktreeId.split(/[\\/]/)
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    if (parts[index]) {
      return parts[index]
    }
  }
  return worktreeId
}

export function paneKey(ref: LayoutPaneRef): string {
  return `${ref.worktreeId}\u0000${ref.sessionId}`
}

/** The window (index) already showing this chat, or -1. */
export function paneIndexShowing(
  state: LayoutState,
  ref: Pick<LayoutPaneRef, 'worktreeId' | 'sessionId'>
): number {
  return state.panes.findIndex(
    (pane) =>
      pane !== null && pane.worktreeId === ref.worktreeId && pane.sessionId === ref.sessionId
  )
}

/** Puts a chat in a window. A chat shows in one window at a time, so picking one that is shown elsewhere moves it. */
export function setPane(state: LayoutState, index: number, ref: LayoutPaneRef | null): LayoutState {
  if (index < 0 || index >= LAYOUT_MAX_PANES) {
    return state
  }
  const panes = state.panes.slice()
  if (ref) {
    const elsewhere = paneIndexShowing(state, ref)
    if (elsewhere !== -1 && elsewhere !== index) {
      panes[elsewhere] = null
    }
  }
  panes[index] = ref
  return { ...state, panes, focusedIndex: index < state.count ? index : state.focusedIndex }
}

export function setCount(state: LayoutState, count: number): LayoutState {
  const next = clampCount(count)
  if (next === state.count) {
    return state
  }
  return { ...state, count: next, focusedIndex: Math.min(next - 1, state.focusedIndex) }
}

export function setFocused(state: LayoutState, index: number): LayoutState {
  const next = Math.min(state.count - 1, Math.max(0, index))
  return next === state.focusedIndex ? state : { ...state, focusedIndex: next }
}

type TabsByWorktree = Record<string, readonly Tab[] | undefined>

export type ResolvedPane =
  | {
      status: 'ready'
      tab: Tab & { contentType: 'agent-session' }
      agent: NonNullable<Tab['agentSessionAgent']>
    }
  | { status: 'missing' }

/** The real tab a window points at, found by session id (a tab id can change on a reload). Missing means closed or gone. */
export function resolvePane(ref: LayoutPaneRef, tabsByWorktree: TabsByWorktree): ResolvedPane {
  const tabs = tabsByWorktree[ref.worktreeId] ?? []
  const tab =
    tabs.find((candidate) => isStructuredTab(candidate) && candidate.entityId === ref.sessionId) ??
    tabs.find((candidate) => isStructuredTab(candidate) && candidate.id === ref.tabId)
  if (!tab || !isStructuredTab(tab) || !tab.agentSessionAgent) {
    return { status: 'missing' }
  }
  return { status: 'ready', tab, agent: tab.agentSessionAgent }
}

export type LayoutChatRow = {
  worktreeId: string
  tabId: string
  sessionId: string
  title: string
  workspaceName: string
  projectName: string | null
}

export type LayoutCatalog = {
  workspaceName: (worktreeId: string) => { name: string; project: string | null } | null
}

/** Every chat of every workspace this window knows, one row per chat, named like the sidebar names its workspace. */
export function listLayoutChats(
  tabsByWorktree: TabsByWorktree,
  catalog: LayoutCatalog
): LayoutChatRow[] {
  const rows: LayoutChatRow[] = []
  for (const worktreeId of Object.keys(tabsByWorktree)) {
    const workspace = catalog.workspaceName(worktreeId)
    if (!workspace) {
      continue
    }
    for (const tab of tabsByWorktree[worktreeId] ?? []) {
      if (!isStructuredTab(tab) || !tab.agentSessionAgent) {
        continue
      }
      rows.push({
        worktreeId,
        tabId: tab.id,
        sessionId: tab.entityId,
        title: (tab.customLabel ?? tab.label ?? '').trim() || workspace.name,
        workspaceName: workspace.name,
        projectName: workspace.project
      })
    }
  }
  rows.sort(
    (a, b) => a.workspaceName.localeCompare(b.workspaceName) || a.title.localeCompare(b.title)
  )
  return rows
}

export function chatRowMatches(row: LayoutChatRow, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return true
  }
  return [row.title, row.workspaceName, row.projectName ?? ''].some((part) =>
    part.toLowerCase().includes(needle)
  )
}
