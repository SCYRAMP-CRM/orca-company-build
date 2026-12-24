import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { VoiceErrorCode } from '../contracts'
import { ownerSupport } from '../speech/owner/owner-engine'
import type { EnrollmentStage } from '../speech/owner/owner-enrollment'
import {
  decodeOwnerProfile,
  ownerProfileValue,
  saveOwnerProfile,
  subscribeOwnerProfile
} from '../speech/owner/owner-profile'
import { toVoiceError } from '../voice-failure'
import { voiceErrorMessage, voiceHintMessage } from './voice-mode-words'
import { VoiceSettingsMessage } from './voice-settings-notice'

async function recordProfile(
  signal: AbortSignal,
  report: (stage: EnrollmentStage) => void
): Promise<void> {
  const { enrollOwner } = await import('../speech/owner/owner-enrollment')
  if (!signal.aborted) {
    await enrollOwner(signal, report)
  }
}

export function useOwnerReady(lang: string): boolean {
  const raw = useSyncExternalStore(subscribeOwnerProfile, ownerProfileValue)
  return decodeOwnerProfile(raw) !== null && !ownerSupport(lang)
}

export function VoiceOwnerEnrollment({
  lang,
  live
}: {
  lang: string
  live: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const raw = useSyncExternalStore(subscribeOwnerProfile, ownerProfileValue)
  const enrolled = decodeOwnerProfile(raw) !== null
  const [stage, setStage] = useState<EnrollmentStage | null>(null)
  const [error, setError] = useState<VoiceErrorCode | null>(null)
  const active = useRef<AbortController | null>(null)
  const block = ownerSupport(lang)
  const message = block ?? error

  useEffect(() => () => active.current?.abort(), [])
  const enroll = async (): Promise<void> => {
    const attempt = new AbortController()
    active.current = attempt
    setStage('loading')
    setError(null)
    try {
      await recordProfile(attempt.signal, setStage)
    } catch (failure) {
      if (!attempt.signal.aborted) {
        const { code } = toVoiceError(failure)
        setError(code === 'unknown' ? 'owner-unavailable' : code)
      }
    }
    if (active.current === attempt) {
      active.current = null
      setStage(null)
    }
  }
  const reset = (): void => {
    try {
      saveOwnerProfile(null)
      setError(null)
    } catch {
      setError('owner-storage')
    }
  }
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border p-2 text-xs">
      <p className="font-medium">
        {enrolled
          ? t('components.voiceMode.owner.enrolled', 'Voice profile saved in this browser')
          : t('components.voiceMode.owner.setup', 'Enroll your voice')}
      </p>
      {enrolled ? (
        <VoiceSettingsMessage tone="muted">
          {t(
            'components.voiceMode.owner.tips',
            'Speak alone for 2–8 seconds, then pause. Uncertain speech is skipped. Use the button to interrupt and approve requests on screen.'
          )}
        </VoiceSettingsMessage>
      ) : (
        <>
          <VoiceSettingsMessage tone="muted">
            {t(
              'components.voiceMode.owner.privacy',
              'Download about 156 MB and speak alone for 8 seconds. Only a voice profile stays in this browser. No enrollment audio is saved or uploaded.'
            )}
          </VoiceSettingsMessage>
          <p>
            {t(
              'components.voiceMode.owner.prompt',
              'Read aloud when recording starts. “This is my voice. I am working on a new floor today and would like to hear the latest updates.”'
            )}
          </p>
        </>
      )}
      <VoiceSettingsMessage tone="muted">
        {t(
          'components.voiceMode.owner.limit',
          'The voice layer receives accepted transcripts. This experimental filter may miss your voice or accept quiet background voices and recordings. Do not rely on it for authentication.'
        )}
      </VoiceSettingsMessage>
      {message ? (
        <VoiceSettingsMessage tone="destructive">
          {voiceErrorMessage(message, t)}
        </VoiceSettingsMessage>
      ) : null}
      {stage !== null ? (
        <>
          <span role="status">
            {typeof stage === 'number'
              ? t('components.voiceMode.owner.recording', 'Recording… {{seconds}} s left', {
                  seconds: stage
                })
              : stage === 'preparing'
                ? t('components.voiceMode.owner.preparing', 'Get ready to speak…')
                : voiceHintMessage(
                    stage === 'loading'
                      ? 'owner-loading'
                      : stage === 'checking'
                        ? 'owner-checking'
                        : 'allow-microphone',
                    t
                  )}
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={() => active.current?.abort()}>
            {t('components.voiceMode.owner.cancel', 'Cancel')}
          </Button>
        </>
      ) : (
        <>
          {!enrolled && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={live || !!block}
              onClick={() => void enroll()}
            >
              {t('components.voiceMode.owner.enroll', 'Load models and record my voice')}
            </Button>
          )}
          {raw !== null && (
            <Button type="button" variant="outline" size="xs" onClick={reset}>
              {t('components.voiceMode.owner.delete', 'Delete voice profile')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
