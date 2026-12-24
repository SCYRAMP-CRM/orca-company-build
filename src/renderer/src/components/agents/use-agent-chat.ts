import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import type { AgentChatMessage, AgentChatView } from '../../../../shared/agents/agents-contract'
import { isDenied, toAgentsFailure, type AgentsFailure, type AgentsHost } from './agents-api'
import { CHAT_PAGE, chatPollMs, createSendKeys, mergeChatMessages } from './agents-chat-model'
import { newRequestKey } from './agents-model'
import { useDocumentVisible } from './use-document-visible'

export type AgentChatHeader = Pick<
  AgentChatView,
  | 'chatId'
  | 'instanceId'
  | 'instanceName'
  | 'name'
  | 'homeDisplay'
  | 'floorId'
  | 'retiredInto'
  | 'role'
  | 'floorName'
>

export type AgentChatState = {
  phase: 'loading' | 'ready' | 'error' | 'denied'
  header: AgentChatHeader | null
  messages: AgentChatMessage[]
  /** True while the agent works on a turn; the chat is re-read every 2 s while it is and the page is visible. */
  running: boolean
  /** Why the last read failed (loading or refreshing); null when it did not. */
  readFailure: AgentsFailure | null
  sending: boolean
  sendFailure: AgentsFailure | null
}

const INITIAL: AgentChatState = {
  phase: 'loading',
  header: null,
  messages: [],
  running: false,
  readFailure: null,
  sending: false,
  sendFailure: null
}

/**
 * One chat read and written through `agents.chat.read` and `agents.chat.send`, inside the page.
 *
 * - Nothing is requested until the chat is asked for; no send happens by itself.
 * - While the agent is running and the page is visible the chat is re-read every 2 s, never two reads at once, and
 *   rows already shown are never listed again.
 * - Every answer carries the chat it was asked for: one that arrives after a chat switch, a denial or the page going
 *   away is dropped. Timers stop on all of those.
 * - A denied read or send ends the chat view (messages cleared, no retry here or through another route) and tells the
 *   page, which asks the server again what this device may do.
 */
export function useAgentChat(
  host: AgentsHost,
  chatId: string,
  onDenied: () => void
): {
  state: AgentChatState
  send: (text: string) => Promise<boolean>
  retryRead: () => void
} {
  const [state, setState] = useState<AgentChatState>(INITIAL)
  const visible = useDocumentVisible()
  const generation = useRef(0)
  const reading = useRef(false)
  const sending = useRef(false)
  const next = useRef<string | undefined>(undefined)
  const keys = useRef(createSendKeys(newRequestKey))
  const reportDenied = useLatestHandler(onDenied)

  const deny = useCallback(
    (failure: AgentsFailure): void => {
      generation.current += 1
      reading.current = false
      sending.current = false
      next.current = undefined
      setState({ ...INITIAL, phase: 'denied', readFailure: failure })
      reportDenied()
    },
    [reportDenied]
  )

  const read = useCallback(
    (mine: number, first: boolean): void => {
      if (reading.current) {
        return
      }
      reading.current = true
      host
        .call('agents.chat.read', {
          chatId,
          ...(first || next.current === undefined ? {} : { after: next.current }),
          limit: CHAT_PAGE
        })
        .then((view) => {
          if (mine !== generation.current) {
            return
          }
          next.current = view.next
          setState((previous) => ({
            ...previous,
            phase: 'ready',
            header: {
              chatId: view.chatId,
              instanceId: view.instanceId,
              instanceName: view.instanceName,
              name: view.name,
              homeDisplay: view.homeDisplay,
              floorId: view.floorId,
              retiredInto: view.retiredInto,
              role: view.role,
              floorName: view.floorName
            },
            messages: first
              ? mergeChatMessages([], view.messages)
              : mergeChatMessages(previous.messages, view.messages),
            running: view.running,
            readFailure: null
          }))
        })
        .catch((error: unknown) => {
          if (mine !== generation.current) {
            return
          }
          const failure = toAgentsFailure(error)
          if (isDenied(failure)) {
            deny(failure)
            return
          }
          // Keep what is shown; stop refreshing until the person asks again.
          setState((previous) => ({
            ...previous,
            phase: previous.header ? 'ready' : 'error',
            running: false,
            readFailure: failure
          }))
        })
        .finally(() => {
          if (mine === generation.current) {
            reading.current = false
          }
        })
    },
    [host, chatId, deny]
  )

  // A new chat (or host) starts clean: the old chat's rows, cursor, key and timers are gone.
  useEffect(() => {
    const mine = ++generation.current
    reading.current = false
    sending.current = false
    next.current = undefined
    keys.current = createSendKeys(newRequestKey)
    setState(INITIAL)
    read(mine, true)
    return () => {
      generation.current += 1
      reading.current = false
      sending.current = false
    }
  }, [host, chatId, read])

  // Refresh only while the agent is running and the page is visible; each read waits for the one before.
  const refreshing =
    state.phase === 'ready' && state.running && visible && state.readFailure === null
  useEffect(() => {
    if (!refreshing) {
      return
    }
    const mine = generation.current
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = (): void => {
      if (mine !== generation.current) {
        return
      }
      read(mine, false)
      timer = setTimeout(tick, chatPollMs())
    }
    timer = setTimeout(tick, chatPollMs())
    return () => clearTimeout(timer)
  }, [refreshing, read])

  // Coming back to the page while it runs: look right away instead of waiting out the interval.
  const wasVisible = useRef(visible)
  useEffect(() => {
    if (visible && !wasVisible.current && state.phase === 'ready' && state.running) {
      read(generation.current, false)
    }
    wasVisible.current = visible
  }, [visible, state.phase, state.running, read])

  const send = useCallback(
    async (text: string): Promise<boolean> => {
      const body = text.trim()
      if (!body || sending.current || state.phase !== 'ready') {
        return false
      }
      const mine = generation.current
      sending.current = true
      setState((previous) => ({ ...previous, sending: true, sendFailure: null }))
      try {
        await host.call('agents.chat.send', {
          chatId,
          text: body,
          requestKey: keys.current.keyFor(body)
        })
        if (mine !== generation.current) {
          return false
        }
        keys.current.done()
        sending.current = false
        // The agent starts on it now: show it running and read the new rows at once.
        setState((previous) => ({ ...previous, sending: false, running: true }))
        read(mine, false)
        return true
      } catch (error) {
        if (mine !== generation.current) {
          return false
        }
        const failure = toAgentsFailure(error)
        sending.current = false
        if (isDenied(failure)) {
          deny(failure)
          return false
        }
        if (failure.code === 'request_key_conflict') {
          keys.current.done()
        }
        setState((previous) => ({ ...previous, sending: false, sendFailure: failure }))
        return false
      }
    },
    [host, chatId, state.phase, read, deny]
  )

  const retryRead = useCallback((): void => {
    const mine = generation.current
    const first = next.current === undefined
    setState((previous) => ({
      ...previous,
      phase: previous.header ? 'ready' : 'loading',
      readFailure: null
    }))
    read(mine, first)
  }, [read])

  return useMemo(() => ({ state, send, retryRead }), [state, send, retryRead])
}
