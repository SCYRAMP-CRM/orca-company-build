import { describe, expect, it } from 'vitest'
import {
  LOCAL_UTTERANCE,
  LocalUtteranceSegmenter,
  type SegmenterEvent
} from './local-utterance-segmenter'

const LOUD = 0.1
const QUIET = 0.001

type Timed = SegmenterEvent & { atMs: number }

/** Level windows every 50 ms and 100 ms frames (stamped with their arrival), as the worklet sends. */
function feed(
  segmenter: LocalUtteranceSegmenter,
  fromMs: number,
  toMs: number,
  rmsAt: (atMs: number) => number,
  out: Timed[]
): void {
  for (let atMs = fromMs; atMs < toMs; atMs += 50) {
    if (atMs % 100 === 0) {
      const frame = new Float32Array(1600).fill(atMs)
      out.push(...segmenter.frame(frame, atMs).map((event) => ({ ...event, atMs })))
    }
    out.push(...segmenter.level(rmsAt(atMs), atMs).map((event) => ({ ...event, atMs })))
  }
}

function speechBetween(startMs: number, endMs: number): (atMs: number) => number {
  return (atMs) => (atMs >= startMs && atMs < endMs ? LOUD : QUIET)
}

describe('LocalUtteranceSegmenter', () => {
  it('opens an utterance after 200 ms of speech, with the 300 ms before the run as pre-roll', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    feed(segmenter, 0, 1_400, speechBetween(1_050, 5_000), events)
    const begin = events.find((event) => event.type === 'begin')
    expect(begin?.atMs).toBe(1_250)
    // Frames that arrived after 750 ms (run start 1050 - 300): 800, 900, 1000, 1100, 1200.
    expect(begin?.type === 'begin' && begin.frames.map((frame) => frame[0])).toEqual([
      800, 900, 1_000, 1_100, 1_200
    ])
    expect(events.find((event) => event.type === 'confirm')?.atMs).toBe(1_350)
  })

  it('passes later frames on as audio and ends 700 ms after the last speech', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    feed(segmenter, 0, 4_000, speechBetween(1_050, 2_050), events)
    const audio = events.filter((event) => event.type === 'audio')
    expect(audio.length).toBeGreaterThan(0)
    const end = events.find((event) => event.type === 'end')
    expect(end).toMatchObject({ type: 'end', keep: true, speechEndedAtMs: 2_000, continues: false })
    expect(end?.atMs).toBe(2_000 + LOCAL_UTTERANCE.endQuietMs)
    expect(events.filter((event) => event.type === 'begin')).toHaveLength(1)
  })

  it('keeps a pause shorter than the end wait inside one utterance', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    const rms = (atMs: number): number =>
      (atMs >= 1_000 && atMs < 1_600) || (atMs >= 2_000 && atMs < 2_600) ? LOUD : QUIET
    feed(segmenter, 0, 4_000, rms, events)
    expect(events.filter((event) => event.type === 'begin')).toHaveLength(1)
    expect(events.filter((event) => event.type === 'end')).toHaveLength(1)
  })

  it('drops a blip that never reaches 300 ms of speech', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    feed(segmenter, 0, 3_000, speechBetween(1_050, 1_310), events)
    expect(events.some((event) => event.type === 'begin')).toBe(true)
    expect(events.some((event) => event.type === 'confirm')).toBe(false)
    expect(events.find((event) => event.type === 'end')).toMatchObject({ keep: false })
  })

  it('ends a long utterance at the cap and opens the next one without losing audio', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    // Talk with a 250 ms breath every 2 s, for 30 s.
    const rms = (atMs: number): number =>
      atMs >= 1_000 && atMs < 31_000 && (atMs - 1_000) % 2_000 < 1_750 ? LOUD : QUIET
    feed(segmenter, 0, 32_000, rms, events)
    const firstEnd = events.find((event) => event.type === 'end')
    expect(firstEnd).toMatchObject({ keep: true, continues: true })
    const begins = events.filter((event) => event.type === 'begin')
    expect(begins).toHaveLength(2)
    expect((firstEnd?.atMs ?? 0) - begins[0].atMs).toBe(LOCAL_UTTERANCE.maxUtteranceMs)
    expect(begins[1].atMs - (firstEnd?.atMs ?? 0)).toBeLessThanOrEqual(100)
  })

  it('forgets everything on reset', () => {
    const segmenter = new LocalUtteranceSegmenter()
    const events: Timed[] = []
    feed(segmenter, 0, 1_400, speechBetween(1_050, 5_000), events)
    segmenter.reset()
    const after: Timed[] = []
    feed(segmenter, 1_400, 1_500, () => LOUD, after)
    expect(after).toEqual([])
  })
})
