import { useCallback, useEffect, useRef, useState } from 'react'
import { translate } from '@/i18n/i18n'
import {
  isDenied,
  parseAgentsAccess,
  toAgentsFailure,
  type AgentsAccess,
  type AgentsFailure,
  type AgentsHost
} from './agents-api'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'

export type AgentsAccessState =
  | { status: 'checking' }
  | { status: 'allowed'; access: AgentsAccess }
  /** The server said no (unbound, revoked): nothing restricted may be shown and nothing is retried. */
  | { status: 'refused'; failure: AgentsFailure }
  /** The question could not be asked or answered: nothing restricted is shown until it is. */
  | { status: 'error'; failure: AgentsFailure }

export const ACCESS_RECHECK_MS = 30_000
/** A device that is only waiting to be set up asks every 5 s, so the page opens once the owner adds it. */
export const ACCESS_WAITING_RECHECK_MS = 5_000

/**
 * Asks the server what this device may do (`agents.access.get`) before anything restricted is requested, and again
 * every 30 s while the page is visible and whenever a call is refused, so a revoked device is noticed and stops.
 * An answer that arrives after a newer question, or after the page is gone, is ignored.
 */
export function useAgentsAccess(host: AgentsHost): {
  state: AgentsAccessState
  recheck: () => void
} {
  const [state, setState] = useState<AgentsAccessState>({ status: 'checking' })
  const turn = useRef(0)
  const inflight = useRef(false)

  const check = useCallback(
    (initial: boolean) => {
      if (inflight.current) {
        return
      }
      inflight.current = true
      const mine = ++turn.current
      if (initial) {
        setState({ status: 'checking' })
      }
      host
        .call('agents.access.get', undefined)
        .then((answer) => {
          if (mine !== turn.current) {
            return
          }
          const access = parseAgentsAccess(answer)
          if (!access) {
            // Missing or malformed: no one is let in on a guess.
            setState({
              status: 'error',
              failure: {
                code: 'unavailable',
                message: translate(
                  'agents.access.invalidResponse',
                  'The server returned an invalid access response.'
                )
              }
            })
            return
          }
          setState((previous) =>
            previous.status === 'allowed' &&
            previous.access.role === access.role &&
            previous.access.orcaScreen === access.orcaScreen
              ? previous
              : { status: 'allowed', access }
          )
        })
        .catch((error: unknown) => {
          if (mine === turn.current) {
            const failure = toAgentsFailure(error)
            setState({ status: isDenied(failure) ? 'refused' : 'error', failure })
          }
        })
        .finally(() => {
          if (mine === turn.current) {
            inflight.current = false
          }
        })
    },
    [host]
  )

  useEffect(() => {
    check(true)
    return () => {
      turn.current += 1
      inflight.current = false
    }
  }, [check])

  // Only 'not set up yet' waits (a removed or denied device does not: nothing would change by asking again soon).
  const waiting = state.status === 'refused' && state.failure.code === 'unauthenticated'
  useEffect(
    () =>
      installWindowVisibilityInterval({
        run: () => check(false),
        // Mount already checked. Switching cadence must not immediately ask the same question.
        runOnVisible: () => {},
        intervalMs: waiting ? ACCESS_WAITING_RECHECK_MS : ACCESS_RECHECK_MS
      }),
    [check, waiting]
  )

  return { state, recheck: useCallback(() => check(false), [check]) }
}
