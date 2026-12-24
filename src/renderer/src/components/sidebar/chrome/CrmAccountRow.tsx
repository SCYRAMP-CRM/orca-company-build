import { useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useCrmBrowserProfile, type CrmBrowserProfile } from '@/web/routes/crm-profile-store'

export function CrmAccountView({
  profile,
  compact = false
}: {
  profile: CrmBrowserProfile
  compact?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null)
  const showPhoto = profile.photoUrl && failedPhoto !== profile.photoUrl
  const label = t('web.crm.account.signedInAs', 'Signed in as {{name}}', {
    name: profile.displayName
  })
  const avatar = (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-worktree-sidebar-accent text-xs font-semibold text-worktree-sidebar-accent-foreground"
    >
      {showPhoto ? (
        <img
          src={profile.photoUrl}
          alt=""
          className="size-full object-cover"
          onError={() => setFailedPhoto(profile.photoUrl ?? null)}
        />
      ) : (
        profile.initials
      )}
    </span>
  )
  const link = (
    <a
      href="/orca-session"
      aria-label={label}
      data-crm-account-row=""
      data-compact={compact ? '' : undefined}
      className={
        compact
          ? 'grid size-10 shrink-0 place-items-center rounded-md text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring'
          : 'flex min-h-12 min-w-0 items-center gap-2 border-t border-worktree-sidebar-border px-3 py-2 text-worktree-sidebar-foreground hover:bg-worktree-sidebar-accent focus-visible:outline-2 focus-visible:outline-ring'
      }
    >
      {avatar}
      {compact ? null : (
        <span className="min-w-0 truncate text-sm font-medium">{profile.displayName}</span>
      )}
    </a>
  )
  return compact ? (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  ) : (
    link
  )
}

export function CrmAccountRow(): React.JSX.Element | null {
  const profile = useCrmBrowserProfile()
  return profile ? <CrmAccountView profile={profile} /> : null
}

export function CrmAccountCompact(): React.JSX.Element | null {
  const profile = useCrmBrowserProfile()
  return profile ? <CrmAccountView profile={profile} compact /> : null
}
