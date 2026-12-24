import { describe, expect, it } from 'vitest'
import { BrowserMicMonitor } from './mic-monitor'
import { createOnsetState, detectSpeechOnset, type OnsetState } from './speech-onset-detector'

const WINDOW_MS = 50

/** Feeds one rms value per 50 ms window and returns the state after each. */
function feed(levels: readonly number[], start: OnsetState = createOnsetState()): OnsetState[] {
  const states: OnsetState[] = []
  let state = start
  levels.forEach((rms, index) => {
    state = detectSpeechOnset(state, rms, index * WINDOW_MS)
    states.push(state)
  })
  return states
}

const repeat = (rms: number, windows: number): number[] =>
  Array.from({ length: windows }, () => rms)

describe('speech onset detector', () => {
  it('starts a run on a clear rise over the noise floor and dates it there', () => {
    const states = feed([...repeat(0.003, 40), ...repeat(0.06, 10)])
    expect(states[39]?.speaking).toBe(false)
    expect(states[40]).toMatchObject({ speaking: true, runStartedAtMs: 40 * WINDOW_MS })
  })

  it('absorbs a steady noise that starts suddenly', () => {
    // A fan switched on in a quiet room looks like speech at first; within 10 s it is the floor.
    const states = feed([...repeat(0.002, 20), ...repeat(0.02, 400)])
    expect(states[20]?.speaking).toBe(true)
    expect(states.slice(200).some((state) => state.speaking)).toBe(false)
    expect(states.at(-1)?.floor).toBeGreaterThan(0.015)
  })

  it('holds a run through short dips and ends it after the hang-over', () => {
    const quiet = repeat(0.003, 40)
    const speech = [...repeat(0.08, 6), 0.004, 0.004, ...repeat(0.08, 6)]
    const states = feed([...quiet, ...speech, ...repeat(0.003, 10)])
    const runStart = 40 * WINDOW_MS
    expect(states.slice(40, 54).every((state) => state.runStartedAtMs === runStart)).toBe(true)
    // Last speech window is index 53; quiet from 54; the run ends 200 ms later at index 58.
    expect(states[57]?.speaking).toBe(true)
    expect(states[58]).toMatchObject({ speaking: false, lastSpeechAtMs: 53 * WINDOW_MS })
  })

  it('ignores digital silence and very quiet sound whatever the floor', () => {
    const states = feed([...repeat(0, 50), ...repeat(0.006, 20)])
    expect(states.some((state) => state.speaking)).toBe(false)
  })
})

describe('microphone monitor speech subscription', () => {
  it('fires once per run when the run has lasted the minimum', () => {
    const monitor = new BrowserMicMonitor(async () => {
      throw new Error('not opened in this test')
    })
    const fired: number[] = []
    let now = 0
    monitor.subscribeSpeech(() => fired.push(now), { minMs: 150 })
    const levels = [
      ...repeat(0.003, 40),
      ...repeat(0.07, 10),
      ...repeat(0.003, 10),
      ...repeat(0.07, 4)
    ]
    for (const rms of levels) {
      monitor.onLevel({ rms, peak: rms * 3 }, now)
      now += WINDOW_MS
    }
    // Runs start at windows 40 and 60; each fires 150 ms (three windows) after its start.
    expect(fired).toEqual([43 * WINDOW_MS, 63 * WINDOW_MS])
    expect(monitor.speaking()).toBe(true)
    expect(monitor.lastSpeechAtMs()).toBe(63 * WINDOW_MS)
  })

  // Review MAJ-16, MAJ-19: the 200 ms hang-over is not speech.
  it('a single 50 ms click never reaches the 150 ms or 200 ms thresholds', () => {
    const monitor = new BrowserMicMonitor(async () => {
      throw new Error('not opened in this test')
    })
    const fired: number[] = []
    let now = 0
    monitor.subscribeSpeech(() => fired.push(150), { minMs: 150 })
    monitor.subscribeSpeech(() => fired.push(200), { minMs: 200 })
    for (const rms of [...repeat(0.003, 40), 0.07, ...repeat(0.003, 10)]) {
      monitor.onLevel({ rms, peak: rms * 3 }, now)
      now += WINDOW_MS
    }
    expect(fired).toEqual([])
  })

  it('keys clicked 150 ms apart are not speech at all', () => {
    const clicks = Array.from({ length: 18 }, (_, i) => (i % 3 === 0 ? 0.07 : 0.003))
    const states = feed([...repeat(0.003, 40), ...clicks])
    expect(Math.max(...states.map((state) => state.speechMs))).toBe(0)
  })
})
