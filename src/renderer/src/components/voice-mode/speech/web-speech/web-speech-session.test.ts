import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SttEvents, SttUtteranceTiming } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import { publishCaptureFrame, publishCaptureStarting, publishLiveTrack } from '../capture-hub'
import type { Recognition, RecognitionResultList } from './recognition-api'
import { createWebSpeechSttEngine } from './web-speech-stt-engine'
import { WebSpeechSession } from './web-speech-session'

class FakeRecognition implements Recognition {
  continuous = false
  interimResults = false
  lang = ''
  processLocally?: boolean
  onstart: (() => void) | null = null
  onaudiostart: (() => void) | null = null
  onresult: Recognition['onresult'] = null
  onerror: Recognition['onerror'] = null
  onend: (() => void) | null = null
  aborted = false
  track: MediaStreamTrack | undefined = undefined

  start(track?: MediaStreamTrack): void {
    this.track = track
  }

  abort(): void {
    this.aborted = true
  }

  results(...pairs: [string, boolean][]): void {
    const list: RecognitionResultList = pairs.map(([transcript, isFinal]) =>
      Object.assign([{ transcript }], { isFinal })
    )
    this.onresult?.({ results: list })
  }
}

type Logged =
  | { event: 'listening' | 'speech-start' | 'speech-end'; at: number }
  | { event: 'partial'; text: string; at: number }
  | { event: 'utterance'; text: string; timing: SttUtteranceTiming; at: number }
  | { event: 'error'; code: string; at: number }

const sessions = new Set<WebSpeechSession>()

function setup() {
  const recognitions: FakeRecognition[] = []
  const log: Logged[] = []
  const at = (): number => performance.now()
  const events: SttEvents = {
    onListening: () => log.push({ event: 'listening', at: at() }),
    onSpeechStart: () => log.push({ event: 'speech-start', at: at() }),
    onPartial: (text) => log.push({ event: 'partial', text, at: at() }),
    onUtterance: (text, timing) => log.push({ event: 'utterance', text, timing, at: at() }),
    onSpeechEnd: () => log.push({ event: 'speech-end', at: at() }),
    onError: (error) => log.push({ event: 'error', code: error.code, at: at() })
  }
  const session = new WebSpeechSession({
    lang: 'en-US',
    processLocally: false,
    events,
    secureContext: true,
    createRecognition: () => {
      const recognition = new FakeRecognition()
      recognitions.push(recognition)
      return recognition
    }
  })
  sessions.add(session)
  const latest = (): FakeRecognition => {
    const recognition = recognitions.at(-1)
    if (!recognition) {
      throw new Error('no recognition started')
    }
    return recognition
  }
  return { session, recognitions, latest, log, events }
}

async function started(harness: ReturnType<typeof setup>): Promise<void> {
  const begun = harness.session.begin()
  await vi.advanceTimersByTimeAsync(0)
  harness.latest().onaudiostart?.()
  await begun
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
})

afterEach(() => {
  for (const session of sessions) {
    session.stop()
  }
  sessions.clear()
  publishLiveTrack(null)
  vi.useRealTimers()
})

function beginOpeningTrack(): () => void {
  let finish!: () => void
  publishCaptureStarting(
    new Promise<void>((resolve) => {
      finish = resolve
    })
  )
  return finish
}

function openTrack(): void {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the stub only reads readyState.
  publishLiveTrack({ readyState: 'live' } as unknown as MediaStreamTrack)
}

function frameAt(runStartedAtMs: number | null): void {
  publishCaptureFrame({
    atMs: performance.now(),
    speaking: runStartedAtMs !== null,
    runStartedAtMs,
    lastSpeechAtMs: runStartedAtMs === null ? 0 : performance.now()
  })
}

async function quietStart(): Promise<void> {
  frameAt(null)
  await vi.advanceTimersByTimeAsync(100)
  frameAt(null)
  await vi.advanceTimersByTimeAsync(50)
}

describe('web speech session', () => {
  it('does not fall back to cloud after a local pack disappears between preflight and capture', async () => {
    let available = true
    class BrowserRecognition extends FakeRecognition {
      static async available() {
        return available ? 'available' : 'downloadable'
      }
    }
    const engine = createWebSpeechSttEngine({
      recognition: () => BrowserRecognition,
      secureContext: () => true,
      platform: () => ({ android: false, ios: false, electron: false })
    })
    expect(await engine.processing('en-US')).toBe('on-device')
    available = false
    await expect(
      engine.start({ lang: 'en-US', events: setup().events, cloudSpeechAccepted: false })
    ).rejects.toMatchObject({
      voiceError: { code: 'cloud-speech-notice-required' }
    })
  })

  it('announces listening once capture runs and delivers one utterance per speech', async () => {
    const harness = setup()
    await started(harness)
    expect(harness.log.map((entry) => entry.event)).toEqual(['listening'])
    await vi.advanceTimersByTimeAsync(1_000)
    harness.latest().results(['yes', false])
    await vi.advanceTimersByTimeAsync(300)
    harness.latest().results(['yes allow it', false])
    await vi.advanceTimersByTimeAsync(1_000)
    harness.latest().results(['yes allow it', true])
    await vi.advanceTimersByTimeAsync(0)
    const speechStart = harness.log.find((entry) => entry.event === 'speech-start')
    const utterance = harness.log.find((entry) => entry.event === 'utterance')
    expect(utterance).toMatchObject({ text: 'yes allow it' })
    if (!speechStart || !utterance || utterance.event !== 'utterance') {
      throw new Error('missing events')
    }
    expect(utterance.timing.startedAtMs).toBeGreaterThanOrEqual(speechStart.at)
    expect(utterance.timing.speechEndedAtMs).toBe(speechStart.at + 300)
  })

  it('drops a result that arrives after pause() and listens again on resume()', async () => {
    const harness = setup()
    await started(harness)
    const first = harness.latest()
    first.results(['hello', false])
    harness.session.pause()
    expect(first.aborted).toBe(true)
    first.results(['hello there secret', false])
    await vi.advanceTimersByTimeAsync(5_000)
    expect(harness.log.map((entry) => entry.event)).toEqual([
      'listening',
      'speech-start',
      'partial',
      'speech-end'
    ])
    harness.session.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.recognitions).toHaveLength(2)
    harness.latest().onaudiostart?.()
    expect(harness.log.at(-1)?.event).toBe('listening')
  })

  it('stops capture while gated and drops what the closed recognition still sends', async () => {
    const harness = setup()
    await started(harness)
    harness.session.gate(true)
    harness.recognitions[0]?.results(['the assistant talking', false])
    harness.session.gate(false)
    await vi.advanceTimersByTimeAsync(0)
    harness.latest().onaudiostart?.()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(harness.log.map((entry) => entry.event)).toEqual(['listening', 'listening'])
  })

  it('restarts after the browser ends it, backing off, and reports three quick ends', async () => {
    const harness = setup()
    await started(harness)
    await vi.advanceTimersByTimeAsync(8_000)
    harness.latest().onend?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.recognitions).toHaveLength(2)
    harness.latest().onend?.()
    await vi.advanceTimersByTimeAsync(249)
    expect(harness.recognitions).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(harness.recognitions).toHaveLength(3)
    harness.latest().onend?.()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.recognitions).toHaveLength(4)
    expect(harness.log.some((entry) => entry.event === 'error')).toBe(false)
    harness.latest().onend?.()
    expect(harness.log.at(-1)).toMatchObject({ event: 'error', code: 'stt-failed' })
  })

  // Switching engines mid-session calls stop(); the next engine starts right after. Nothing of this
  // one may start later, also when its recognition had already ended and a restart was pending.
  it('starts nothing after stop() when the recognition already ended and a restart was pending', async () => {
    const harness = setup()
    await started(harness)
    await vi.advanceTimersByTimeAsync(8_000)
    harness.latest().onend?.()
    await vi.advanceTimersByTimeAsync(0)
    expect(harness.recognitions).toHaveLength(2)
    // A quick end: the next start waits 250 ms.
    harness.latest().onend?.()
    harness.session.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(harness.recognitions).toHaveLength(2)
    // Nothing was running, so there was nothing to abort.
    expect(harness.recognitions.some((recognition) => recognition.aborted)).toBe(false)
  })

  it('starts nothing after stop() while a restart still waits for the microphone track', async () => {
    const harness = setup()
    await started(harness)
    await vi.advanceTimersByTimeAsync(8_000)
    const finish = beginOpeningTrack()
    harness.latest().onend?.()
    await vi.advanceTimersByTimeAsync(0)
    harness.session.stop()
    finish()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.recognitions).toHaveLength(1)
  })

  it('treats no-speech and aborted as normal and a denied microphone as fatal', async () => {
    const harness = setup()
    await started(harness)
    harness.latest().onerror?.({ error: 'no-speech' })
    harness.latest().onerror?.({ error: 'aborted' })
    expect(harness.log.some((entry) => entry.event === 'error')).toBe(false)
    harness.latest().onerror?.({ error: 'not-allowed' })
    expect(harness.log.at(-1)).toMatchObject({ event: 'error', code: 'mic-denied' })
  })

  it('rejects start with the mapped code when capture never began', async () => {
    const harness = setup()
    const begun = harness.session.begin()
    await vi.advanceTimersByTimeAsync(0)
    harness.latest().onerror?.({ error: 'audio-capture' })
    await expect(begun).rejects.toEqual(new VoiceFailure('mic-missing'))
  })

  it('dates an utterance from the monitor run, never before its onSpeechStart', async () => {
    const track = { readyState: 'live' }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the session only reads readyState and hands the track to the fake recognition.
    publishLiveTrack(track as unknown as MediaStreamTrack)
    const harness = setup()
    await started(harness)
    expect(harness.latest().track).toBe(track)
    await quietStart()
    const runStart = performance.now()
    const frame = (speaking: boolean): void =>
      publishCaptureFrame({
        atMs: performance.now(),
        speaking,
        runStartedAtMs: speaking ? runStart : null,
        lastSpeechAtMs: speaking ? performance.now() : runStart + 400
      })
    for (let step = 0; step < 8; step += 1) {
      frame(true)
      await vi.advanceTimersByTimeAsync(50)
    }
    frame(false)
    await vi.advanceTimersByTimeAsync(100)
    harness.latest().results(['stop', true])
    await vi.advanceTimersByTimeAsync(1_000)
    const speechStart = harness.log.find((entry) => entry.event === 'speech-start')
    const utterance = harness.log.find((entry) => entry.event === 'utterance')
    if (!speechStart || !utterance || utterance.event !== 'utterance') {
      throw new Error('missing events')
    }
    expect(speechStart.at).toBe(runStart + 200)
    expect(utterance.timing.startedAtMs).toBe(speechStart.at)
  })

  it('starts the next utterance from a run that began after the last word', async () => {
    const harness = setup()
    await started(harness)
    harness.latest().results(['stop', false])
    const lastWordAt = performance.now()
    await vi.advanceTimersByTimeAsync(800)
    // The user speaks again before "stop" is delivered at 1,200 ms of quiet.
    const runStart = performance.now()
    for (let step = 0; step <= 12; step += 1) {
      publishCaptureFrame({
        atMs: performance.now(),
        speaking: true,
        runStartedAtMs: runStart,
        lastSpeechAtMs: performance.now()
      })
      await vi.advanceTimersByTimeAsync(50)
    }
    const events = harness.log.map((entry) => entry.event)
    expect(events).toEqual(['listening', 'speech-start', 'partial', 'utterance', 'speech-start'])
    expect(harness.log.at(-1)?.at).toBe(lastWordAt + 1_200)
  })

  it('ends a monitor run that brought no words and replaces the recognition', async () => {
    publishLiveTrack(null)
    const harness = setup()
    await started(harness)
    const runStart = performance.now()
    for (let step = 0; step < 6; step += 1) {
      publishCaptureFrame({
        atMs: performance.now(),
        speaking: true,
        runStartedAtMs: runStart,
        lastSpeechAtMs: performance.now()
      })
      await vi.advanceTimersByTimeAsync(50)
    }
    publishCaptureFrame({
      atMs: performance.now(),
      speaking: false,
      runStartedAtMs: null,
      lastSpeechAtMs: runStart + 250
    })
    await vi.advanceTimersByTimeAsync(1_499)
    expect(harness.log.at(-1)?.event).toBe('speech-start')
    await vi.advanceTimersByTimeAsync(1)
    expect(harness.log.at(-1)?.event).toBe('speech-end')
    expect(harness.recognitions).toHaveLength(2)
  })
  // Review CRIT-4: the user answers within the ungate delay; the restarted recogniser hears only the tail.
  async function clippedAnswer(harness: ReturnType<typeof setup>, quietAfterRunMs: number) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the session only reads readyState and hands the track to the fake recognition.
    publishLiveTrack({ readyState: 'live' } as unknown as MediaStreamTrack)
    await started(harness)
    harness.session.gate(true)
    await vi.advanceTimersByTimeAsync(1_000)
    const runStart = performance.now()
    const frame = (speaking: boolean): void =>
      publishCaptureFrame({
        atMs: performance.now(),
        speaking,
        runStartedAtMs: speaking ? runStart : null,
        lastSpeechAtMs: speaking ? performance.now() : runStart + 600
      })
    frame(true)
    await vi.advanceTimersByTimeAsync(100)
    harness.session.gate(false)
    await vi.advanceTimersByTimeAsync(0)
    harness.latest().onaudiostart?.()
    for (let step = 0; step < 10; step += 1) {
      frame(true)
      await vi.advanceTimersByTimeAsync(50)
    }
    frame(false)
    await vi.advanceTimersByTimeAsync(quietAfterRunMs)
    frame(false)
  }

  it('never delivers the words of speech already under way when capture reopened', async () => {
    const harness = setup()
    await clippedAnswer(harness, 100)
    harness.latest().results(['allow it', false])
    await vi.advanceTimersByTimeAsync(300)
    harness.latest().results(['allow it', true])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(harness.log.some((entry) => entry.event === 'utterance')).toBe(false)
    expect(harness.log.at(-1)?.event).toBe('speech-end')
  })

  it('delivers speech that starts after the clipped speech and its words window', async () => {
    const harness = setup()
    await clippedAnswer(harness, 1_600)
    harness.latest().results(['deny', true])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(harness.log.find((entry) => entry.event === 'utterance')).toMatchObject({ text: 'deny' })
  })

  it('replaces a recognition opened mid-speech once quiet and accepts the next complete request', async () => {
    const harness = setup()
    await clippedAnswer(harness, 0)
    const clipped = harness.latest()
    await vi.advanceTimersByTimeAsync(400)
    frameAt(null)
    await vi.advanceTimersByTimeAsync(0)
    expect(clipped.aborted).toBe(true)
    harness.latest().onaudiostart?.()
    await quietStart()
    clipped.results(['allow it', true])
    await vi.advanceTimersByTimeAsync(2_000)
    harness.latest().results(['tell me the status', true])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.log.filter((entry) => entry.event === 'utterance')).toMatchObject([
      { text: 'tell me the status' }
    ])
  })

  it('drops speech in progress when a paused microphone returns and accepts the next full answer', async () => {
    openTrack()
    const harness = setup()
    await started(harness)
    harness.session.pause()
    publishLiveTrack(null)
    const finishOpening = beginOpeningTrack()
    harness.session.resume()
    await vi.advanceTimersByTimeAsync(750)
    openTrack()
    finishOpening()
    await vi.advanceTimersByTimeAsync(50)
    harness.latest().onaudiostart?.()
    const start = performance.now()
    frameAt(start)
    await vi.advanceTimersByTimeAsync(250)
    frameAt(start)
    await vi.advanceTimersByTimeAsync(200)
    frameAt(null)
    await vi.advanceTimersByTimeAsync(250)
    harness.latest().results(['allow it', true])
    await vi.advanceTimersByTimeAsync(1_500)
    expect(harness.log.filter((entry) => entry.event === 'utterance')).toEqual([])
    expect(harness.log.some((entry) => entry.event === 'partial')).toBe(false)
    expect(harness.session.mayAllowAt(start + 250)).toBe(false)
    expect(harness.session.mayAllowAt(performance.now())).toBe(true)
    harness.latest().results(['allow it', true], ['deny', true])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.log.filter((entry) => entry.event === 'utterance')).toMatchObject([
      { text: 'deny' }
    ])
  })

  it('rejects delayed words of speech that began while recognition restarted on a live track', async () => {
    openTrack()
    const harness = setup()
    await started(harness)
    await quietStart()
    await vi.advanceTimersByTimeAsync(2_000)
    harness.latest().onend?.()
    const start = performance.now()
    frameAt(start)
    await vi.advanceTimersByTimeAsync(0)
    harness.latest().onaudiostart?.()
    await vi.advanceTimersByTimeAsync(200)
    frameAt(null)
    await vi.advanceTimersByTimeAsync(1_000)
    harness.latest().results(['allow it', true])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.log.filter((entry) => entry.event === 'utterance')).toEqual([])
    expect(harness.session.mayAllowAt(start + 1_200)).toBe(false)
  })

  it('holds back approvals after a hard open, then permits a quick answer after an ordinary quiet ungate', async () => {
    openTrack()
    const harness = setup()
    await started(harness)
    await quietStart()
    const early = performance.now()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(harness.session.mayAllowAt(early)).toBe(false)
    harness.session.gate(true)
    harness.session.gate(false)
    await vi.advanceTimersByTimeAsync(0)
    harness.latest().onaudiostart?.()
    await quietStart()
    expect(harness.session.mayAllowAt(performance.now())).toBe(true)
    harness.latest().results(['yes', true])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.log.filter((entry) => entry.event === 'utterance')).toMatchObject([
      { text: 'yes' }
    ])
  })

  it('ignores an obsolete microphone opening when muted again before the first resume finished', async () => {
    const harness = setup()
    await started(harness)
    harness.session.pause()
    const finishFirst = beginOpeningTrack()
    harness.session.resume()
    harness.session.pause()
    const finishSecond = beginOpeningTrack()
    harness.session.resume()
    finishFirst()
    await vi.advanceTimersByTimeAsync(200)
    expect(harness.recognitions).toHaveLength(1)
    openTrack()
    finishSecond()
    await vi.advanceTimersByTimeAsync(300)
    harness.latest().onaudiostart?.()
    expect(harness.latest().track?.readyState).toBe('live')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(harness.session.mayAllowAt(performance.now())).toBe(false)
    harness.latest().results(['allow', true])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(harness.log.some((entry) => entry.event === 'utterance')).toBe(false)
  })
})
