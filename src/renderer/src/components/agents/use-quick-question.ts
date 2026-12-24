import { useRef, useState } from 'react'
import type { AgentQuickEntry, AgentQuickResult } from '../../../../shared/agents/agents-contract'
import type { QuickScope } from './use-quick-history'
import type { AgentsFailure, FloorOption } from './agents-api'
import { toAgentsFailure } from './agents-api'
import { readChatDraft, writeChatDraft } from './agents-chat-model'
import { newRequestKey } from './agents-model'

export type QuickRoute = 'auto' | 'home' | FloorOption

type Draft = {
  text: string
  route: QuickRoute
  requestKey?: string
  followUp?: string
  retryId?: string
}
type Notice = { draft: Draft } & (
  | { status: 'sending' }
  | { status: 'error'; failure: AgentsFailure }
  | Exclude<AgentQuickResult, { status: 'assigned' }>
)

function isRoute(value: unknown): value is QuickRoute {
  return (
    value === 'auto' ||
    value === 'home' ||
    (!!value &&
      typeof value === 'object' &&
      'id' in value &&
      typeof value.id === 'string' &&
      'name' in value &&
      typeof value.name === 'string')
  )
}

function readDraft(key: string): Draft {
  const saved = readChatDraft(key)
  if (saved) {
    try {
      const draft: unknown = JSON.parse(saved)
      if (
        draft &&
        typeof draft === 'object' &&
        'text' in draft &&
        typeof draft.text === 'string' &&
        'route' in draft &&
        isRoute(draft.route)
      ) {
        return {
          text: draft.text,
          route: draft.route,
          followUp:
            'followUp' in draft && typeof draft.followUp === 'string' ? draft.followUp : undefined,
          retryId:
            'retryId' in draft && typeof draft.retryId === 'string' ? draft.retryId : undefined,
          requestKey:
            'requestKey' in draft && typeof draft.requestKey === 'string'
              ? draft.requestKey
              : undefined
        }
      }
    } catch {
      // Only a complete draft can carry its retry identity across reopen.
    }
  }
  return { text: '', route: 'auto' }
}

function restored(key: string): Notice[] {
  try {
    return Object.keys(window.sessionStorage)
      .filter((k) => k.startsWith(key))
      .map(readDraft)
      .filter((d) => d.text && d.requestKey)
      .map((draft) => ({ draft, status: 'error', failure: { code: 'network', message: '' } }))
  } catch {
    return []
  }
}

export function useQuickQuestion(
  { call, instanceId, viewer }: QuickScope,
  draftKey: string,
  refresh: () => void
) {
  const outbox = `${draftKey}:submitting:`
  const [draft, setDraft] = useState(() => readDraft(draftKey))
  const [notices, setNotices] = useState<Notice[]>(() => restored(outbox))
  const current = useRef(draft)
  const sending = useRef(new Set<string>())
  function save(next: Draft) {
    current.current = next
    setDraft(next)
    writeChatDraft(draftKey, next.text || next.followUp ? JSON.stringify(next) : '')
  }
  function edit(text: string, route: QuickRoute, followUp?: string) {
    save({ text, route, followUp })
  }
  function dismiss(attempt: Draft) {
    writeChatDraft(outbox + attempt.requestKey, '')
    setNotices((all) => all.filter((n) => n.draft.requestKey !== attempt.requestKey))
  }
  async function send(source: Draft, choice?: FloorOption | 'home') {
    const text = source.text.trim()
    if (!text || text.length > 20_000 || (!source.requestKey && current.current !== source)) {
      return
    }
    const requestKey = (!choice && source.requestKey) || newRequestKey()
    if (sending.current.has(requestKey)) {
      return
    }
    sending.current.add(requestKey)
    const route = choice ?? source.route
    const attempt: Draft = {
      text,
      requestKey,
      route,
      followUp: choice ? undefined : source.followUp,
      retryId: source.retryId
    }
    writeChatDraft(outbox + requestKey, JSON.stringify(attempt))
    if (choice) {
      dismiss(source)
    }
    if (current.current === source) {
      save({ text: '', route: 'auto' })
    }
    function replace(notice: Notice) {
      setNotices((all) => [...all.filter((n) => n.draft.requestKey !== requestKey), notice])
    }
    replace({ status: 'sending', draft: attempt })
    try {
      const result = await call('agents.quick.ask', {
        instanceId,
        viewer,
        text,
        requestKey,
        followUp: attempt.followUp,
        retryId: attempt.retryId,
        ...(route === 'home' ? { home: true } : route === 'auto' ? {} : { floorId: route.id })
      })
      if (result.status === 'clarify') {
        replace({ ...result, draft: attempt })
      } else {
        dismiss(attempt)
      }
    } catch (error) {
      replace({ status: 'error', draft: attempt, failure: toAgentsFailure(error) })
    }
    sending.current.delete(requestKey)
    refresh()
  }
  function retry(row: AgentQuickEntry) {
    return send({
      text: row.text,
      route: 'auto',
      requestKey: row.requestKey,
      retryId: row.assignmentId
    })
  }
  return { draft, notices, edit, send, retry, dismiss }
}
