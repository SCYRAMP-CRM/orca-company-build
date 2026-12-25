import React, { useEffect } from 'react'
import { MonitorOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { computerOrcaUrl } from '../../../../../shared/chat-names/computer-address'
import { setPickedRemoteChat, usePickedRemoteChat } from './remote-chat-notice-store'
import { useOtherComputerChats } from './use-other-computer-chats'

/** Over the main area: the picked chat of another computer and why it is not open here. */
export function RemoteChatNotice(): React.JSX.Element | null {
  const picked = usePickedRemoteChat()
  return picked ? <PickedChat chatKey={picked} /> : null
}

function PickedChat({ chatKey }: { chatKey: string }): React.JSX.Element | null {
  const t = useTranslate()
  const chat = useOtherComputerChats().chats.find((entry) => entry.key === chatKey)

  // Opening anything of this computer puts the notice away.
  useEffect(
    () =>
      useAppStore.subscribe((state, before) => {
        if (
          state.activeWorktreeId !== before.activeWorktreeId ||
          state.activeView !== before.activeView ||
          state.activeTabId !== before.activeTabId
        ) {
          setPickedRemoteChat(null)
        }
      }),
    []
  )
  useEffect(() => {
    const close = (event: PointerEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      // The sidebar's own controls stay usable; picking a chat or workspace of this computer closes.
      if (
        target?.closest('[data-worktree-card-surface], [data-bot-sidebar-chat], [data-bot-quick]')
      ) {
        setPickedRemoteChat(null)
      }
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [])

  if (!chat) {
    return null
  }
  const computer = chat.computerName
  const why =
    chat.state === 'no-address'
      ? t(
          'web.remoteChat.noAddress',
          'No address is saved for {{computer}}. Save it under your sign-in at the foot of the sidebar.',
          { computer }
        )
      : chat.state === 'checking'
        ? t('web.remoteChat.checking', 'Checking whether {{computer}} answers.', { computer })
        : t('web.remoteChat.noAnswer', '{{computer}} does not answer at its saved address.', {
            computer
          })
  return (
    <div
      data-remote-chat-notice={chat.state}
      role="region"
      aria-label={chat.chatName}
      className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-background p-6 text-center text-foreground"
    >
      <MonitorOff aria-hidden className="size-8 shrink-0 text-muted-foreground" />
      <h2 className="max-w-full break-words text-base font-semibold">{chat.chatName}</h2>
      <p className="max-w-full break-words text-xs text-muted-foreground">
        {t('web.remoteChat.where', '{{workspace}} on {{computer}}', {
          workspace: chat.workspaceName,
          computer
        })}
      </p>
      {chat.state === 'open' && chat.address ? (
        <Button asChild size="sm">
          <a
            href={`${computerOrcaUrl(chat.address)}?openChat=${encodeURIComponent(chat.chatId)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('web.remoteChat.open', 'Open on {{computer}}', { computer })}
          </a>
        </Button>
      ) : (
        <>
          <p role="status" className="max-w-md text-sm font-medium">
            {t(
              'web.remoteChat.needsHeadscale',
              'This chat is on {{computer}}. It cannot be used until Headscale is on.',
              { computer }
            )}
          </p>
          <p className="max-w-md text-xs text-muted-foreground">{why}</p>
        </>
      )}
      <Button size="sm" variant="outline" onClick={() => setPickedRemoteChat(null)}>
        {t('web.remoteChat.close', 'Close')}
      </Button>
    </div>
  )
}
