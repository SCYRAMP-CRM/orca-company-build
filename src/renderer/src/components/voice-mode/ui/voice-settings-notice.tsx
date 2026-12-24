import { useState } from 'react'
import { Download, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

/** One consent notice: what leaves the browser and where it goes, with an Accept. */
export function VoiceSettingsNotice({
  title,
  lines,
  onAccept
}: {
  title: string
  lines: readonly string[]
  onAccept: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="group"
      aria-label={title}
      className="flex flex-col gap-2 rounded-md border border-status-warning-border bg-status-warning-background p-2.5 text-xs text-status-warning-text"
    >
      <p className="flex items-center gap-1.5 font-medium">
        <Info aria-hidden className="size-3.5 shrink-0" />
        {title}
      </p>
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <Button type="button" size="xs" className="self-end" onClick={onAccept}>
        {t('components.voiceMode.notice.accept', 'Accept')}
      </Button>
    </div>
  )
}

/** Shared brief 3.10: recognition, or the chosen voice, runs in the browser vendor's cloud. */
export function VoiceCloudSpeechNotice({
  listen,
  speak,
  onAccept
}: {
  listen: boolean
  speak: boolean
  onAccept: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <VoiceSettingsNotice
      title={t('components.voiceMode.notice.cloudTitle', 'Speech runs in a cloud')}
      lines={[
        ...(listen
          ? [
              t(
                'components.voiceMode.notice.cloudListen',
                "Your voice is sent to your browser's speech service (Google in Chrome, Microsoft in Edge) to be turned into text."
              )
            ]
          : []),
        ...(speak
          ? [
              t(
                'components.voiceMode.notice.cloudSpeak',
                'What the assistant says about this chat is sent to that service to be spoken.'
              )
            ]
          : [])
      ]}
      onAccept={onAccept}
    />
  )
}

/** A quiet line of status inside the popover, such as why voice mode cannot run here. */
export function VoiceSettingsMessage({
  tone,
  children
}: {
  tone: 'muted' | 'destructive'
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <p
      role={tone === 'destructive' ? 'alert' : undefined}
      className={
        tone === 'destructive' ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
      }
    >
      {children}
    </p>
  )
}

export function VoiceLocalSpeechPack({
  lang,
  install,
  onInstalled
}: {
  lang: string
  install: () => Promise<boolean>
  onInstalled: () => void
}) {
  const t = useTranslate()
  const [state, setState] = useState<'idle' | 'installing' | 'failed'>('idle')
  const download = async (): Promise<void> => {
    setState('installing')
    const ready = await install().catch(() => false)
    if (ready) {
      onInstalled()
    } else {
      setState('failed')
    }
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={state === 'installing'}
        onClick={() => void download()}
      >
        <Download aria-hidden className="size-3.5" />
        {state === 'installing'
          ? t('components.voiceMode.speech.preparingPack', 'Setting up speech recognition…')
          : t('components.voiceMode.speech.setupPack', 'Use on-device recognition ({{lang}})', {
              lang
            })}
      </Button>
      {state === 'failed' ? (
        <VoiceSettingsMessage tone="destructive">
          {t(
            'components.voiceMode.speech.packFailed',
            'Could not set up the language pack. Try again or choose a different language.'
          )}
        </VoiceSettingsMessage>
      ) : (
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.speech.packHelp',
            'Your browser may download a language pack. The voice layer still receives your transcript and chat summary.'
          )}
        </VoiceSettingsMessage>
      )}
    </div>
  )
}
