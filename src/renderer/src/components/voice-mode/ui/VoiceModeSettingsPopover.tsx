import { useMemo, useRef, useState } from 'react'
import { AudioLines } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { VoiceErrorCode, VoiceLayerId } from '../contracts'
import { useVoiceLayerStatuses } from './use-voice-layer-statuses'
import {
  isCloudProcessing,
  useVoiceSpeechOptions,
  voiceListenLang
} from './use-voice-speech-options'
import { VoiceApiKeyField } from './voice-api-key-field'
import { VoiceLayerSection } from './voice-layer-section'
import {
  closeVoiceModeSettings,
  openVoiceModeSettings,
  type VoiceModeSettingsRequest
} from './voice-mode-settings-request'
import {
  isVoiceSessionLive,
  useVoiceDeviceBlock,
  useVoiceModeSources,
  useVoiceSettings,
  useVoiceSnapshot
} from './voice-mode-sources'
import { isSettledInVoiceSettings, startVoiceModeFromClick } from './voice-mode-start'
import { voiceErrorMessage } from './voice-mode-words'
import {
  VoiceCloudSpeechNotice,
  VoiceLocalSpeechPack,
  VoiceSettingsMessage
} from './voice-settings-notice'
import { OWNER_ENGINE } from '../speech/owner/owner-profile'
import { useOwnerReady } from './voice-owner-enrollment'
import { VoiceSpeechSection } from './voice-speech-section'

// Where the popover hangs when the control that opened it is gone (an overflow list closed).
const FALLBACK_BOTTOM_GAP = 56

function anchorRect(anchor: HTMLElement | null): DOMRect {
  if (anchor?.isConnected && anchor.checkVisibility({ visibilityProperty: true })) {
    const rect = anchor.getBoundingClientRect()
    if (
      rect.left < window.innerWidth &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.bottom > 0
    ) {
      return rect
    }
  }
  return new DOMRect(window.innerWidth / 2, window.innerHeight - FALLBACK_BOTTOM_GAP, 0, 0)
}

/** The layer whose notice a start was refused for: the popover opens at it. */
function initialLayer(
  reason: VoiceErrorCode | null,
  layer: VoiceLayerId | null
): VoiceLayerId | null {
  return reason === 'layer-notice-required' ||
    reason === 'cross-provider-notice-required' ||
    reason === 'layer-not-configured'
    ? layer
    : null
}

/** Voice-mode settings for one chat: the voice layer and its notices, the key, and speech. */
export function VoiceModeSettingsPopover({ request }: { request: VoiceModeSettingsRequest }) {
  const t = useTranslate()
  const sources = useVoiceModeSources()
  const settings = useVoiceSettings()
  const snapshot = useVoiceSnapshot()
  const deviceBlock = useVoiceDeviceBlock()
  const { chat } = request
  const { statuses, refresh } = useVoiceLayerStatuses(sources.controller, chat)
  const lang = voiceListenLang(settings)
  const ownerReady = useOwnerReady(lang)
  const ownerBlocked = settings.sttEngine === OWNER_ENGINE && !ownerReady
  const [revision, setRevision] = useState(0)
  const options = useVoiceSpeechOptions(sources, lang, settings.ttsEngine, revision)
  const install = options.installers[settings.sttEngine]
  const [refusal, setRefusal] = useState<VoiceErrorCode | null>(
    request.reason && !isSettledInVoiceSettings(request.reason) ? request.reason : null
  )
  const [picked] = useState(() => initialLayer(request.reason, sources.settings.get().layer))
  const virtualRef = useMemo(
    () => ({ current: { getBoundingClientRect: () => anchorRect(request.anchor) } }),
    [request.anchor]
  )
  const live = isVoiceSessionLive(snapshot.phase)
  const sttCloud = isCloudProcessing(options.sttProcessing[settings.sttEngine])
  const voiceCloud = isCloudProcessing(
    options.voices?.find((voice) => voice.id === settings.ttsVoiceId)?.processing
  )
  const cloudFirst = request.reason === 'cloud-speech-notice-required'
  const body = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)

  // Inside the Accept's click: start() needs the user gesture.
  const start = (): void => {
    setRefusal(null)
    void startVoiceModeFromClick(sources, chat).then((code) => {
      if (code === null) {
        closeVoiceModeSettings()
      } else if (isSettledInVoiceSettings(code)) {
        openVoiceModeSettings({ ...request, reason: code, startAfterAccept: true })
      } else {
        setRefusal(code)
      }
    })
  }
  /** After an Accept, a key change or a speed run; `ready` when that Accept was the last notice. */
  const changed = (ready: boolean): void => {
    refresh()
    if (ready && request.startAfterAccept && !live) {
      start()
    }
  }
  const localPack =
    !live && !deviceBlock && install ? (
      <VoiceLocalSpeechPack
        key={lang}
        lang={lang}
        install={install}
        onInstalled={() => setRevision((value) => value + 1)}
      />
    ) : null
  const cloudNoticeView =
    !settings.cloudSpeechAccepted && (sttCloud || voiceCloud) ? (
      <VoiceCloudSpeechNotice
        listen={sttCloud || !voiceCloud}
        speak={voiceCloud}
        onAccept={() => {
          sources.settings.set({ cloudSpeechAccepted: true })
          changed(settings.layer !== null)
        }}
      />
    ) : null

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) {
          closeVoiceModeSettings()
        }
      }}
    >
      <PopoverAnchor virtualRef={virtualRef} />
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        sticky="always"
        wheelScroll
        onEscapeKeyDown={() => {
          restoreFocus.current = true
        }}
        onCloseAutoFocus={(event) => {
          const trigger = request.anchor
          if (restoreFocus.current && trigger?.isConnected && trigger.checkVisibility()) {
            event.preventDefault()
            trigger.focus({ preventScroll: true })
          }
        }}
        // A focused row reads as chosen before any pick.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          body.current?.focus()
        }}
        aria-label={t('components.voiceMode.settings.title', 'Voice mode settings')}
        className="flex w-[min(22rem,calc(100vw-1rem))] flex-col"
      >
        <div
          ref={body}
          tabIndex={-1}
          className="scrollbar-sleek flex max-h-[min(36rem,var(--radix-popover-content-available-height,36rem))] flex-col gap-4 overflow-y-auto p-3 outline-none"
        >
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <AudioLines aria-hidden className="size-4" />
            {t('components.voiceMode.settings.title', 'Voice mode settings')}
          </h2>
          {deviceBlock || (refusal && (!refusal.startsWith('owner-') || ownerBlocked)) ? (
            <VoiceSettingsMessage tone="destructive">
              {voiceErrorMessage(refusal ?? deviceBlock ?? 'unknown', t)}
            </VoiceSettingsMessage>
          ) : null}
          {cloudFirst ? localPack : null}
          {cloudFirst ? cloudNoticeView : null}
          <VoiceLayerSection
            chat={chat}
            statuses={statuses}
            initialPicked={picked}
            onChanged={changed}
          />
          <VoiceApiKeyField onChanged={refresh} />
          {cloudFirst ? null : localPack}
          {cloudFirst ? null : cloudNoticeView}
          {options.sttProcessing[settings.sttEngine] === 'on-device' &&
          settings.sttEngine === 'web-speech' ? (
            <p role="status" className="text-xs text-muted-foreground">
              {t(
                'components.voiceMode.speech.localReady',
                'Speech recognition runs on this device ({{lang}}).',
                { lang }
              )}
            </p>
          ) : null}
          <VoiceSpeechSection
            settings={settings}
            options={options}
            onSpeechChanged={() => setRevision((value) => value + 1)}
          />
          {!live && settings.layer !== null ? (
            <Button
              type="button"
              size="sm"
              className="self-end"
              onClick={start}
              disabled={ownerBlocked}
            >
              {t('components.voiceMode.settings.start', 'Start voice mode')}
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
