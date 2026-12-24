import { Badge } from '@/components/ui/badge'
import { RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import type { VoiceLayerId, VoiceLayerSpeedResult, VoiceLayerStatus } from '../contracts'
import { voiceLayerMethod } from './voice-layer-consent'
import {
  voiceErrorMessage,
  voiceLayerDestination,
  voiceLayerName,
  voiceSeconds
} from './voice-mode-words'

function VoiceLayerSpeed({
  speed,
  failed
}: {
  speed: VoiceLayerSpeedResult | null
  failed: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  if (speed?.ok && speed.firstSentenceMs !== null) {
    const detail = [
      speed.firstWordMs !== null
        ? t('components.voiceMode.speed.firstWord', 'first word {{time}}', {
            time: voiceSeconds(speed.firstWordMs, t)
          })
        : null,
      speed.coldFirstWordMs !== null
        ? t('components.voiceMode.speed.firstRun', 'first run {{time}}', {
            time: voiceSeconds(speed.coldFirstWordMs, t)
          })
        : null
    ]
      .filter((part) => part !== null)
      .join(' · ')
    return (
      <span className="flex flex-col">
        <span className="text-xs text-foreground">
          {t('components.voiceMode.speed.firstSentence', 'First sentence after {{time}}', {
            time: voiceSeconds(speed.firstSentenceMs, t)
          })}
        </span>
        {detail ? <span className="text-2xs text-muted-foreground">{detail}</span> : null}
      </span>
    )
  }
  if (failed || (speed && !speed.ok)) {
    return (
      <span className="text-xs text-muted-foreground">
        {t('components.voiceMode.speed.failed', "Couldn't measure: {{reason}}", {
          reason: voiceErrorMessage(speed?.error?.code ?? 'unknown', t)
        })}
      </span>
    )
  }
  return null
}

/** One voice layer: its kind, where the chat summary goes, whether it is ready, how fast it was. */
export function VoiceLayerRow({
  layer,
  status,
  host,
  fastest,
  measuring,
  speedFailed
}: {
  layer: VoiceLayerId
  /** Undefined while the layers are being asked. */
  status: VoiceLayerStatus | undefined
  host: string
  fastest: boolean
  measuring: boolean
  speedFailed: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const method = voiceLayerMethod(layer)
  const readiness = !status
    ? t('components.voiceMode.layer.checking', 'Checking…')
    : status.availability.ok
      ? t('components.voiceMode.layer.ready', 'Ready')
      : status.availability.error.code !== 'layer-not-configured'
        ? voiceErrorMessage(status.availability.error.code, t)
        : method === 'api'
          ? t('components.voiceMode.layer.needsKey', 'Needs an API key (below)')
          : t('components.voiceMode.layer.notSetUp', 'Not set up on {{host}}', { host })
  return (
    <RadioGroupItem variant="card" value={layer}>
      <span className="flex flex-col gap-1">
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {voiceLayerName(layer, t)}
          </span>
          {fastest ? (
            <Badge variant="success">{t('components.voiceMode.speed.faster', 'Faster')}</Badge>
          ) : null}
          <Badge variant="compactOutline">
            {method === 'api'
              ? t('components.voiceMode.layer.badgeApi', 'API')
              : t('components.voiceMode.layer.badgeSubscription', 'Subscription')}
          </Badge>
        </span>
        <span className="text-xs text-muted-foreground">
          {voiceLayerDestination(layer, host, t)}
        </span>
        <span
          className={
            status?.availability.ok
              ? 'text-xs text-status-success'
              : 'text-xs text-muted-foreground'
          }
        >
          {measuring ? t('components.voiceMode.speed.measuring', 'Measuring…') : readiness}
        </span>
        {measuring ? null : (
          <VoiceLayerSpeed speed={status?.lastSpeed ?? null} failed={speedFailed} />
        )}
      </span>
    </RadioGroupItem>
  )
}
