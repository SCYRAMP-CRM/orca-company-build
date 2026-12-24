import { useId, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { VoiceModeSettings } from '../contracts'
import type { SpeechProcessing, TtsSpeaker } from '../contracts-speech'
import {
  isCloudProcessing,
  voiceListenLang,
  type VoiceSpeechOptions
} from './use-voice-speech-options'
import { isVoiceSessionLive, useVoiceModeSources, useVoiceSnapshot } from './voice-mode-sources'
import { OWNER_ENGINE } from '../speech/owner/owner-profile'
import { GOOGLE_UK_MALE } from '../speech/speech-synthesis/synthesis-voices'
import { VoiceOwnerEnrollment } from './voice-owner-enrollment'
import { VoiceSettingsMessage } from './voice-settings-notice'
import { selectedVoice } from '../session/voice-usable-voice'
import { localModelOfEngine } from '../speech/local-host/local-host-model'
import { localRuntimeBlock } from '../speech/local-host/local-host-status'
import { VoiceLocalTranscriptionPanel } from './voice-local-transcription-panel'
import { VoiceListenDoneSetting } from './voice-listen-done-setting'
import { voiceErrorMessage } from './voice-mode-words'

const BEST_VOICE = 'best'
const BROWSER_LANG = 'browser'
const RATES = [0.8, 1, 1.2, 1.5]
const LANGS = ['en-IN', 'en-US', 'en-GB', 'hi-IN'] as const
// Contract engine id of the captions-only voice: it has no voices, in any language.
const CAPTIONS_ONLY_TTS = 'silent'

function processingLabel(processing: SpeechProcessing | undefined, t: Translate): string {
  return isCloudProcessing(processing)
    ? t('components.voiceMode.speech.cloud', 'Cloud')
    : t('components.voiceMode.speech.onDevice', 'On this device')
}

/** The local option names where it runs; until the computer is ready it says so instead. */
function sttDescription(id: string, options: VoiceSpeechOptions, t: Translate): string {
  if (!localModelOfEngine(id)) {
    return processingLabel(options.sttProcessing[id], t)
  }
  if (!options.localHost || localRuntimeBlock(options.localHost)) {
    return t('components.voiceMode.speech.localNotReady', 'Not ready on this PC')
  }
  return t('components.voiceMode.speech.onThisPc', 'On this PC')
}

function engineName(id: string, t: Translate): string {
  if (localModelOfEngine(id)) {
    return t('components.voiceMode.speech.engine.localHost', 'Local transcription (this PC)')
  }
  switch (id) {
    case OWNER_ENGINE:
      return t('components.voiceMode.owner.name', 'My voice filter (English)')
    case 'web-speech':
      return t('components.voiceMode.speech.engine.webSpeech', 'Browser speech recognition')
    case 'scripted':
      return t('components.voiceMode.speech.engine.scripted', 'Test input')
    case 'speech-synthesis':
      return t('components.voiceMode.speech.engine.speechSynthesis', 'Browser voices')
    case 'neural':
      return t('components.voiceMode.speech.engine.neural', 'Natural voice')
    case CAPTIONS_ONLY_TTS:
      return t('components.voiceMode.speech.engine.silent', 'Captions only')
    default:
      return id
  }
}

function langName(lang: (typeof LANGS)[number], t: Translate): string {
  switch (lang) {
    case 'en-IN':
      return t('components.voiceMode.speech.lang.enIN', 'English (India)')
    case 'en-US':
      return t('components.voiceMode.speech.lang.enUS', 'English (US)')
    case 'en-GB':
      return t('components.voiceMode.speech.lang.enGB', 'English (UK)')
    case 'hi-IN':
      return t('components.voiceMode.speech.lang.hiIN', 'Hindi')
  }
}

function SettingRow({
  label,
  children
}: {
  label: string
  children: (labelId: string) => React.ReactNode
}): React.JSX.Element {
  const labelId = useId()
  return (
    <div className="flex items-center gap-2">
      <span id={labelId} className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
        {label}
      </span>
      {children(labelId)}
    </div>
  )
}

async function playVoiceSample(speaker: TtsSpeaker, text: string | null): Promise<void> {
  try {
    if (text !== null) {
      speaker.beginReply()
      speaker.say(text)
      await speaker.drained()
    }
  } finally {
    speaker.dispose()
  }
}

/** How the session listens and speaks: engines, voice, speed, language and headphones. */
export function VoiceSpeechSection({
  settings,
  options,
  onSpeechChanged
}: {
  settings: VoiceModeSettings
  options: VoiceSpeechOptions
  /** Something about the engines changed (set-up on the computer): ask them again. */
  onSpeechChanged: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const sources = useVoiceModeSources()
  const { phase } = useVoiceSnapshot()
  const [testing, setTesting] = useState(false)
  const [testFailed, setTestFailed] = useState(false)
  const headphonesId = useId()
  const lang = voiceListenLang(settings)
  const owner = settings.sttEngine === OWNER_ENGINE
  const live = isVoiceSessionLive(phase)
  const sttEngines = sources.sttEngines()
  const ttsEngines = sources.ttsEngines()
  const { voices } = options
  const voice = voices && selectedVoice(voices, settings.ttsVoiceId)
  const consentNeeded = !settings.cloudSpeechAccepted && isCloudProcessing(voice?.processing)
  const englishFallback = voices !== null && !voice && settings.ttsEngine !== CAPTIONS_ONLY_TTS
  const set = (patch: Partial<VoiceModeSettings>): void => sources.settings.set(patch)
  const localChosen = localModelOfEngine(settings.sttEngine) !== null
  const localRuntimeReady =
    options.localHost !== null && localRuntimeBlock(options.localHost) === null
  // The one local entry stands for whichever local model is chosen.
  const sttValue = (id: string): string =>
    localModelOfEngine(id) && localChosen ? settings.sttEngine : id

  const testVoice = (): void => {
    if (voices === null || consentNeeded) {
      return
    }
    const engine = sources.ttsEngine(settings.ttsEngine)
    if (!engine) {
      setTestFailed(true)
      return
    }
    setTesting(true)
    setTestFailed(false)
    // Opened inside the click: browsers unlock audio only on a user gesture.
    engine
      .open({
        voiceId: voice?.id === settings.ttsVoiceId ? settings.ttsVoiceId : null,
        cloudSpeechAccepted: settings.cloudSpeechAccepted,
        lang: englishFallback ? 'en' : lang,
        rate: settings.speechRate,
        events: { onStart: () => {}, onIdle: () => {}, onError: () => setTestFailed(true) }
      })
      .then((speaker) =>
        playVoiceSample(
          speaker,
          settings.cloudSpeechAccepted && !sources.settings.get().cloudSpeechAccepted
            ? null
            : t('components.voiceMode.speech.sample', 'This is how replies will sound.')
        )
      )
      .catch(() => setTestFailed(true))
      .finally(() => setTesting(false))
  }

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">
        {t('components.voiceMode.speech.sectionTitle', 'Listening and speaking')}
      </h3>
      <SettingRow label={t('components.voiceMode.speech.listen', 'Listening')}>
        {(labelId) => (
          <Select value={settings.sttEngine} onValueChange={(sttEngine) => set({ sttEngine })}>
            <SelectTrigger
              size="xs"
              aria-labelledby={labelId}
              disabled={sttEngines.length === 0 || (live && owner)}
            >
              <SelectValue placeholder={t('components.voiceMode.speech.none', 'None available')} />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {sttEngines.map((engine) => (
                <SelectItem
                  key={engine.id}
                  value={sttValue(engine.id)}
                  // The owner filter is never entered mid-session; local is chosen only once the
                  // computer can run it (the model is picked and downloaded after). Switching away
                  // from local always works.
                  disabled={
                    (live && engine.id === OWNER_ENGINE) ||
                    (localModelOfEngine(engine.id) !== null && !localChosen && !localRuntimeReady)
                  }
                  description={sttDescription(engine.id, options, t)}
                >
                  {engineName(engine.id, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </SettingRow>
      {owner && <VoiceOwnerEnrollment lang={lang} live={live} />}
      <VoiceListenDoneSetting
        checked={!!settings.listenDone}
        onChange={(listenDone) => set({ listenDone })}
      />
      <VoiceLocalTranscriptionPanel
        settings={settings}
        view={options.localHost}
        onChanged={onSpeechChanged}
        set={set}
      />
      <SettingRow label={t('components.voiceMode.speech.speak', 'Speaking')}>
        {(labelId) => (
          <Select
            value={settings.ttsEngine}
            onValueChange={(ttsEngine) =>
              set({
                ttsEngine,
                ttsVoiceId: ttsEngine === 'speech-synthesis' ? GOOGLE_UK_MALE : null
              })
            }
          >
            <SelectTrigger size="xs" aria-labelledby={labelId} disabled={ttsEngines.length === 0}>
              <SelectValue placeholder={t('components.voiceMode.speech.none', 'None available')} />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {ttsEngines.map((engine) => (
                <SelectItem
                  key={engine.id}
                  value={engine.id}
                  description={processingLabel(
                    options.ttsOnDevice[engine.id] === false ? 'cloud' : 'on-device',
                    t
                  )}
                >
                  {engineName(engine.id, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </SettingRow>
      {voices && voices.length > 0 ? (
        <SettingRow label={t('components.voiceMode.speech.voice', 'Voice')}>
          {(labelId) => (
            <Select
              value={voice && voice.id === settings.ttsVoiceId ? voice.id : BEST_VOICE}
              onValueChange={(value) => set({ ttsVoiceId: value === BEST_VOICE ? null : value })}
            >
              <SelectTrigger size="xs" aria-labelledby={labelId} className="max-w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectItem
                  value={BEST_VOICE}
                  description={t('components.voiceMode.speech.onDevice', 'On this device')}
                >
                  {t('components.voiceMode.speech.bestVoice', 'Best voice on this device')}
                </SelectItem>
                {voices.map((voice) => (
                  <SelectItem
                    key={voice.id}
                    value={voice.id}
                    description={processingLabel(voice.processing, t)}
                  >
                    {voice.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </SettingRow>
      ) : null}
      {settings.ttsVoiceId === GOOGLE_UK_MALE &&
      voice &&
      voice.id !== GOOGLE_UK_MALE &&
      /^en\b/i.test(lang) ? (
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.speech.googleUkFallback',
            'Google UK English Male is unavailable here. Using {{voice}}.',
            { voice: voice.label }
          )}
        </VoiceSettingsMessage>
      ) : null}
      <SettingRow label={t('components.voiceMode.speech.rate', 'Speed')}>
        {(labelId) => (
          <Select
            value={String(settings.speechRate)}
            onValueChange={(value) => set({ speechRate: Number(value) })}
          >
            <SelectTrigger size="xs" aria-labelledby={labelId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {[...new Set([...RATES, settings.speechRate])]
                .toSorted((a, b) => a - b)
                .map((rate) => (
                  <SelectItem key={rate} value={String(rate)}>
                    {t('components.voiceMode.speech.rateValue', '{{rate}}×', { rate })}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </SettingRow>
      <SettingRow label={t('components.voiceMode.speech.language', 'Language')}>
        {(labelId) => (
          <Select
            value={settings.lang ?? BROWSER_LANG}
            onValueChange={(value) => set({ lang: value === BROWSER_LANG ? null : value })}
          >
            <SelectTrigger size="xs" aria-labelledby={labelId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value={BROWSER_LANG}>
                {t('components.voiceMode.speech.lang.browser', 'Browser default')}
              </SelectItem>
              {LANGS.map((value) => (
                <SelectItem key={value} value={value}>
                  {langName(value, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </SettingRow>
      {englishFallback ? (
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.speech.englishFallback',
            'No voice speaks this language here, so replies will be spoken in English.'
          )}
        </VoiceSettingsMessage>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={
            phase !== 'off' ||
            testing ||
            ttsEngines.length === 0 ||
            voices === null ||
            consentNeeded
          }
          onClick={testVoice}
        >
          <Volume2 className="size-3.5" />
          {t('components.voiceMode.speech.test', 'Test voice')}
        </Button>
        {consentNeeded ? (
          <VoiceSettingsMessage tone="muted">
            {voiceErrorMessage('cloud-speech-notice-required', t)}
          </VoiceSettingsMessage>
        ) : testFailed ? (
          <VoiceSettingsMessage tone="destructive">
            {t('components.voiceMode.speech.testFailed', "Couldn't play the test voice.")}
          </VoiceSettingsMessage>
        ) : null}
      </div>
      {!owner && (
        <div className="flex items-start gap-2 pt-1">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <label htmlFor={headphonesId} className="text-xs">
              {t('components.voiceMode.speech.headphones', 'I am wearing headphones')}
            </label>
            <span className="text-xs text-muted-foreground">
              {t(
                'components.voiceMode.speech.headphonesNote',
                'Talking over the assistant then interrupts it.'
              )}
            </span>
          </div>
          <Switch
            id={headphonesId}
            size="compact"
            checked={settings.headphones}
            onCheckedChange={(headphones) => set({ headphones })}
          />
        </div>
      )}
    </section>
  )
}
