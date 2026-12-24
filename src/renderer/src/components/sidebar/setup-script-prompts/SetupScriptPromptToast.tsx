import React from 'react'
import { toast } from 'sonner'
import { Trans } from 'react-i18next'
import { i18n } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'

type SavedInFloorSettingsToastProps = {
  onOpenSettings: () => void
}

function SavedInFloorSettingsToast({
  onOpenSettings
}: SavedInFloorSettingsToastProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <span>
      <Trans
        i18n={i18n}
        defaults={t(
          'auto.components.sidebar.SetupScriptPromptCard.savedInProjectSettings',
          "Saved in this <settings>floor's settings</settings>"
        )}
        components={{
          settings: (
            <button
              type="button"
              className="rounded-sm font-medium underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              onClick={onOpenSettings}
            />
          )
        }}
      />
    </span>
  )
}

export function showSavedInFloorSettingsToast(input: {
  onOpenSettings: () => void
  description?: React.ReactNode
}): void {
  // Save confirmation links back to the exact local setup editor just changed.
  toast.success(<SavedInFloorSettingsToast onOpenSettings={input.onOpenSettings} />, {
    description: input.description
  })
}
