import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Monitor } from 'lucide-react'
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
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import {
  groupChatsByDevice,
  type ChatListView,
  type DeviceSection
} from '../../../../../shared/chat-names/devices-view'
import { CrmAccount } from './CrmAccount'
import { OtherComputerChatRow } from './OtherComputerChatRow'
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

function DeviceBlock({
  section,
  saveAddress
}: {
  section: DeviceSection
  saveAddress: (deviceId: string, address: string | null) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const [collapsed, setCollapsed] = useState(false)
  const Chevron = collapsed ? ChevronRight : ChevronDown
  return (
    <div
      data-device-section={section.deviceId}
      data-device-state={section.state}
      className="border-b border-worktree-sidebar-border pb-1"
    >
      <div className="flex items-start">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={section.computerName}
          onClick={() => setCollapsed((current) => !current)}
          className="flex size-9 shrink-0 items-center justify-center text-worktree-sidebar-foreground/70 pointer-coarse:size-11"
        >
          <Chevron aria-hidden className="size-3.5" />
        </button>
        <ul className="min-w-0 flex-1">
          <AddressEditor
            computer={{
              deviceId: section.deviceId,
              computerName: section.computerName,
              address: section.address,
              state: section.state === 'this-pc' ? 'open' : section.state,
              lastSyncAt: null
            }}
            onSave={saveAddress}
          />
        </ul>
        <span className="shrink-0 px-2 pt-2.5 text-[11px] text-worktree-sidebar-foreground/60">
          {section.chatCount}
        </span>
      </div>
      {collapsed || section.address ? null : (
        <p className="px-3 pb-1 text-[11px] text-worktree-sidebar-foreground/60">
          {t('web.chatNames.saveAddressHint', 'To open these chats, save its address.')}
        </p>
      )}
      {collapsed ? null : section.chatCount === 0 ? (
        <p className="px-3 pb-1 text-[12px] text-worktree-sidebar-foreground/70">
          {t('web.chatListView.noThreads', 'No threads from this computer yet.')}
        </p>
      ) : (
        section.projects.map((floor) => (
          <div
            key={floor.projectName === null ? '' : floor.key}
            data-device-project={floor.projectName ?? ''}
          >
            <div
              data-device-project-name=""
              className="truncate px-3 pt-1 text-[11px] font-semibold text-worktree-sidebar-foreground/70"
            >
              {floor.projectName ?? t('web.chatListView.noProject', 'No floor name')}
            </div>
            {floor.chats.map((chat) => (
              <OtherComputerChatRow key={chat.key} chat={chat} inProject />
            ))}
          </div>
        ))
      )}
    </div>
  )
}

/** Devices view, below this computer's own list: each other computer with its projects and their
 *  threads. Online or offline like the "Other computers" block: the same rows, greyed when the
 *  computer does not answer. */
export function OtherDevices({
  directoryTerm = ''
}: {
  directoryTerm?: string
} = {}): React.JSX.Element | null {
  const t = useTranslate()
  const model = useOtherComputerChats()
  const status = useChatNamesStatus()
  const account = status?.signIn
  const thisName = useThisComputerName()
  const sections = useMemo(
    () =>
      groupChatsByDevice({
        thisDeviceId: status?.thisDeviceId ?? null,
        thisComputerName: thisName ?? '',
        chats: directoryTerm
          ? model.chats.filter((chat) => matchesDirectoryName(chat.projectName, directoryTerm))
          : model.chats,
        computers: model.computers
      }).filter((section) => !section.thisPc && (!directoryTerm || section.chatCount > 0)),
    [status?.thisDeviceId, thisName, model.chats, model.computers, directoryTerm]
  )
  if (!isWebClientLocation() || !model.ready || (directoryTerm && sections.length === 0)) {
    return null
  }
  return (
    <section
      data-other-devices=""
      aria-label={t('web.chatListView.otherDevices', 'Other devices')}
      className={cn(
        'worktree-sidebar-scrollbar flex shrink-0 flex-col overflow-y-auto border-t border-worktree-sidebar-border',
        account ? 'max-h-[60%]' : 'max-h-[45%]'
      )}
    >
      {account && status ? <CrmAccount status={status} /> : null}
      {!model.connected ? (
        account ? null : (
          <p className="px-3 py-2 text-[12px] text-worktree-sidebar-foreground/70">
            {t(
              'web.otherComputers.notConnected',
              'Connect this computer to see the chats of your other computers here.'
            )}
          </p>
        )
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
 *  this, because it has nowhere else to sign in. */
export function CrmSidebarBlock(): React.JSX.Element | null {
  return useChatNamesStatus()?.signIn ? <OtherDevices /> : null
}

/** Below the project list: the other devices, in the Devices view only. */
export function ChatListViewTail({
  directoryTerm
}: {
  directoryTerm?: string
} = {}): React.JSX.Element | null {
  const view = useChatListView()
  // With a CRM sign-in they are in the block at the foot of the sidebar instead.
  const account = useChatNamesStatus()?.signIn
  return view === 'devices' && !account ? <OtherDevices directoryTerm={directoryTerm} /> : null
}
