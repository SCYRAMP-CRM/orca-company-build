import type { PersistedUIState } from '../../../../shared/orca-profiles/persisted-ui-state-types'
import type { UiViewHistory } from '@/store/slices/ui/ui-slice-contract-core'

type ActiveViewUnloadState = {
  activeView: UiViewHistory
  persistedUIReady: boolean
}

export function buildActiveViewUnloadPatch(
  state: ActiveViewUnloadState
): Partial<PersistedUIState> {
  // Startup unload must not replace the saved view with defaults before hydration.
  return state.persistedUIReady && state.activeView !== 'quick'
    ? { activeView: state.activeView }
    : {}
}
