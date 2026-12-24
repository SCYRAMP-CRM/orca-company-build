import { describe, expect, it } from 'vitest'
import { hostSpeechGpuOff, hostUnloadDelayMs } from './speech-host-overrides'

describe('host speech overrides from the launcher environment', () => {
  it('turns the GPU off only for ORCA_SPEECH_GPU=off', () => {
    expect(hostSpeechGpuOff({ ORCA_SPEECH_GPU: 'off' })).toBe(true)
    expect(hostSpeechGpuOff({})).toBe(false)
    expect(hostSpeechGpuOff({ ORCA_SPEECH_GPU: 'on' })).toBe(false)
  })

  it('accepts exactly the Voice pane unload choices', () => {
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '0' })).toBe(0)
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '15' })).toBe(15 * 60_000)
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: 'never' })).toBeNull()
  })

  it('changes nothing when unset or invalid', () => {
    expect(hostUnloadDelayMs({})).toBeUndefined()
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '' })).toBeUndefined()
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '7' })).toBeUndefined()
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '-1' })).toBeUndefined()
    expect(hostUnloadDelayMs({ ORCA_SPEECH_UNLOAD_AFTER_MINUTES: '0x10' })).toBeUndefined()
  })
})
