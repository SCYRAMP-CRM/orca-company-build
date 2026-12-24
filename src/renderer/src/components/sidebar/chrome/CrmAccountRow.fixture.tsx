import { useState } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CrmAccountView } from './CrmAccountRow'
import type { CrmBrowserProfile } from '@/web/routes/crm-profile-store'

const alice: CrmBrowserProfile = {
  displayName: 'Example CRM User',
  initials: 'EC',
  epoch: 'a'.repeat(32),
  storageScope: 'a'.repeat(64)
}

const bob: CrmBrowserProfile = {
  displayName: 'Example Second User',
  initials: 'ES',
  epoch: 'b'.repeat(32),
  storageScope: 'b'.repeat(64)
}

function Expanded({ profile }: { profile: CrmBrowserProfile }): React.JSX.Element {
  return (
    <div className="flex h-56 w-[260px] flex-col bg-worktree-sidebar">
      <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm text-muted-foreground">
        <p>Example projects</p>
        <p>Example chats</p>
      </div>
      <CrmAccountView profile={profile} />
    </div>
  )
}

function SwitchExample(): React.JSX.Element {
  const [profile, setProfile] = useState(alice)
  return (
    <div>
      <button type="button" onClick={() => setProfile(bob)}>
        Switch synthetic user
      </button>
      <Expanded profile={profile} />
    </div>
  )
}

export const expanded = defineFixture({
  width: 320,
  render: () => <Expanded profile={alice} />
})

export const switched = defineFixture({
  width: 320,
  render: () => <SwitchExample />,
  interact: async (frame) => {
    frame.querySelector<HTMLButtonElement>('button')?.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
})

export const compact = defineFixture({
  width: 320,
  render: () => (
    <TooltipProvider>
      <div className="flex h-16 items-center bg-shell-frame px-3">
        <CrmAccountView profile={alice} compact />
        <span className="ml-3 text-sm text-muted-foreground">Example bottom controls</span>
      </div>
    </TooltipProvider>
  ),
  interact: async (frame) => {
    frame.querySelector<HTMLAnchorElement>('[data-crm-account-row]')?.focus()
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
})
