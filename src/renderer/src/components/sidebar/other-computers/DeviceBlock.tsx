import React, { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { DeviceSection } from '../../../../../shared/chat-names/devices-view'
import { AddressEditor } from './ComputerAddressEditor'
import { OtherComputerChatRow } from './OtherComputerChatRow'
import { RemoteGroupHeader } from './RemoteGroupHeader'

function DeviceFloorGroup({
  deviceId,
  floor
}: {
  deviceId: string
  floor: DeviceSection['projects'][number]
}): React.JSX.Element {
  const t = useTranslate()
  const collapsedGroups = useAppStore((s) => s.collapsedGroups)
  const toggle = useAppStore((s) => s.toggleCollapsedGroup)
  const floorKey = `remote-device:${deviceId}:${floor.key}`
  return (
    <div data-device-project={floor.projectName ?? ''}>
      <RemoteGroupHeader
        rowKey={floorKey}
        name={floor.projectName ?? t('web.chatListView.noProject', 'No floor name')}
        count={floor.chats.length}
        collapsed={collapsedGroups.has(floorKey)}
        onToggle={() => toggle(floorKey)}
      />
      {collapsedGroups.has(floorKey)
        ? null
        : floor.workspaces.map((workspace) => {
            const key = `${floorKey}:ws:${workspace.name}`
            return (
              <div key={workspace.key} data-device-workspace={workspace.name}>
                <RemoteGroupHeader
                  rowKey={key}
                  name={workspace.name}
                  count={workspace.chats.length}
                  collapsed={collapsedGroups.has(key)}
                  nested
                  onToggle={() => toggle(key)}
                />
                {collapsedGroups.has(key)
                  ? null
                  : workspace.chats.map((chat) => (
                      <OtherComputerChatRow key={chat.key} chat={chat} inProject nested />
                    ))}
              </div>
            )
          })}
    </div>
  )
}

/** One other computer in the Devices view: its name, then its Floors, workspaces and chats. */
export function DeviceBlock({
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
          <DeviceFloorGroup key={floor.key} deviceId={section.deviceId} floor={floor} />
        ))
      )}
    </div>
  )
}
