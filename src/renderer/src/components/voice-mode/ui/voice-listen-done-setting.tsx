import { useId } from 'react'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'

export function VoiceListenDoneSetting({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <div className="flex items-start gap-2 py-1">
      <div className="min-w-0 flex-1 space-y-0.5">
        <label htmlFor={id} className="block text-xs font-medium">
          {t('components.voiceMode.speech.listenDone', 'Hey Ryan and Done')}
        </label>
        <p id={`${id}-note`} className="text-xs text-muted-foreground">
          {t(
            'components.voiceMode.speech.listenDoneNote',
            'Say “Hey Ryan”, speak, then say “Done” as its own sentence to send. “Hey Ryan” also stops a reply. Anyone near the mic can do this.'
          )}
        </p>
      </div>
      <Switch
        id={id}
        size="compact"
        checked={checked}
        aria-describedby={`${id}-note`}
        onCheckedChange={onChange}
      />
    </div>
  )
}
