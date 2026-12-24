import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { VoiceError, VoiceModeSettings } from '../contracts'
import {
  isNemotronModel,
  localEngineId,
  localModelOfEngine
} from '../speech/local-host/local-host-model'
import { benchmarkFor, type BenchmarkGroup } from '../speech/local-host/local-model-benchmarks'
import { rememberedLocalModel, rememberLocalModel } from '../speech/local-host/local-model-memory'
import { localHostSetupAction, runLocalHostSetup } from '../speech/local-host/local-host-setup'
import {
  localRuntimeBlock,
  offeredLocalModels,
  type LocalHostView,
  type OfferedLocalModel
} from '../speech/local-host/local-host-status'
import { VoiceSettingsMessage } from './voice-settings-notice'
import { voiceErrorMessage } from './voice-mode-words'

export function formatModelSize(bytes: number | null): string {
  return bytes === null ? '?' : `${(bytes / 1_000_000).toFixed(bytes < 100_000_000 ? 1 : 0)} MB`
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)} s`
}

function wer(group: BenchmarkGroup): string {
  return `${((group.edits / group.words) * 100).toFixed(1)}%`
}

function stateLabel(model: OfferedLocalModel, t: Translate): string {
  switch (model.status) {
    case 'ready':
      return t('components.voiceMode.localStt.state.ready', 'downloaded')
    case 'downloading':
    case 'extracting':
      return t('components.voiceMode.localStt.state.downloading', 'downloading')
    default:
      return t('components.voiceMode.localStt.state.notDownloaded', 'not downloaded')
  }
}

/** Measured results for the exact file this computer pins, or "not tested". */
function ModelResults({ model }: { model: OfferedLocalModel }): React.JSX.Element {
  const t = useTranslate()
  const result = benchmarkFor(model.id, model.sizeBytes)
  if (!result) {
    return (
      <VoiceSettingsMessage tone="muted">
        {t('components.voiceMode.localStt.untested', 'Not tested yet for this file.')}
      </VoiceSettingsMessage>
    )
  }
  const accuracy = {
    exact: result.commandsExact,
    clips: result.commandClips,
    wer: wer(result.overall),
    edits: result.overall.edits,
    words: result.overall.words
  }
  const { streaming, commands, read } = result
  return (
    <div
      className="flex flex-col gap-0.5 text-xs text-muted-foreground"
      data-testid="local-model-results"
    >
      {streaming ? (
        <>
          <span>
            {t(
              'components.voiceMode.localStt.resultsLive',
              'Tested on this PC (live, stream setting R={{r}}): {{exact}}/{{clips}} commands exact · word error rate {{wer}} ({{edits}}/{{words}} words, 10 clips)',
              { ...accuracy, r: streaming.rightContext }
            )}
          </span>
          <span>
            {t(
              'components.voiceMode.localStt.resultsLiveDetail',
              'First words about {{first}} after speech starts (before it ended on {{before}}/{{clips}} commands) · final text about {{final}} after it ends',
              {
                first: seconds(streaming.firstPartialMs),
                before: streaming.partialBeforeEnd,
                clips: result.commandClips,
                final: seconds(streaming.finalAfterSpeechMs)
              }
            )}
          </span>
        </>
      ) : (
        <>
          <span>
            {t(
              'components.voiceMode.localStt.results',
              'Tested on this PC: {{exact}}/{{clips}} commands exact · word error rate {{wer}} ({{edits}}/{{words}} words, 10 clips) · typically {{time}} per command on the CPU',
              { ...accuracy, time: seconds(commands.medianMs ?? 0) }
            )}
          </span>
          <span>
            {t(
              'components.voiceMode.localStt.resultsDetail',
              'Commands {{cEdits}}/{{cWords}} words wrong ({{cTime}}, {{cLo}}–{{cHi}}) · read speech {{rEdits}}/{{rWords}} ({{rTime}})',
              {
                cEdits: commands.edits,
                cWords: commands.words,
                cTime: seconds(commands.medianMs ?? 0),
                cLo: seconds(commands.rangeMs?.[0] ?? 0),
                cHi: seconds(commands.rangeMs?.[1] ?? 0),
                rEdits: read.edits,
                rWords: read.words,
                rTime: seconds(read.medianMs ?? 0)
              }
            )}
          </span>
        </>
      )}
      <span>
        {t(
          'components.voiceMode.localStt.resultsSample',
          'Small sample, one speaker: 8 desktop commands and 2 read clips (CC-BY-4.0), 8 CPU threads, warm.'
        )}
      </span>
    </div>
  )
}

/** Installed state of the chosen model, and its download, only on an explicit press after the size. */
function ModelStatus({
  model,
  onChanged
}: {
  model: OfferedLocalModel
  onChanged: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [requested, setRequested] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const size = formatModelSize(model.sizeBytes)
  const download = (): void => {
    setBusy(true)
    setFailed(false)
    setRequested(model.id)
    void runLocalHostSetup('download-model', model.id)
      .then(onChanged, () => setFailed(true))
      .finally(() => setBusy(false))
  }
  if (model.status === 'ready') {
    return (
      <VoiceSettingsMessage tone="muted">
        {t('components.voiceMode.localStt.downloaded', 'Downloaded on this PC.')}
      </VoiceSettingsMessage>
    )
  }
  if (model.status === 'downloading' || model.status === 'extracting') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.localStt.downloadingModel',
            'Downloading to this PC… {{percent}}%',
            {
              percent: Math.round((model.progress ?? 0) * 100)
            }
          )}
        </VoiceSettingsMessage>
        <Button type="button" variant="outline" size="xs" onClick={onChanged}>
          {t('components.voiceMode.localStt.checkAgain', 'Check again')}
        </Button>
      </div>
    )
  }
  // The host keeps no failure state: a download asked for here that is not there now did not finish.
  const unfinished = requested === model.id && !busy
  return (
    <div className="flex flex-col items-start gap-1">
      <VoiceSettingsMessage tone={failed || unfinished ? 'destructive' : 'muted'}>
        {failed
          ? t(
              'components.voiceMode.localStt.downloadFailed',
              "The download couldn't start on this PC."
            )
          : unfinished
            ? t(
                'components.voiceMode.localStt.downloadUnfinished',
                "The download didn't finish on this PC. Try again."
              )
            : t(
                'components.voiceMode.localStt.disclosure',
                '{{label}} is a {{size}} download ({{bytes}} bytes) to this PC. Nothing downloads until you press Download.',
                { label: model.label, size, bytes: (model.sizeBytes ?? 0).toLocaleString('en-US') }
              )}
      </VoiceSettingsMessage>
      <Button type="button" variant="outline" size="xs" disabled={busy} onClick={download}>
        {t('components.voiceMode.localStt.downloadModel', 'Download {{label}} ({{size}})', {
          label: model.label,
          size
        })}
      </Button>
    </div>
  )
}

/** Why local transcription can't run on this computer, with the one fix it allows from here. */
function RuntimeNotice({
  error,
  compact,
  onChanged
}: {
  error: VoiceError
  compact: boolean
  onChanged: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const canEnable = localHostSetupAction(error) === 'enable-voice'
  const enable = (): void => {
    setBusy(true)
    setFailed(false)
    void runLocalHostSetup('enable-voice', rememberedLocalModel())
      .then(onChanged, () => setFailed(true))
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <VoiceSettingsMessage tone={compact ? 'muted' : 'destructive'}>
        {compact
          ? t(
              'components.voiceMode.localStt.notReady',
              'Local transcription (this PC) needs set-up first.'
            )
          : voiceErrorMessage(error.code, t)}
      </VoiceSettingsMessage>
      {canEnable ? (
        <Button type="button" variant="outline" size="xs" disabled={busy} onClick={enable}>
          {t('components.voiceMode.localStt.enableVoice', 'Turn on voice input on this PC')}
        </Button>
      ) : null}
      {failed ? (
        <VoiceSettingsMessage tone="destructive">
          {t('components.voiceMode.localStt.setupFailed', "Couldn't change it on this PC.")}
        </VoiceSettingsMessage>
      ) : null}
    </div>
  )
}

function modelChoices(model: OfferedLocalModel, t: Translate) {
  const { id, label } = model
  const live = { value: id, label, model, afterSpeech: false }
  if (!isNemotronModel(id)) {
    return [live]
  }
  const name = id === 'nemotron-speech-streaming-en-0.6b' ? 'Nemotron EN' : 'Nemotron 3.5'
  return [
    { ...live, label: t('components.voiceMode.localStt.liveChoice', '{{name}} · Live', { name }) },
    {
      value: `${id}:after-speech`,
      label: t('components.voiceMode.localStt.afterChoice', '{{name}} · After I finish', { name }),
      model,
      afterSpeech: true
    }
  ]
}

/** Local transcription's part of the Listening settings: the computer's state, the model, its results. */
export function VoiceLocalTranscriptionPanel({
  settings,
  view,
  onChanged,
  set
}: {
  settings: VoiceModeSettings
  view: LocalHostView | null
  onChanged: () => void
  set: (patch: Partial<VoiceModeSettings>) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const labelId = useId()
  const chosen = localModelOfEngine(settings.sttEngine)
  if (!view) {
    return null
  }
  const block = localRuntimeBlock(view)
  if (block) {
    // Not chosen: only a block the user can fix from here is worth a line.
    return chosen || localHostSetupAction(block) ? (
      <RuntimeNotice error={block} compact={!chosen} onChanged={onChanged} />
    ) : null
  }
  if (!chosen) {
    return null
  }
  const choices = offeredLocalModels(view.state).flatMap((model) => modelChoices(model, t))
  const afterSpeech = isNemotronModel(chosen) && settings.nemotronAfterSpeech === true
  const selected = choices.find(
    (entry) => entry.model.id === chosen && entry.afterSpeech === afterSpeech
  )
  const model = selected?.model
  const choose = (value: string): void => {
    const next = choices.find((entry) => entry.value === value)
    if (next) {
      rememberLocalModel(next.model.id)
      set({
        sttEngine: localEngineId(next.model.id),
        ...(isNemotronModel(next.model.id) ? { nemotronAfterSpeech: next.afterSpeech } : {})
      })
    }
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="local-model-panel">
      <div className="flex flex-wrap items-center gap-2">
        <span id={labelId} className="mr-auto text-xs text-muted-foreground">
          {t('components.voiceMode.localStt.model', 'Model')}
        </span>
        <Select value={selected?.value ?? chosen} onValueChange={choose}>
          <SelectTrigger size="xs" aria-labelledby={labelId} className="max-w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            {choices.map(({ value, label, model: entry }) => (
              <SelectItem
                key={value}
                value={value}
                description={`${isNemotronModel(entry.id) ? '0.6B · ' : ''}${formatModelSize(entry.sizeBytes)} · ${stateLabel(entry, t)}`}
              >
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {model ? (
        <>
          <ModelStatus key={model.id} model={model} onChanged={onChanged} />
          {afterSpeech ? (
            <VoiceSettingsMessage tone="muted">
              {t(
                'components.voiceMode.localStt.afterSpeechNote',
                'Transcription starts after about 0.7 seconds of quiet. You see only the final text.'
              )}
            </VoiceSettingsMessage>
          ) : (
            <ModelResults model={model} />
          )}
        </>
      ) : (
        <VoiceSettingsMessage tone="destructive">
          {t(
            'components.voiceMode.localStt.modelMissing',
            "This model isn't available in this PC's Orca. Choose another model or Browser speech recognition."
          )}
        </VoiceSettingsMessage>
      )}
    </div>
  )
}
