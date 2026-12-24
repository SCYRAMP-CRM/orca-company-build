import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  cacheAiVaultSessionList,
  readCachedAiVaultSessionList,
  refreshAiVaultSessionList,
  type AiVaultSessionListRequest
} from '@/components/right-sidebar/ai-vault/scanning/ai-vault-session-list-request'
import type { AiVaultListResult } from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { ExecutionHostScope } from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

export type FloorHistory = {
  result: AiVaultListResult | null
  loading: boolean
  error: string | null
  reload: () => void
}

/** One Floor's saved chats, from the same list and cache the session History panel reads. */
export function useFloorHistory(
  scopePaths: readonly string[],
  executionHostScope: ExecutionHostScope,
  sessionLimit: number
): FloorHistory {
  // Workspaces are new arrays on most store updates; only a changed folder list asks again.
  const pathsKey = JSON.stringify(scopePaths)
  const request = useMemo<AiVaultSessionListRequest>(
    () => ({
      scopePaths: JSON.parse(pathsKey) as string[],
      scopeOnly: true,
      executionHostScope,
      sessionLimit
    }),
    [pathsKey, executionHostScope, sessionLimit]
  )
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Omit<FloorHistory, 'reload'>>(() => ({
    result: readCachedAiVaultSessionList(request),
    loading: true,
    error: null
  }))

  useEffect(() => {
    let current = true
    setState((previous) => ({
      result: readCachedAiVaultSessionList(request) ?? previous.result,
      loading: true,
      error: null
    }))
    refreshAiVaultSessionList(request, { requestToken: createNonSecureContextUuid() })
      .then((result) => {
        if (current) {
          // Part of one host's history: it must not mark that host's other saved lists stale.
          cacheAiVaultSessionList(request, result, { replaceHostEntries: false })
          setState({ result, loading: false, error: null })
        }
      })
      .catch((error: unknown) => {
        if (current) {
          setState((previous) => ({
            result: previous.result,
            loading: false,
            error: error instanceof Error ? error.message : String(error)
          }))
        }
      })
    return () => {
      current = false
    }
  }, [request, attempt])

  return { ...state, reload: useCallback(() => setAttempt((value) => value + 1), []) }
}
