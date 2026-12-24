import { defaultUiFamily, uiFamily } from '@/app-shell/appearance/app-font-family'
import type React from 'react'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { DEFAULT_APP_FONT_FAMILY } from '../../../../../../shared/app-lifecycle/appearance/app-font-family'
import { FontAutocomplete } from './FontAutocomplete'

type AppFontFamilyControlProps = {
  value: string
  suggestions: string[]
  updateSettings: (updates: Partial<GlobalSettings>) => void
  onRequestSuggestions?: () => void
}

export function AppFontFamilyControl({
  value,
  suggestions,
  updateSettings,
  onRequestSuggestions
}: AppFontFamilyControlProps): React.JSX.Element {
  return (
    <FontAutocomplete
      value={uiFamily(value)}
      suggestions={
        defaultUiFamily() === DEFAULT_APP_FONT_FAMILY
          ? suggestions
          : [...new Set(suggestions.map(uiFamily))]
      }
      placeholder={defaultUiFamily()}
      // Why blur: the IDE font cannot be empty, so committing per keystroke refilled a cleared field mid-search.
      commitMode="blur"
      fallbackValue={DEFAULT_APP_FONT_FAMILY}
      onRequestSuggestions={onRequestSuggestions}
      onChange={(next) => updateSettings({ appFontFamily: next })}
    />
  )
}
