import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TtsEvents } from '../../contracts-speech'
import {
  SpeechSynthesisSpeaker,
  type SynthesisPort,
  type UtteranceHandlers
} from './speech-synthesis-speaker'

type Spoken = { text: string; voice: string | null; handlers: UtteranceHandlers }

function setup(rate = 1) {
  const spoken: Spoken[] = []
  const log: string[] = []
  let cancels = 0
  const port: SynthesisPort<string> = {
    speak: (text, voice, handlers) => spoken.push({ text, voice, handlers }),
    cancel: () => {
      cancels += 1
    }
  }
  const events: TtsEvents = {
    onStart: () => log.push('start'),
    onIdle: () => log.push('idle'),
    onError: (error) => log.push(`error:${error.code}`)
  }
  const speaker = new SpeechSynthesisSpeaker(port, 'chosen', 'fallback', rate, events)
  const current = (): Spoken => {
    const last = spoken.at(-1)
    if (!last) {
      throw new Error('nothing spoken')
    }
    return last
  }
  return { speaker, spoken, log, current, cancels: () => cancels }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('speech synthesis speaker', () => {
  it('speaks one utterance per piece and reports audible and idle edges', async () => {
    const { speaker, spoken, log, current } = setup()
    speaker.say('First sentence.')
    speaker.say('Second sentence.')
    expect(spoken.map((each) => each.text)).toEqual(['First sentence.'])
    current().handlers.onstart()
    current().handlers.onend()
    current().handlers.onstart()
    const drained = speaker.drained()
    current().handlers.onend()
    await drained
    expect(spoken.map((each) => each.text)).toEqual(['First sentence.', 'Second sentence.'])
    expect(log).toEqual(['start', 'idle'])
  })

  it('returns only what was heard of the pieces queued since beginReply()', () => {
    const { speaker, current } = setup()
    speaker.beginReply()
    speaker.say('An earlier reply.')
    current().handlers.onstart()
    current().handlers.onend()
    speaker.beginReply()
    speaker.say('I will ask the agent.')
    speaker.say('It wants to edit index dot T S.')
    current().handlers.onstart()
    current().handlers.onend()
    current().handlers.onstart()
    // "It wants to " has been spoken; "edit" is starting.
    current().handlers.onboundary('word', 'It wants to '.length)
    expect(speaker.cancel()).toBe('I will ask the agent. It wants to')
  })

  it('estimates conservatively when the voice reports no word boundaries', async () => {
    const { speaker, current } = setup()
    speaker.beginReply()
    speaker.say('One two three four five six seven eight nine ten.')
    current().handlers.onstart()
    // 1.2 s at 12 characters a second: "One two three " fits, the next word does not.
    await vi.advanceTimersByTimeAsync(1_200)
    expect(speaker.cancel()).toBe('One two three')
  })

  it('retries once on the fallback voice when a piece never starts, then fails', async () => {
    const { speaker, spoken, log, cancels } = setup()
    speaker.say('Hello there.')
    await vi.advanceTimersByTimeAsync(2_499)
    expect(spoken).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(spoken.map((each) => each.voice)).toEqual(['chosen', 'fallback'])
    expect(cancels()).toBe(1)
    const drained = speaker.drained()
    await vi.advanceTimersByTimeAsync(2_500)
    await drained
    expect(log).toEqual(['error:tts-failed'])
    expect(spoken).toHaveLength(2)
  })

  it('fails the reply and drops the tail when a started piece never ends', async () => {
    const { speaker, spoken, log, current, cancels } = setup()
    speaker.beginReply()
    speaker.say('Short.')
    speaker.say('Next one.')
    current().handlers.onstart()
    const stalled = current()
    const drained = speaker.drained()
    await vi.advanceTimersByTimeAsync(4_000)
    await drained
    stalled.handlers.onend()
    expect(cancels()).toBe(1)
    expect(spoken.map((each) => each.text)).toEqual(['Short.'])
    expect(speaker.cancel()).toBe('')
    expect(log).toEqual(['start', 'error:tts-failed', 'idle'])
  })

  it.each(['interrupted', 'canceled', 'synthesis-failed'])(
    'aborts on a live %s error',
    async (error) => {
      const { speaker, spoken, log, current } = setup()
      speaker.beginReply()
      speaker.say('Run command: npm test')
      speaker.say('Say allow or deny.')
      const piece = current()
      piece.handlers.onstart()
      piece.handlers.onboundary('word', 'Run command: '.length)
      const drained = speaker.drained()
      piece.handlers.onerror(error)
      piece.handlers.onend()
      await drained
      expect(log).toEqual(['start', 'error:tts-failed', 'idle'])
      expect(speaker.cancel()).toBe('Run command:')
      speaker.say('Never play this tail.')
      speaker.beginReply()
      speaker.say('A new reply.')
      expect(spoken.map((each) => each.text)).toEqual(['Run command: npm test', 'A new reply.'])
      current().handlers.onstart()
      current().handlers.onend()
    }
  )

  it('rejects an end event without a start in the middle of a readout', async () => {
    const { speaker, log, current } = setup()
    speaker.say('The agent asks for permission.')
    speaker.say('Run command: npm test')
    speaker.say('Say allow or deny.')
    current().handlers.onstart()
    current().handlers.onend()
    current().handlers.onend()
    await speaker.drained()
    expect(log).toEqual(['start', 'error:tts-failed', 'idle'])
    expect(speaker.cancel()).toBe('The agent asks for permission.')
  })

  it('lets a slow voice finish while word boundaries are progressing', async () => {
    const { speaker, log, current } = setup()
    speaker.say('One two.')
    current().handlers.onstart()
    await vi.advanceTimersByTimeAsync(3_000)
    current().handlers.onboundary('word', 4)
    await vi.advanceTimersByTimeAsync(2_000)
    current().handlers.onend()
    expect(log).toEqual(['start', 'idle'])
    expect(speaker.cancel()).toBe('One two.')
  })

  it('ignores the interrupted error its own cancel causes', () => {
    const { speaker, log, current } = setup()
    speaker.say('Something long enough.')
    const first = current()
    first.handlers.onstart()
    speaker.cancel()
    first.handlers.onerror('interrupted')
    first.handlers.onend()
    expect(log).toEqual(['start'])
  })
})
