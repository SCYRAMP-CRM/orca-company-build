import { Fragment, useState } from 'react'
import { Gauge } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RadioGroup } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import type { VoiceChatRef, VoiceLayerId, VoiceLayerStatus } from '../contracts'
import { useVoiceHostName } from './use-voice-layer-statuses'
import {
  VOICE_LAYERS,
  acceptVoiceLayerNotice,
  orderedVoiceLayers,
  pendingVoiceLayerNotice,
  voiceLayerMethod,
  type VoiceLayerNotice
} from './voice-layer-consent'
import { VoiceLayerRow } from './voice-layer-row'
import { useVoiceModeSources, useVoiceSettings, useVoiceSnapshot } from './voice-mode-sources'
import { voiceLayerDestination, voiceLayerName } from './voice-mode-words'
import { VoiceSettingsMessage, VoiceSettingsNotice } from './voice-settings-notice'

type SpeedRun = { layer: VoiceLayerId; index: number; total: number }

function agentDisplayName(agent: string): string {
  return agent === 'claude' ? 'Claude' : agent === 'codex' ? 'Codex' : agent
}

/** The fastest measured layer by first sentence, once at least two were measured. */
function fastestLayer(statuses: readonly VoiceLayerStatus[] | null): VoiceLayerId | null {
  const measured = (statuses ?? []).flatMap((status) =>
    status.lastSpeed?.ok && status.lastSpeed.firstSentenceMs !== null
      ? [{ layer: status.layer, ms: status.lastSpeed.firstSentenceMs }]
      : []
  )
  if (measured.length < 2) {
    return null
  }
  return measured.reduce((best, next) => (next.ms < best.ms ? next : best)).layer
}

/** Picking a layer, its notices, and the speed comparison. */
export function VoiceLayerSection({
  chat,
  statuses,
  initialPicked,
  onChanged
}: {
  chat: VoiceChatRef
  statuses: VoiceLayerStatus[] | null
  initialPicked: VoiceLayerId | null
  /** After an Accept or a speed run; `layerSet` when an Accept chose the layer. */
  onChanged: (layerSet: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const sources = useVoiceModeSources()
  const settings = useVoiceSettings()
  const { phase } = useVoiceSnapshot()
  const host = useVoiceHostName(chat)
  const [picked, setPicked] = useState<VoiceLayerId | null>(initialPicked)
  const [run, setRun] = useState<SpeedRun | null>(null)
  const [speedFailures, setSpeedFailures] = useState<readonly VoiceLayerId[]>([])
  const notice = picked ? pendingVoiceLayerNotice(settings, picked, chat.agent) : null
  const statusOf = (layer: VoiceLayerId): VoiceLayerStatus | undefined =>
    statuses?.find((status) => status.layer === layer)
  const measurable = orderedVoiceLayers(chat.agent).filter(
    (layer) =>
      statusOf(layer)?.availability.ok === true &&
      pendingVoiceLayerNotice(settings, layer, chat.agent) === null
  )
  const fastest = run ? null : fastestLayer(statuses)

  const pick = (value: string): void => {
    const layer = VOICE_LAYERS.find((candidate) => candidate === value)
    if (!layer) {
      return
    }
    setPicked(layer)
    // A layer whose notices were all accepted before is chosen at once.
    if (pendingVoiceLayerNotice(settings, layer, chat.agent) === null && settings.layer !== layer) {
      sources.settings.set({ layer })
    }
  }

  const accept = (layer: VoiceLayerId, kind: VoiceLayerNotice): void => {
    const patch = acceptVoiceLayerNotice(sources.settings.get(), layer, chat.agent, kind)
    sources.settings.set(patch)
    onChanged(patch.layer !== undefined)
  }

  const compare = async (): Promise<void> => {
    const layers = measurable
    setSpeedFailures([])
    for (const [index, layer] of layers.entries()) {
      setRun({ layer, index: index + 1, total: layers.length })
      try {
        await sources.measureSpeed(layer, chat)
      } catch {
        setSpeedFailures((failures) => [...failures, layer])
      }
    }
    setRun(null)
    onChanged(false)
  }

  const noticeView = (() => {
    if (!picked || !notice) {
      return null
    }
    const name = voiceLayerName(picked, t)
    if (notice === 'layer') {
      const lines = [
        t(
          'components.voiceMode.notice.layerSummary',
          'Each time you speak, a summary of this chat goes to {{destination}}.',
          { destination: voiceLayerDestination(picked, host, t) }
        ),
        ...(voiceLayerMethod(picked) === 'subscription'
          ? [
              t(
                'components.voiceMode.notice.subscriptionChat',
                'Opens a temporary chat named "Orca voice layer" in this workspace while voice mode is on, and uses that plan\'s limits.'
              )
            ]
          : [])
      ]
      return (
        <VoiceSettingsNotice
          title={t('components.voiceMode.notice.layerTitle', 'Before you use {{name}}', { name })}
          lines={lines}
          onAccept={() => accept(picked, 'layer')}
        />
      )
    }
    return (
      <VoiceSettingsNotice
        title={t('components.voiceMode.notice.crossProviderTitle', 'Another provider')}
        lines={[
          t(
            'components.voiceMode.notice.crossProvider',
            'This chat runs {{agent}}, but {{name}} sends its summary to {{provider}}. Accept to use {{name}} for chats of other providers too.',
            {
              agent: agentDisplayName(chat.agent),
              name,
              provider: picked === 'subscription-codex' ? 'OpenAI' : 'Anthropic'
            }
          )
        ]}
        onAccept={() => accept(picked, 'cross-provider')}
      />
    )
  })()

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">
        {t('components.voiceMode.layer.title', 'Voice layer')}
      </h3>
      <RadioGroup
        // The saved layer stays checked until a picked one's notice is accepted, so Start voice
        // mode always runs the layer shown as chosen (review MAJ-22).
        value={settings.layer ?? picked ?? ''}
        onValueChange={pick}
        aria-label={t('components.voiceMode.layer.title', 'Voice layer')}
      >
        {orderedVoiceLayers(chat.agent).map((layer) => (
          <Fragment key={layer}>
            <VoiceLayerRow
              layer={layer}
              status={statusOf(layer)}
              host={host}
              fastest={fastest === layer}
              measuring={run?.layer === layer}
              speedFailed={speedFailures.includes(layer)}
            />
            {/* Right under its row, so a popover opened for it shows it without scrolling. */}
            {layer === picked ? noticeView : null}
          </Fragment>
        ))}
      </RadioGroup>
      {settings.layer === null && !picked ? (
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.layer.choose',
            'Choose a layer to start. Nothing is sent until you do.'
          )}
        </VoiceSettingsMessage>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={phase !== 'off' || run !== null || measurable.length === 0}
          onClick={() => void compare()}
        >
          <Gauge className="size-3.5" />
          {t('components.voiceMode.speed.compare', 'Compare speed')}
        </Button>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" aria-live="polite">
          {run
            ? t(
                'components.voiceMode.speed.progress',
                'Measuring {{name}} ({{index}} of {{total}})',
                {
                  name: voiceLayerName(run.layer, t),
                  index: run.index,
                  total: run.total
                }
              )
            : phase !== 'off'
              ? t('components.voiceMode.speed.whileLive', 'Available when voice mode is off')
              : measurable.length === 0
                ? t('components.voiceMode.speed.nothingReady', 'Accept a ready layer to compare')
                : null}
        </span>
      </div>
    </section>
  )
}
