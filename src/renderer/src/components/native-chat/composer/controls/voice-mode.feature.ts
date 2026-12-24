import type { Translate } from '@/i18n/use-translate'
import type { FeatureDefinition } from '@/web/routes/web-feature-definition'

export default function features(t: Translate): readonly FeatureDefinition[] {
  return [
    {
      id: 'voice-call',
      title: t('web.features.entries.voice-call.title', 'Live voice calls'),
      description: t(
        'web.features.entries.voice-call.description',
        'Talk to a chat or bot and hear replies. Microphone access and speech settings are required.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-call.location', 'Orca Dev · Chat composer'),
      keywords: [
        t('web.features.entries.voice-call.keyword1', 'speech'),
        t('web.features.entries.voice-call.keyword2', 'microphone'),
        t('web.features.entries.voice-call.keyword3', 'call'),
        t('web.features.entries.voice-call.keyword4', 'read aloud')
      ]
    },
    {
      id: 'voice-engines',
      title: t('web.features.entries.voice-engines.title', 'Speech recognition & playback'),
      description: t(
        'web.features.entries.voice-engines.description',
        'Choose browser speech or supported on-host recognition with Whisper or Nemotron. Local models need to be ready first.'
      ),
      group: 'voice',
      status: 'setup',
      location: t('web.features.entries.voice-engines.location', 'Orca Dev · Voice call settings'),
      keywords: [
        t('web.features.entries.voice-engines.keyword1', 'STT'),
        t('web.features.entries.voice-engines.keyword2', 'TTS'),
        t('web.features.entries.voice-engines.keyword3', 'transcription'),
        t('web.features.entries.voice-engines.keyword4', 'model'),
        t('web.features.entries.voice-engines.keyword5', 'local')
      ]
    },
    {
      id: 'voice-push',
      title: t('web.features.entries.voice-push.title', 'Voice cues and hands-free turns'),
      description: t(
        'web.features.entries.voice-push.description',
        'Use Listen and Done or Hey Ryan and Done to start and finish a request. You can interrupt playback to speak again.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-push.location', 'Orca Dev · Voice call settings'),
      keywords: [
        t('web.features.entries.voice-push.keyword1', 'barge-in'),
        t('web.features.entries.voice-push.keyword2', 'wake word'),
        t('web.features.entries.voice-push.keyword3', 'dun dun done')
      ]
    },
    {
      id: 'voice-speaker',
      title: t('web.features.entries.voice-speaker.title', 'Speaker verification'),
      description: t(
        'web.features.entries.voice-speaker.description',
        'Enroll your voice before using the optional local speaker filter.'
      ),
      group: 'voice',
      status: 'setup',
      location: t('web.features.entries.voice-speaker.location', 'Orca Dev · Voice call settings'),
      keywords: [
        t('web.features.entries.voice-speaker.keyword1', 'speaker enrollment'),
        t('web.features.entries.voice-speaker.keyword2', 'owner filter')
      ]
    },
    {
      id: 'voice-confirm',
      title: t('web.features.entries.voice-confirm.title', 'Spoken approval and cancellation'),
      description: t(
        'web.features.entries.voice-confirm.description',
        'Review an action as it is read back, then approve or cancel it in voice mode.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-confirm.location', 'Orca Dev · Voice call')
    },
    {
      id: 'voice-context',
      title: t('web.features.entries.voice-context.title', 'Voice chat context'),
      description: t(
        'web.features.entries.voice-context.description',
        'Give the selected target context from the current chat so it can follow the request.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-context.location', 'Orca Dev · Voice call')
    },
    {
      id: 'voice-fleet',
      title: t('web.features.entries.voice-fleet.title', 'Fleet calls and transfers'),
      description: t(
        'web.features.entries.voice-fleet.description',
        'Call the Lead Bot from its chat and transfer the conversation to another available bot.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-fleet.location', 'Orca Dev · Voice call')
    },
    {
      id: 'voice-history',
      title: t('web.features.entries.voice-history.title', 'Voice call history'),
      description: t(
        'web.features.entries.voice-history.description',
        'Reopen recent calls from the bot fleet.'
      ),
      group: 'voice',
      status: 'preview',
      location: t('web.features.entries.voice-history.location', 'Orca Dev · Bot fleet')
    }
  ]
}
