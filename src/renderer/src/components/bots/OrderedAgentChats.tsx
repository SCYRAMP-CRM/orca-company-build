import { sidebarChatTitle } from './BotSidebarChatGroup'
import { useRef, useState, type ReactNode } from 'react'
import {
  SidebarOrder,
  WithOrderGrip,
  useTouchOrderEnabled
} from '@/components/sidebar/SidebarOrder'

type ChatRow = { id: string; name: string; content: ReactNode }

export function orderedChatRow(
  chat: Parameters<typeof sidebarChatTitle>[1],
  t: Parameters<typeof sidebarChatTitle>[0],
  content: ReactNode
): ChatRow {
  return { id: chat.chatId, name: sidebarChatTitle(t, chat), content }
}

export function orderedChatRows(rows: ChatRow[], stored: string[]): ChatRow[] {
  const left = new Map(rows.map((row) => [row.id, row]))
  const result: ChatRow[] = []
  for (const id of stored) {
    const row = left.get(id)
    if (row) {
      result.push(row)
      left.delete(id)
    }
  }
  return [...result, ...left.values()]
}

function previousOrder(key: string): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(raw)) {
      return raw.filter((v): v is string => typeof v === 'string')
    }
  } catch {
    // The host order remains usable without browser storage.
  }
  return []
}

// This is a local display preference. Never change the primary chat, its
// assignment, the target of a merge, or the order of anyone else's chats.
export function OrderedAgentChats({
  scope,
  rows
}: {
  scope: string
  rows: ChatRow[]
}): React.JSX.Element {
  const touch = useTouchOrderEnabled()
  const list = useRef<HTMLDivElement>(null)
  const storageKey = `orca.chat-row-order.v1:${scope}`
  const [preference, setPreference] = useState(() => previousOrder(storageKey))
  const sorted = orderedChatRows(rows, preference)
  const keys = sorted.map((row) => row.id)
  const lanes = touch
    ? [
        {
          keys,
          save: async (from: number, to: number) => {
            const moved = keys[from]
            if (!moved || to < 0 || to >= keys.length) {
              return
            }
            const next = keys.filter((id) => id !== moved)
            next.splice(to, 0, moved)
            localStorage.setItem(storageKey, JSON.stringify(next))
            setPreference(next)
          }
        }
      ]
    : []
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      ref={(node) => {
        list.current = node?.closest<HTMLDivElement>('[data-bot-sidebar-list]') ?? node
      }}
    >
      <SidebarOrder lanes={lanes} revision={JSON.stringify([scope, touch, keys])} list={list}>
        {sorted.map((row) => (
          <WithOrderGrip key={row.id} rowKey={row.id} name={row.name}>
            {row.content}
          </WithOrderGrip>
        ))}
      </SidebarOrder>
    </div>
  )
}
