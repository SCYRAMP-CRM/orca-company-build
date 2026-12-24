// "The user is talking", from one level window (rms, peak) at a time: an adaptive noise floor and
// two thresholds with a hang-over, so a run starts on a clear rise and ends only after a real
// pause. No model, no dependency.

export const SPEECH_ONSET = {
  initialFloor: 0.004,
  minFloor: 0.0015,
  /** Per window, while quiet: how far the floor moves toward a louder or a quieter level. */
  floorRise: 0.02,
  floorFall: 0.25,
  /** A run starts above floor x onRatio (about +10 dB) and holds above floor x offRatio. */
  onRatio: 3.2,
  offRatio: 1.8,
  /** Never speech below this level, whatever the floor (digital silence, a quiet room). */
  minSpeechRms: 0.008,
  /** Below the hold threshold this long ends a run. */
  hangoverMs: 200,
  /** Speech pauses within seconds; a run longer than this is probably a noise that began
   *  suddenly, so the floor starts creeping up to it and the run ends once it is absorbed. */
  longRunMs: 4_000,
  floorRiseInLongRun: 0.01,
  /** Length assumed for a window when the gap to the previous one is unknown or a stall. */
  windowMs: 50,
  maxWindowMs: 100
} as const

export type OnsetState = {
  floor: number
  speaking: boolean
  runStartedAtMs: number | null
  lastSpeechAtMs: number
  quietSinceMs: number | null
  /** Time of the windows in this run at or above the hold level: speech, not the hang-over
   *  after it (review MAJ-16, MAJ-19). A threshold such as 150 ms is measured on this. */
  speechMs: number
  lastWindowAtMs: number | null
}

export function createOnsetState(): OnsetState {
  return {
    floor: SPEECH_ONSET.initialFloor,
    speaking: false,
    runStartedAtMs: null,
    lastSpeechAtMs: 0,
    quietSinceMs: null,
    speechMs: 0,
    lastWindowAtMs: null
  }
}

export function detectSpeechOnset(state: OnsetState, rms: number, nowMs: number): OnsetState {
  const next = detectRun(state, rms, nowMs)
  const windowMs =
    state.lastWindowAtMs === null
      ? SPEECH_ONSET.windowMs
      : Math.min(SPEECH_ONSET.maxWindowMs, Math.max(0, nowMs - state.lastWindowAtMs))
  const loud = next.speaking && next.lastSpeechAtMs === nowMs
  // The first loud window is the run's start; each later loud one adds the time since the last.
  // A dip of one window is tolerated; two or more quiet windows start the count again.
  const dipped = next.quietSinceMs !== null && nowMs - next.quietSinceMs >= windowMs
  const restarted = loud && state.quietSinceMs !== null && nowMs - state.quietSinceMs > windowMs
  const speechMs =
    !next.speaking || !state.speaking || dipped || restarted
      ? 0
      : state.speechMs + (loud ? windowMs : 0)
  return { ...next, speechMs, lastWindowAtMs: nowMs }
}

function detectRun(state: OnsetState, rms: number, nowMs: number): OnsetState {
  const onLevel = Math.max(state.floor * SPEECH_ONSET.onRatio, SPEECH_ONSET.minSpeechRms)
  const holdLevel = Math.max(state.floor * SPEECH_ONSET.offRatio, SPEECH_ONSET.minSpeechRms * 0.75)
  if (!state.speaking) {
    if (rms >= onLevel) {
      return {
        ...state,
        speaking: true,
        runStartedAtMs: nowMs,
        lastSpeechAtMs: nowMs,
        quietSinceMs: null
      }
    }
    const rate = rms > state.floor ? SPEECH_ONSET.floorRise : SPEECH_ONSET.floorFall
    return {
      ...state,
      floor: Math.max(SPEECH_ONSET.minFloor, state.floor + (rms - state.floor) * rate)
    }
  }
  const floor =
    state.runStartedAtMs !== null && nowMs - state.runStartedAtMs > SPEECH_ONSET.longRunMs
      ? state.floor + (rms - state.floor) * SPEECH_ONSET.floorRiseInLongRun
      : state.floor
  if (rms >= holdLevel) {
    return { ...state, floor, lastSpeechAtMs: nowMs, quietSinceMs: null }
  }
  const quietSinceMs = state.quietSinceMs ?? nowMs
  if (nowMs - quietSinceMs < SPEECH_ONSET.hangoverMs) {
    return { ...state, floor, quietSinceMs }
  }
  return { ...state, floor, speaking: false, runStartedAtMs: null, quietSinceMs: null }
}
