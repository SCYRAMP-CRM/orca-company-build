import type {
  ChatNamesStatus,
  ListedChatName
} from '../../../../shared/chat-names/chat-names-contract'
import { useTranslate } from '@/i18n/use-translate'

function byComputer(status: ChatNamesStatus): [string, ListedChatName[]][] {
  const groups = new Map<string, ListedChatName[]>()
  // This computer first, then the others as the CRM lists them.
  const ids = [status.thisDeviceId, ...status.computers.map((computer) => computer.deviceId)]
  for (const id of ids) {
    if (id) {
      groups.set(id, [])
    }
  }
  for (const chat of status.chats) {
    groups.set(chat.deviceId, [...(groups.get(chat.deviceId) ?? []), chat])
  }
  return [...groups]
}

export function ChatNamesList({ status }: { status: ChatNamesStatus }): React.JSX.Element {
  const t = useTranslate()
  const nameOf = (deviceId: string, chats: ListedChatName[]): string =>
    status.computers.find((computer) => computer.deviceId === deviceId)?.name ??
    chats[0]?.computerName ??
    t('web.chatNames.thisComputer', 'This computer')
  return (
    <>
      {byComputer(status).map(([deviceId, chats]) => (
        <section key={deviceId} aria-label={nameOf(deviceId, chats)} className="space-y-2">
          <h2 className="text-sm font-semibold">
            {nameOf(deviceId, chats)}
            {deviceId === status.thisDeviceId ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {t('web.chatNames.thisComputer', 'This computer')}
              </span>
            ) : null}
          </h2>
          {chats.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('web.chatNames.noChats', 'No chats.')}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {chats.map((chat) => (
                <li key={chat.chatId} className="px-3 py-2">
                  <p className="break-words text-sm font-medium">{chat.chatName}</p>
                  <p className="break-words text-xs text-muted-foreground">
                    {chat.workspaceName}
                    {chat.lastActiveAt
                      ? ` · ${new Date(chat.lastActiveAt).toLocaleString()}`
                      : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  )
}
