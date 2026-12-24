import { useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useVoiceKeySaved, useVoiceModeSources } from './voice-mode-sources'
import { VoiceSettingsMessage } from './voice-settings-notice'

/**
 * The Anthropic API key, through the vault only. The typed text lives in the field, never in React
 * state, and the field is cleared once the vault took it; the saved key is never shown again.
 */
export function VoiceApiKeyField({ onChanged }: { onChanged: () => void }): React.JSX.Element {
  const t = useTranslate()
  const { vault } = useVoiceModeSources()
  const saved = useVoiceKeySaved()
  const input = useRef<HTMLInputElement>(null)
  const [hasDraft, setHasDraft] = useState(false)
  const [rejected, setRejected] = useState(false)
  const id = useId()

  const save = (): void => {
    const field = input.current
    if (!field || field.value.trim() === '') {
      return
    }
    if (!vault.save(field.value)) {
      setRejected(true)
      return
    }
    field.value = ''
    setHasDraft(false)
    setRejected(false)
    onChanged()
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
          {t('components.voiceMode.apiKey.label', 'Anthropic API key')}
        </label>
        {saved ? (
          <span className="flex items-center gap-1 text-xs text-status-success">
            <Check aria-hidden className="size-3" />
            {t('components.voiceMode.apiKey.saved', 'Saved')}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          ref={input}
          id={id}
          type="password"
          density="compact"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            saved
              ? t('components.voiceMode.apiKey.replacePlaceholder', 'Paste a new key to replace it')
              : t('components.voiceMode.apiKey.placeholder', 'sk-ant-…')
          }
          aria-invalid={rejected || undefined}
          onChange={(event) => {
            setHasDraft(event.currentTarget.value.trim() !== '')
            setRejected(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !isImeOwnedKeyboardEvent(event)) {
              event.preventDefault()
              save()
            }
          }}
          className="min-w-0 flex-1"
        />
        <Button type="button" size="xs" disabled={!hasDraft} onClick={save}>
          {t('components.voiceMode.apiKey.save', 'Save key')}
        </Button>
        {saved ? (
          <Button
            type="button"
            variant="ghost-destructive"
            size="xs"
            onClick={() => {
              vault.remove()
              onChanged()
            }}
          >
            {t('components.voiceMode.apiKey.remove', 'Remove')}
          </Button>
        ) : null}
      </div>
      {rejected ? (
        <VoiceSettingsMessage tone="destructive">
          {t(
            'components.voiceMode.apiKey.rejected',
            "That doesn't look like an Anthropic API key. Nothing was saved."
          )}
        </VoiceSettingsMessage>
      ) : null}
      <VoiceSettingsMessage tone="muted">
        {t(
          'components.voiceMode.apiKey.storageNote',
          'Saved unencrypted in this browser, for this address only, not on the Orca computer. Sent only to api.anthropic.com, together with a summary of the chat, each time you speak. Anyone who can use this browser profile can read it. Use a separate key with a spending limit, and remove it on shared devices.'
        )}
      </VoiceSettingsMessage>
    </section>
  )
}
