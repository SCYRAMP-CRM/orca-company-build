import { describe, expect, it } from 'vitest'
import { pickVoice, rankVoices, toTtsVoice, type SynthesisVoiceLike } from './synthesis-voices'

const voice = (
  name: string,
  lang: string,
  localService: boolean,
  isDefault = false
): SynthesisVoiceLike => ({
  name,
  lang,
  localService,
  voiceURI: name,
  default: isDefault
})

const ZIRA = voice('Microsoft Zira - English (United States)', 'en-US', true)
const ARIA = voice('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false)
const VOICES = [
  voice('Microsoft David - English (United States)', 'en-US', true, true),
  ZIRA,
  ARIA,
  voice('Microsoft Neerja Online (Natural) - English (India)', 'en-IN', false),
  voice('Google UK English Female', 'en-GB', false),
  voice('Microsoft Hemant - Hindi (India)', 'hi-IN', true)
]

describe('speech synthesis voices', () => {
  it('lists the language natural first, the exact region before others, on-device before cloud', () => {
    expect(rankVoices(VOICES, 'en-IN').map((each) => each.name)).toEqual([
      'Microsoft Neerja Online (Natural) - English (India)',
      'Microsoft Aria Online (Natural) - English (United States)',
      'Microsoft David - English (United States)',
      'Microsoft Zira - English (United States)',
      'Google UK English Female'
    ])
  })

  it('marks natural names and where each voice runs', () => {
    expect(toTtsVoice(ARIA)).toMatchObject({ natural: true, processing: 'cloud' })
    expect(toTtsVoice(ZIRA)).toMatchObject({ natural: false, processing: 'on-device' })
    expect(toTtsVoice(voice('Samantha (Enhanced)', 'en-US', true)).natural).toBe(true)
  })

  it('speaks with the best on-device voice when none was chosen, a cloud voice only by id', () => {
    expect(pickVoice(VOICES, null, 'en-US')?.name).toBe('Microsoft David - English (United States)')
    expect(
      pickVoice(VOICES, 'Microsoft Aria Online (Natural) - English (United States)', 'en-US')?.name
    ).toBe('Microsoft Aria Online (Natural) - English (United States)')
    expect(pickVoice(VOICES, 'gone', 'en-US')?.localService).toBe(true)
    expect(pickVoice(VOICES, ARIA.voiceURI, 'hi-IN')?.localService).toBe(true)
    expect(
      pickVoice(
        VOICES.filter((each) => !each.localService),
        null,
        'en-US'
      )
    ).toBeNull()
  })
})
