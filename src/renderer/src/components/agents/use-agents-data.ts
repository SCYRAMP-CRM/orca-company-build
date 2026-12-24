import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { AgentPage } from '../../../../shared/agents/agents-contract'
import { isDenied, toAgentsFailure, type AgentsFailure } from './agents-api'

/**
 * A load that fails because the connection to the server was cut or replaced (the host ends a device's open
 * connections by design when its rights change) is tried again by itself: up to three more times, about a second
 * apart, instead of staying on "Could not load this" until Try again is clicked. Any other failure shows at once.
 */
export const CONNECTION_RETRIES = 3
export const CONNECTION_RETRY_MS = 1000
const CONNECTION_TEXT = /connection (?:interrupted|changed)|runtime is not connected/i

export function isConnectionInterrupted(failure: AgentsFailure): boolean {
  return (
    failure.code === 'network' &&
    failure.rawCode === undefined &&
    CONNECTION_TEXT.test(failure.message)
  )
}

export type LoadState<T> =
  | { status: 'loading'; data: T | null }
  | { status: 'ready'; data: T }
  | { status: 'denied'; data: T | null; failure: AgentsFailure }
  | { status: 'error'; data: T | null; failure: AgentsFailure }

/** Keep the same load identity while each input is unchanged, including host and callback references. */
function useLoadInputs(deps: readonly unknown[]): readonly unknown[] {
  const [previous, setPrevious] = useState(deps)
  if (
    deps.length === previous.length &&
    deps.every((value, index) => Object.is(value, previous[index]))
  ) {
    return previous
  }
  setPrevious(deps)
  return deps
}

/** Loads once per `deps` change and on `reload`; a slow older answer never replaces a newer one. */
export function useAgentsLoad<T>(
  load: () => Promise<T>,
  deps: readonly unknown[]
): { state: LoadState<T>; reload: () => void; setData: (value: T) => void } {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading', data: null })
  const turn = useRef(0)
  const loadCurrent = useLatestHandler(load)
  const inputs = useLoadInputs(deps)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const mine = ++turn.current
    let retry: ReturnType<typeof setTimeout> | undefined
    setState((s) => ({ status: 'loading', data: s.data }))
    const attempt = (failures: number): void => {
      loadCurrent()
        .then((data) => {
          if (mine === turn.current) {
            setState({ status: 'ready', data })
          }
        })
        .catch((error: unknown) => {
          if (mine !== turn.current) {
            return
          }
          const failure = toAgentsFailure(error)
          if (failures < CONNECTION_RETRIES && isConnectionInterrupted(failure)) {
            retry = setTimeout(() => {
              if (mine === turn.current) {
                attempt(failures + 1)
              }
            }, CONNECTION_RETRY_MS)
            return
          }
          setState((s) => ({
            status: isDenied(failure) ? 'denied' : 'error',
            data: s.data,
            failure
          }))
        })
    }
    attempt(0)
    return () => {
      turn.current += 1
      clearTimeout(retry)
    }
  }, [inputs, tick, loadCurrent])

  return {
    state,
    reload: useCallback(() => setTick((n) => n + 1), []),
    setData: useCallback((value: T) => {
      turn.current += 1
      setState({ status: 'ready', data: value })
    }, [])
  }
}

export type PagedState<T> = {
  items: T[]
  total: number
  status: 'loading' | 'ready' | 'error' | 'denied'
  failure: AgentsFailure | null
  hasMore: boolean
  loadingMore: boolean
  loadMore: () => void
  reload: () => void
}

/**
 * A cursor-paged list. `deps` restarts it from the first page (a new search or filter); rows are de-duplicated by
 * `key`, so a Floor or issue is never listed twice when pages shift. Only the pages asked for are ever fetched.
 */
export function useAgentsPaged<T>(
  load: (cursor: string | undefined) => Promise<AgentPage<T>>,
  key: (item: T) => string,
  deps: readonly unknown[]
): PagedState<T> {
  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  const [status, setStatus] = useState<PagedState<T>['status']>('loading')
  const [failure, setFailure] = useState<AgentsFailure | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [tick, setTick] = useState(0)
  const turn = useRef(0)
  const loadCurrent = useLatestHandler(load)
  const itemKey = useLatestHandler(key)
  const inputs = useLoadInputs(deps)

  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const run = useCallback(
    function readPage(from: string | undefined, append: boolean, failures = 0) {
      const mine = ++turn.current
      clearTimeout(retryTimer.current)
      if (append) {
        setLoadingMore(true)
      } else {
        setStatus('loading')
        setFailure(null)
      }
      loadCurrent(from)
        .then((page) => {
          if (mine !== turn.current) {
            return
          }
          setItems((previous) => {
            const base = append ? previous : []
            const seen = new Set(base.map(itemKey))
            const next = [...base]
            for (const item of page.items) {
              const id = itemKey(item)
              if (!seen.has(id)) {
                seen.add(id)
                next.push(item)
              }
            }
            return next
          })
          setTotal(page.total)
          setCursor(page.nextCursor)
          setStatus('ready')
          setLoadingMore(false)
        })
        .catch((error: unknown) => {
          if (mine !== turn.current) {
            return
          }
          const next = toAgentsFailure(error)
          if (failures < CONNECTION_RETRIES && isConnectionInterrupted(next)) {
            retryTimer.current = setTimeout(() => {
              if (mine === turn.current) {
                readPage(from, append, failures + 1)
              }
            }, CONNECTION_RETRY_MS)
            return
          }
          setFailure(next)
          setStatus(isDenied(next) ? 'denied' : 'error')
          setLoadingMore(false)
        })
    },
    [loadCurrent, itemKey]
  )

  useEffect(() => {
    run(undefined, false)
    return () => {
      turn.current += 1
      clearTimeout(retryTimer.current)
    }
  }, [inputs, tick, run])

  return {
    items,
    total,
    status,
    failure,
    hasMore: cursor !== undefined,
    loadingMore,
    loadMore: () => {
      if (cursor !== undefined && !loadingMore) {
        run(cursor, true)
      }
    },
    reload: () => setTick((n) => n + 1)
  }
}

/** A value that follows `value` after the user pauses typing. */
export function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return debounced
}
