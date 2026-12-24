import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { AgentInstanceSummary, AgentsWhoami } from '../../../../shared/agents/agents-contract'
import type { AgentsAccess, AgentsChatTarget, AgentsHost, FloorOption } from './agents-api'
import { selectionFromParam, selectionToParam, type AgentsSelection } from './agents-model'
import { useAgentsLoad, useDebounced } from './use-agents-data'

export type AgentsContextValue = {
  host: AgentsHost
  me: AgentsWhoami
  /** What the server said this device may do. `orcaScreen: true` is the only way into the full Orca screen. */
  access: AgentsAccess
  /** Opens a chat: in the Orca screen only when the server said `orcaScreen: true`, otherwise inside this page. */
  openChat: (target: AgentsChatTarget) => Promise<void>
  /** Asks the server again what this device may do (after any refused call). */
  recheckAccess: () => void
  /** False when the Floor list (a host-wide read) may not be requested. */
  floorsAllowed: boolean
  /** Bumped after any change a list elsewhere should re-read (counts, sidebar rows). */
  version: number
  changed: () => void
  select: (selection: AgentsSelection) => void
  floorName: (id: string) => string | null
  floors: FloorOption[]
  floorsReady: boolean
  /** The open tab, kept in the address (`tab`) so a reload returns to it. */
  tab: string | null
  setTab: (tab: string) => void
}

const AgentsContext = createContext<AgentsContextValue | null>(null)
export const AgentsContextProvider = AgentsContext.Provider

export function useAgents(): AgentsContextValue {
  const value = useContext(AgentsContext)
  if (!value) {
    throw new Error('Agents screens need an AgentsContext')
  }
  return value
}

export function useFloorsSource(
  host: AgentsHost,
  enabled: boolean
): {
  floors: FloorOption[]
  floorsReady: boolean
  floorName: (id: string) => string | null
} {
  const { state } = useAgentsLoad(
    () => (enabled ? host.listFloors() : Promise.resolve<FloorOption[]>([])),
    [host, enabled]
  )
  const floors = useMemo(() => state.data ?? [], [state.data])
  const byId = useMemo(() => new Map(floors.map((f) => [f.id, f.name])), [floors])
  return {
    floors,
    // A refused or failed read leaves the list empty rather than blocking the pickers.
    floorsReady: state.status !== 'loading',
    floorName: useCallback((id: string) => byId.get(id) ?? null, [byId])
  }
}

/** The selected item and tab live in the address (`sel`, `tab`), so reload, Back and a copied link return here. */
export function useAgentsLocation(): {
  selection: AgentsSelection
  tab: string | null
  select: (selection: AgentsSelection) => void
  setTab: (tab: string) => void
} {
  const read = (): { selection: AgentsSelection; tab: string | null } => {
    const params = new URLSearchParams(window.location.search)
    const tab = params.get('tab')
    const sel = params.get('sel') ?? (tab === 'issues' || tab === 'chats' ? 'home' : null)
    return { selection: selectionFromParam(sel), tab }
  }
  const [state, setState] = useState(read)
  useEffect(() => {
    const onPop = (): void => setState(read())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const push = useCallback(
    (selection: AgentsSelection | null, tab: string | null, replace = false) => {
      const url = new URL(window.location.href)
      if (selection) {
        url.searchParams.set('sel', selectionToParam(selection))
      }
      if (tab) {
        url.searchParams.set('tab', tab)
      } else {
        url.searchParams.delete('tab')
      }
      if (replace) {
        window.history.replaceState(null, '', url)
      } else {
        window.history.pushState(
          selection?.kind === 'quick' ? { agentsQuickOrigin: true } : null,
          '',
          url
        )
      }
      setState(read())
    },
    []
  )
  return {
    ...state,
    select: (selection) => push(selection, null),
    setTab: (tab) => push(null, tab, true)
  }
}

export type InstancePick = Pick<AgentInstanceSummary, 'id' | 'name' | 'engine' | 'ownerName'>

/** Search input that follows what the user types, for pickers. */
export function useSearchBox(): {
  text: string
  setText: (value: string) => void
  query: string
} {
  const [text, setText] = useState('')
  return { text, setText, query: useDebounced(text.trim()) }
}
