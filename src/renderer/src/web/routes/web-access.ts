import { useEffect, useRef, useSyncExternalStore } from 'react'
import {
  isDenied,
  parseAgentsAccess,
  toAgentsFailure,
  type AgentsAccessReport
} from '@/components/agents/agents-api'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  readStoredWebRuntimeEnvironment,
  subscribeStoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import { callAgents } from './web-agents-client'

/**
 * What this browser's device may open, as the server last said (`agents.access.get`):
 * - `full`: it said `orcaScreen: true` (an owner device), or the host is too old to have the question at all, and so
 *   cannot have restricted devices;
 * - `limited`: a member (`orcaScreen: false`): only Agents;
 * - `revoked`, `unconfigured` (not set up yet; the device id is kept for the message), `denied`: refusals;
 * - `unsupported`: this host answered the question before and now does not know it (an older server put back):
 *   no longer trusted as having no restricted devices, so nothing privileged is shown;
 * - `unknown`, `checking`, `error`: no usable answer (not asked yet, in flight, failed, missing or malformed).
 * Only `full` shows the privileged shell (Build update, Notes, CRM, Home, All chats, the Orca screen).
 */
export type WebAccessState =
  | 'unknown'
  | 'checking'
  | 'full'
  | 'limited'
  | 'revoked'
  | 'unconfigured'
  | 'denied'
  /** The host once answered this question and now says it does not know it: it was downgraded; never full. */
  | 'unsupported'
  | 'error'

export const WEB_ACCESS_RECHECK_MS = 30_000
/** While this device is only waiting to be set up (the owner has not added it yet), ask more often so it opens by itself. */
export const WEB_ACCESS_WAITING_RECHECK_MS = 5_000
/** After a question that got no answer (a dead connection, a network not back yet): ask again soon, a few times. */
export const WEB_ACCESS_RETRY_MS = [1_000, 2_000, 4_000, 8_000]

/**
 * A host that predates `agents.access.get` answers `method_not_found`. It has no restricted devices (they only exist
 * where the server enforces them), so such a device keeps the full screen. Set this to false to treat that as no answer.
 */
export const LEGACY_HOST_WITHOUT_ACCESS_METHOD_IS_FULL = true

const SEEN_KEY = 'orca.web.agentsAccessAnswered.v1'

/**
 * Remembered per host origin: this host has answered `agents.access.get` (or refused with one of its own codes) at
 * least once. After that, `method_not_found` is a downgrade, not an old server, and never means full access.
 */
function hostHasAnswered(): boolean {
  try {
    return window.localStorage.getItem(`${SEEN_KEY}:${window.location.origin}`) === '1'
  } catch {
    return false
  }
}

function rememberHostAnswered(): void {
  try {
    window.localStorage.setItem(`${SEEN_KEY}:${window.location.origin}`, '1')
  } catch {
    // Without storage the memory lasts only as long as the page; a later reload treats the host as never answered.
  }
}

let state: WebAccessState = 'unknown'
let deviceId: string | null = null
let generation = 0
let inflight = false
let retries = 0
let retryTimer: number | undefined
const listeners = new Set<() => void>()

function set(next: WebAccessState, id: string | null = null): void {
  if (state !== next || deviceId !== id) {
    state = next
    deviceId = id
    listeners.forEach((listener) => listener())
  }
}

export function readWebAccess(): WebAccessState {
  return state
}

/** The device id the server named when this device is not set up; null otherwise. */
export function readWebAccessDeviceId(): string | null {
  return deviceId
}

/** Who this answer is for: a different paired server or environment is a different identity. */
function identity(): string {
  return readStoredWebRuntimeEnvironment()?.id ?? ''
}

/** A real answer, or a new reason to ask, starts the quick retries over. */
function resetRetries(): void {
  window.clearTimeout(retryTimer)
  retryTimer = undefined
  retries = 0
}

function retrySoon(): void {
  if (retryTimer !== undefined || retries >= WEB_ACCESS_RETRY_MS.length) {
    return
  }
  retryTimer = window.setTimeout(() => {
    retryTimer = undefined
    // A hidden page asks again when it returns.
    if (document.visibilityState === 'visible') {
      ask(true)
    }
  }, WEB_ACCESS_RETRY_MS[retries])
  retries += 1
}

/** Forgets the answer and ignores any reply still on its way (a different person or server, or a reset). */
export function resetWebAccess(): void {
  generation += 1
  inflight = false
  resetRetries()
  set('unknown')
}

/** Asks the server; one question at a time. A newer answer replaces the last one, including a downgrade. */
export function checkWebAccess(): void {
  ask(false)
}

/** `quiet`: a retry of our own, which leaves the error line in place instead of blinking to a blank page. */
function ask(quiet: boolean): void {
  if (inflight) {
    return
  }
  inflight = true
  const mine = generation
  const who = identity()
  if (state === 'unknown' || (state === 'error' && !quiet)) {
    set('checking')
  }
  const current = (): boolean => mine === generation && who === identity()
  callAgents('agents.access.get', undefined)
    .then((answer) => {
      if (!current()) {
        return
      }
      const access = parseAgentsAccess(answer)
      if (access !== null) {
        resetRetries()
        rememberHostAnswered()
      }
      set(access === null ? 'error' : access.orcaScreen ? 'full' : 'limited')
    })
    .catch((error: unknown) => {
      if (!current()) {
        return
      }
      const failure = toAgentsFailure(error)
      if (failure.rawCode === 'method_not_found' || failure.rawCode === 'method_not_supported') {
        if (hostHasAnswered()) {
          set('unsupported')
        } else {
          set(LEGACY_HOST_WITHOUT_ACCESS_METHOD_IS_FULL ? 'full' : 'error')
        }
      } else if (failure.code === 'revoked') {
        rememberHostAnswered()
        set('revoked')
      } else if (failure.code === 'unauthenticated') {
        rememberHostAnswered()
        set('unconfigured', failure.deviceId ?? null)
      } else if (isDenied(failure)) {
        rememberHostAnswered()
        set('denied')
      } else {
        // Why: no answer is not a refusal. A device already confirmed keeps its screen, so the open chat and draft
        // survive; the server still checks every request, and the first real answer closes the screen at once.
        if (state !== 'full' && state !== 'limited') {
          set('error')
        }
        retrySoon()
      }
    })
    .finally(() => {
      if (mine === generation) {
        inflight = false
      }
    })
}

/** The Agents page tells the shell what it learned, so links follow at once (for example after a revoke). */
export function reportAgentsAccess(report: AgentsAccessReport): void {
  rememberHostAnswered()
  if (report.status === 'allowed') {
    set(report.orcaScreen ? 'full' : 'limited')
  } else if (report.failure.code === 'revoked') {
    set('revoked')
  } else if (report.failure.code === 'unauthenticated') {
    set('unconfigured', report.failure.deviceId ?? null)
  } else {
    set('denied')
  }
}

export function resetWebAccessForTests(): void {
  try {
    window.localStorage.removeItem(`${SEEN_KEY}:${window.location.origin}`)
  } catch {
    // nothing stored
  }
  resetWebAccess()
  listeners.clear()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The device id the server named, tracked by React (a plain read in a component body would be remembered once). */
export function useWebAccessDeviceId(): string | null {
  return useSyncExternalStore(subscribe, readWebAccessDeviceId)
}

/** React tracks local pairing changes as well as re-pairing in another tab. */
export function usePairedIdentity(): string {
  return useSyncExternalStore(subscribeStoredWebRuntimeEnvironment, identity)
}

/**
 * The current answer. With `watch`, the question is asked now (when there is no answer yet) and again every 30 s while
 * the page is visible and when another tab changes what is paired, so a revoked device loses the privileged screens
 * without a reload. A change of paired identity forgets the old answer first. Nothing is asked when `watch` is false.
 */
export function useWebAccess(watch: boolean, who: string = ''): WebAccessState {
  const current = useSyncExternalStore(subscribe, readWebAccess)
  const lastWho = useRef(who)
  const waiting = current === 'unconfigured'
  useEffect(() => {
    if (lastWho.current !== who) {
      lastWho.current = who
      resetWebAccess()
    }
    if (!watch) {
      return
    }
    if (readWebAccess() === 'unknown' || readWebAccess() === 'error') {
      checkWebAccess()
    }
    // Not set up yet: every 5 s, so the page opens as soon as the owner adds the device. Anything else: every 30 s.
    const stop = installWindowVisibilityInterval({
      run: checkWebAccess,
      // Initial checks and return-to-page checks have their own state handling.
      runOnVisible: () => {},
      intervalMs: waiting ? WEB_ACCESS_WAITING_RECHECK_MS : WEB_ACCESS_RECHECK_MS
    })
    const onStorage = (): void => {
      if (identity() !== lastWho.current) {
        lastWho.current = identity()
        resetWebAccess()
        checkWebAccess()
      }
    }
    // Coming back to the page asks again at once, so a role change made while it was in the background applies now.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        resetRetries()
        checkWebAccess()
      }
    }
    // The network coming back is the moment a failed question can succeed.
    const onOnline = (): void => {
      resetRetries()
      checkWebAccess()
    }
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      stop()
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [watch, who, waiting])
  return current
}

/** True only for an explicit `orcaScreen: true` (or a host with no such question): the privileged shell may show. */
export const webAccessAllowsOrca = (access: WebAccessState): boolean => access === 'full'

/** True once the server has said this device may use only Agents (or nothing). */
export const webAccessIsRestricted = (access: WebAccessState): boolean =>
  access === 'limited' || access === 'revoked' || access === 'unconfigured' || access === 'denied'
