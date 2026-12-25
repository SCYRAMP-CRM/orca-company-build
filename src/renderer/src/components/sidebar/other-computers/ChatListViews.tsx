import React, { useMemo, useState } from 'react'
import { ChevronDown, Monitor } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { HeaderLayout } from '../SidebarHeaderMore'
import { useTouchKeyDevice } from '@/lib/phone-layout/phone-layout'
import { onWebViewWindowChange } from '@/lib/phone-layout/web-view-window'
import { matchesDirectoryName } from '../directory/filter-lists'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { ChatNamesStatus } from '../../../../../shared/chat-names/chat-names-contract'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  groupChatsByDevice,
  type ChatListView
} from '../../../../../shared/chat-names/devices-view'
import { isAgentChat } from '../../../../../shared/chat-names/other-computer-tree'
import { CrmAccount } from './CrmAccount'
import { DeviceBlock } from './DeviceBlock'
import { useAgentsTabShown } from './use-agents-tab-shown'
import { AddressEditor } from './ComputerAddressEditor'
import { useChatNamesStatus, useThisComputerName } from './chat-names-store'
import { setChatListView, useChatListView } from './chat-list-view-store'
import { useOtherComputerChats } from './use-other-computer-chats'

export function useSidebarHeaderLayout(ref: React.RefObject<HTMLElement | null>): HeaderLayout {
  const touch = useTouchKeyDevice()
  const [layout, setLayout] = useState<HeaderLayout>('desktop')
  const restoreFocus = React.useRef(false)
  React.useLayoutEffect(() => {
    const sidebar = ref.current
    if (!sidebar || !isWebClientLocation()) {
      return
    }
    if (restoreFocus.current) {
      restoreFocus.current = false
      sidebar
        .querySelector<HTMLElement>(
          '[data-chat-list-view-trigger], [data-chat-list-view-option][aria-checked="true"]'
        )
        ?.focus({ preventScroll: true })
    }
    const measure = () => {
      // Desktop mode can lay out a phone drawer at over 800 CSS pixels.
      const width = sidebar.getBoundingClientRect().width
      const scale = touch ? window.visualViewport?.scale || 1 : 1
      const available = width * scale
      const metrics = getComputedStyle(sidebar)
      const target =
        Number.parseFloat(metrics.getPropertyValue('--orca-touch-size')) || (touch ? 44 : 28)
      // The 5.8em selector uses the larger of the 12px caption and the scaled phone size.
      const unit = Number.parseFloat(metrics.getPropertyValue('--orca-unit')) || 1
      const caption = Math.ceil(5.8 * 12 * Math.max(1, unit))
      const next = (touch ? available > 400 : width >= 240)
        ? 'desktop'
        : width >= caption + 5 * target
          ? 'full'
          : width >= caption + 3 * target
            ? 'search'
            : 'more'
      if (width && layout !== next) {
        restoreFocus.current =
          (layout === 'desktop' || next === 'desktop') &&
          Boolean(
            document.activeElement?.closest(
              '[data-chat-list-view-trigger], [data-chat-list-view-switch], [data-chat-list-view-menu]'
            )
          )
        setLayout(next)
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(sidebar)
    const stop = onWebViewWindowChange(measure)
    return () => {
      observer.disconnect()
      stop()
    }
  }, [ref, touch, layout])
  return layout
}

function useViewLabels(): Record<ChatListView, string> {
  const t = useTranslate()
  return {
    projects: t('web.chatListView.projects', 'Floors'),
    devices: t('web.chatListView.devices', 'Devices')
  }
}

export function useChatListViewLabel(): string {
  const labels = useViewLabels()
  const view = useChatListView()
  return labels[view]
}

export function ChatListViewSwitch({
  compact = false
}: {
  compact?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const view = useChatListView()
  const labels = useViewLabels()
  if (!isWebClientLocation()) {
    return null
  }
  const options: { value: ChatListView; label: string }[] = [
    { value: 'projects', label: labels.projects },
    { value: 'devices', label: labels.devices }
  ]
  const label = t('web.chatListView.label', 'Arrange the chat list by')
  if (compact) {
    return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost-inset"
            size="sm"
            data-chat-list-view-trigger=""
            data-view={view}
            aria-label={`${label} ${labels[view]}`}
            className="min-w-0"
          >
            <span className="truncate font-semibold">{labels[view]}</span>
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8} data-chat-list-view-menu="">
          <DropdownMenuRadioGroup value={view} aria-label={label}>
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                indicator="check"
                data-chat-list-view-option={option.value}
                onSelect={() => setChatListView(option.value)}
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-chat-list-view-switch=""
      data-view={view}
      className="mx-2 mb-1 mt-1 flex shrink-0 gap-0.5 rounded-lg bg-worktree-sidebar-foreground/10 p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={view === option.value}
          data-chat-list-view-option={option.value}
          onClick={() => setChatListView(option.value)}
          className={cn(
            'min-h-8 pointer-coarse:min-h-11 flex-1 rounded-md px-2 text-[13px] font-medium text-worktree-sidebar-foreground/70',
            view === option.value &&
              'bg-worktree-sidebar text-worktree-sidebar-foreground shadow-xs'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function ThisPcHeader(): React.JSX.Element | null {
  const t = useTranslate()
  const name = useThisComputerName()
  if (!name) {
    return null
  }
  return (
    <div
      data-device-section="this-pc"
      className="flex min-h-9 shrink-0 items-center gap-2 border-y border-worktree-sidebar-border px-3 text-[12px] text-worktree-sidebar-foreground"
    >
      <Monitor aria-hidden className="size-3.5 shrink-0 text-worktree-sidebar-foreground/60" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{name}</span>
        <span className="text-worktree-sidebar-foreground/60">
          {' · '}
          {t('web.chatListView.thisComputer', 'This computer')}
        </span>
      </span>
    </div>
  )
}

/** Above the project list: the switch, then (Devices only) this computer's device header. Projects has no
 *  block of its own: the other computers' threads are in the list. The list below it is the same component in both views, so what is open,
 *  selected or scrolled stays. */
export function ChatListViewHead({ compact = false }: { compact?: boolean }): React.JSX.Element {
  const view = useChatListView()
  const web = isWebClientLocation()
  return (
    <>
      {compact ? null : <ChatListViewSwitch />}
      {web && view === 'devices' ? <ThisPcHeader /> : null}
    </>
  )
}

/** Devices view, below this computer's own list: each other computer with its Floors, their workspaces
 *  and chats. Agent chats are under the Agents tab. */
export function OtherDevices({
  directoryTerm = ''
}: {
  directoryTerm?: string
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const model = useOtherComputerChats()
  const status = useChatNamesStatus()
  const account = status?.signIn
  const agentsTab = useAgentsTabShown()
  const thisName = useThisComputerName()
  const sections = useMemo(() => {
    const floorChats = agentsTab ? model.chats.filter((chat) => !isAgentChat(chat)) : model.chats
    return groupChatsByDevice({
      thisDeviceId: status?.thisDeviceId ?? null,
      thisComputerName: thisName ?? '',
      chats: directoryTerm
        ? floorChats.filter((chat) => matchesDirectoryName(chat.projectName, directoryTerm))
        : floorChats,
      computers: model.computers
    }).filter((section) => !section.thisPc && (!directoryTerm || section.chatCount > 0))
  }, [status?.thisDeviceId, thisName, agentsTab, model.chats, model.computers, directoryTerm])
  if (!isWebClientLocation() || !model.ready || (directoryTerm && sections.length === 0)) {
    return null
  }
  return (
    <section
      data-other-devices=""
      aria-label={t('web.chatListView.otherDevices', 'Other devices')}
      className="worktree-sidebar-scrollbar flex max-h-[60%] shrink-0 flex-col overflow-y-auto border-t border-worktree-sidebar-border"
    >
      {!model.connected ? (
        <p className="px-3 py-2 text-[12px] text-worktree-sidebar-foreground/70">
          {account
            ? t('web.otherComputers.signInBelow', 'Sign in below to see your other computers.')
            : t(
                'web.otherComputers.notConnected',
                'Connect this computer to see the chats of your other computers here.'
              )}
        </p>
      ) : sections.length === 0 ? (
        <p className="px-3 py-2 text-[12px] text-worktree-sidebar-foreground/70">
          {account
            ? t('web.otherComputers.noneSignedIn', 'No chats from other computers yet.')
            : t(
                'web.otherComputers.none',
                'No chats from other computers yet. Connect another computer with a code.'
              )}
        </p>
      ) : (
        sections.map((section) => (
          <DeviceBlock key={section.deviceId} section={section} saveAddress={model.saveAddress} />
        ))
      )}
    </section>
  )
}

/** At the foot of the sidebar, whichever list is showing: only an Orca with its own CRM sign-in has
 *  this, because it has nowhere else to sign in. Small: the sign-in and each computer's address; the
 *  chats themselves are in the Agents and Floors tabs. */
export function CrmSidebarBlock(): React.JSX.Element | null {
  const status = useChatNamesStatus()
  return status?.signIn ? <CrmBlock status={status} /> : null
}

function CrmBlock({ status }: { status: ChatNamesStatus }): React.JSX.Element {
  const model = useOtherComputerChats()
  // The Devices view has each address on its computer's line.
  const view = useChatListView()
  return (
    <section
      data-crm-block=""
      className="worktree-sidebar-scrollbar flex max-h-[45%] shrink-0 flex-col overflow-y-auto border-t border-worktree-sidebar-border"
    >
      <CrmAccount status={status} />
      {view !== 'devices' && model.connected && model.computers.length > 0 ? (
        <ul className="px-1 pb-1">
          {model.computers.map((computer) => (
            <AddressEditor key={computer.deviceId} computer={computer} onSave={model.saveAddress} />
          ))}
        </ul>
      ) : null}
    </section>
  )
}

/** Below the project list: the other devices, in the Devices view only. */
export function ChatListViewTail({
  directoryTerm
}: {
  directoryTerm?: string
} = {}): React.JSX.Element | null {
  const view = useChatListView()
  return view === 'devices' ? <OtherDevices directoryTerm={directoryTerm} /> : null
}
