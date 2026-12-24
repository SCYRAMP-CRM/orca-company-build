import React, { useState } from 'react'
import { Monitor } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { OtherComputerGroup } from '../../../../../shared/chat-names/other-computer-chats'

/** One computer's line in the Devices view: its name, whether it answers, and the control that saves where its
 *  Orca opens. The address stays on this computer and is never sent to the CRM. */
export function AddressEditor({
  computer,
  onSave
}: {
  computer: OtherComputerGroup
  onSave: (deviceId: string, address: string | null) => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(computer.address ?? '')
  const [failed, setFailed] = useState(false)
  const label =
    computer.state === 'open'
      ? t('web.otherComputers.stateOpen', 'Reachable')
      : computer.state === 'checking'
        ? t('web.otherComputers.stateChecking', 'Checking')
        : computer.state === 'no-address'
          ? t('web.otherComputers.stateNoAddress', 'No address saved')
          : t('web.otherComputers.stateOffline', 'Offline')
  return (
    <li className="px-2 py-1" data-other-computer={computer.deviceId}>
      <div className="flex min-h-9 items-center gap-2 text-[12px] pointer-coarse:min-h-11">
        <Monitor aria-hidden className="size-3.5 shrink-0 text-worktree-sidebar-foreground/60" />
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{computer.computerName}</span>
          <span className="text-worktree-sidebar-foreground/60"> · {label}</span>
        </span>
        <button
          type="button"
          className="min-h-9 shrink-0 rounded px-2 text-[12px] underline-offset-2 hover:underline pointer-coarse:min-h-11"
          aria-expanded={open}
          onClick={() => {
            setValue(computer.address ?? '')
            setFailed(false)
            setOpen((current) => !current)
          }}
        >
          {t('web.otherComputers.addressButton', 'Address')}
        </button>
      </div>
      {open ? (
        <form
          className="flex flex-col gap-1.5 pb-1"
          onSubmit={(event) => {
            event.preventDefault()
            void onSave(computer.deviceId, value.trim() || null).then((saved) => {
              setFailed(!saved)
              setOpen(!saved)
            })
          }}
        >
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label={t('web.otherComputers.addressLabel', 'Address of {{name}}', {
              name: computer.computerName
            })}
            placeholder={t(
              'web.otherComputers.addressPlaceholder',
              'https://name.tailnet.ts.net:16788'
            )}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            className="min-h-10 w-full rounded-md border border-worktree-sidebar-border bg-transparent px-2 text-[13px] pointer-coarse:min-h-11"
          />
          {failed ? (
            <p role="alert" className="text-[11px] text-destructive">
              {t('web.otherComputers.addressInvalid', 'That is not a web address.')}
            </p>
          ) : null}
          <button
            type="submit"
            className="min-h-10 rounded-md bg-worktree-sidebar-foreground/10 px-2 text-[13px] font-medium pointer-coarse:min-h-11"
          >
            {t('web.otherComputers.addressSave', 'Save address')}
          </button>
        </form>
      ) : null}
    </li>
  )
}
