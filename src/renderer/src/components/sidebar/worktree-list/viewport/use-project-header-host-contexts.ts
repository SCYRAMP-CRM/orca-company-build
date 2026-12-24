import { useMemo } from 'react'
import { shallow } from 'zustand/shallow'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { persistedUIValuesEqual } from '../../../../../../shared/collections/persisted-ui-equality'
import { getFloorHeaderHostContexts } from '../rows/project-header-host-context'

type ContextArgs = Omit<
  Parameters<typeof getFloorHeaderHostContexts>[0],
  'runtimeEnvironments' | 'sshConnectionStates'
>

function createFloorHeaderHostContextsSelector(args: ContextArgs) {
  let inputs: readonly unknown[] = []
  let result: ReturnType<typeof getFloorHeaderHostContexts> = new Map()
  return (state: AppState) => {
    const nextInputs = [state.runtimeEnvironments, state.sshConnectionStates]
    if (shallow(inputs, nextInputs)) {
      return result
    }
    inputs = nextInputs
    const next = getFloorHeaderHostContexts({
      ...args,
      runtimeEnvironments: state.runtimeEnvironments,
      sshConnectionStates: state.sshConnectionStates
    })
    if (!persistedUIValuesEqual([...result], [...next])) {
      result = next
    }
    return result
  }
}

export function useFloorHeaderHostContexts(args: ContextArgs) {
  const { rows, visibleFloorRepoIdsBySection, hosts, repoMap, projectGrouping } = args
  const select = useMemo(
    () =>
      createFloorHeaderHostContextsSelector({
        rows,
        visibleFloorRepoIdsBySection,
        hosts,
        repoMap,
        projectGrouping
      }),
    [rows, visibleFloorRepoIdsBySection, hosts, repoMap, projectGrouping]
  )
  return useAppStore(select)
}
