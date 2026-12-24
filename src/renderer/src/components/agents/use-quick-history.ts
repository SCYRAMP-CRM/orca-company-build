import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AgentQuickEntry,
  AgentQuickInput,
  AgentsWhoami
} from '../../../../shared/agents/agents-contract'
import type { AgentsCall } from './agents-api'
import { agentReadAccess } from '../../../../shared/agents/agents-access-refresh'
import { useDocumentVisible } from './use-document-visible'

export type QuickScope = {
  call: AgentsCall
  instanceId: string
  viewer: NonNullable<AgentQuickInput['viewer']>
}

export function useQuickHistory(call: AgentsCall, instanceId: string, actor: AgentsWhoami) {
  const [history, setHistory] = useState<{
    rows: AgentQuickEntry[]
    more: boolean
    floors: string[]
  } | null>(null)
  const [error, setError] = useState(false)
  const [pages, setPages] = useState(1)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  const visible = useDocumentVisible()
  const cursor = useRef(0)
  const { userId, organizationId } = actor
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const viewer = { userId, organizationId }
    let refreshing = 0
    async function read() {
      let busy = false
      try {
        const rows: AgentQuickEntry[] = []
        let next: string | undefined
        let floors: string[] = []
        for (let i = 0; i < pages; i++) {
          const page = await call('agents.quick.list', {
            instanceId,
            viewer,
            limit: 16,
            cursor: next
          })
          if (stopped) {
            return
          }
          rows.push(...page.items)
          floors = page.allowedFloors
          next = page.nextCursor
          if (!next) {
            break
          }
        }
        const outstanding = next
          ? (await call('agents.quick.list', { instanceId, viewer, outstanding: true, limit: 200 }))
              .items
          : rows
        if (stopped) {
          return
        }
        const ids = new Set(rows.map((row) => row.assignmentId))
        rows.push(...outstanding.filter((row) => !ids.has(row.assignmentId)))
        refreshing = 0
        setHistory({ rows, more: Boolean(next), floors })
        setError(false)
        const pending = rows.filter((row) => row.state === 'pending' || row.state === 'unknown')
        busy = pending.length > 0
        const batch = Array.from(
          { length: Math.min(pending.length, 6) },
          (_, index) => pending[(cursor.current + index) % pending.length]!
        )
        cursor.current += batch.length
        const results = await Promise.allSettled(
          batch.map((row) =>
            call('agents.quick.status', { instanceId, viewer, assignmentId: row.assignmentId })
          )
        )
        if (stopped) {
          return
        }
        if (
          results.some(
            (r) =>
              r.status === 'fulfilled' &&
              (r.value.status === 'complete' || r.value.status === 'failed')
          )
        ) {
          refresh()
          return
        }
        if (results.some((r) => r.status === 'rejected')) {
          setError(true)
        }
      } catch (error) {
        if (!stopped) {
          setHistory(null)
          if (agentReadAccess(error) === 'refreshing' && refreshing < 3) {
            refreshing += 1
            setError(false)
            timer = setTimeout(() => void read(), 250 * refreshing)
            return
          }
          setError(true)
        }
      }
      if (!stopped) {
        timer = setTimeout(() => void read(), busy ? 1400 : 4000)
      }
    }
    if (visible) {
      void read()
    }
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      stopped = true
      clearTimeout(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [call, instanceId, userId, organizationId, pages, revision, refresh, visible])
  return { history: visible ? history : null, error, refresh, more: () => setPages((n) => n + 1) }
}
