// Require a clean boundary after each recognition start. A clipped "don't allow it" can sound like "allow it".
import { currentCaptureFrame, type CaptureFrame } from '../capture-hub'
import type { UtteranceDecision, UtteranceTracker } from './utterance-tracker'

const OPEN_QUIET_MS = 100

export class ClippedSpeech {
  private track: MediaStreamTrack | null = null
  private hardOpen = true
  private observedSpeech = false
  private quietSinceMs: number | null = null
  private dropThroughMs = Number.NEGATIVE_INFINITY
  private audioStartMs = 0
  private allowAfterMs = Number.POSITIVE_INFINITY
  private clippedContinuation = false
  private runActive = false
  private ignoredRunStartMs: number | null = null

  constructor(private readonly timing: { monitorRunMs: number; wordsAfterRunMs: number }) {}

  pause(): void {
    this.track = null
  }

  reopened(track: MediaStreamTrack | null, resumeOrUngate: boolean): void {
    // Only a routine ungate on the same live track may reuse the previous approval boundary.
    this.hardOpen = !resumeOrUngate || this.track !== track || !Number.isFinite(this.allowAfterMs)
    if (this.hardOpen) {
      this.allowAfterMs = Number.POSITIVE_INFINITY
    }
    this.track = track
    this.observedSpeech = currentCaptureFrame()?.speaking === true
    this.quietSinceMs = null
    this.dropThroughMs = track ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
    this.clippedContinuation = false
    this.runActive = false
    this.ignoredRunStartMs = null
  }

  capturing(atMs: number): void {
    this.audioStartMs = atMs
  }

  mayAllowAt(startedAtMs: number): boolean {
    return this.track?.readyState === 'live' && startedAtMs > this.allowAfterMs
  }

  private checkOpening(frame: CaptureFrame, capturing: boolean): void {
    if (this.dropThroughMs !== Number.POSITIVE_INFINITY) {
      return
    }
    if (frame.speaking) {
      this.observedSpeech = true
      this.quietSinceMs = null
      return
    }
    if (!capturing) {
      return
    }
    // A detected run already includes the monitor's quiet hangover. Allow time for its delayed words.
    this.quietSinceMs ??= frame.atMs
    if (this.observedSpeech) {
      this.dropThroughMs = frame.atMs + this.timing.wordsAfterRunMs
    } else if (!this.hardOpen || frame.atMs - this.quietSinceMs >= OPEN_QUIET_MS) {
      this.dropThroughMs = frame.atMs
    }
    if (this.hardOpen) {
      this.allowAfterMs = Math.max(
        this.dropThroughMs,
        this.audioStartMs + this.timing.wordsAfterRunMs
      )
    }
  }

  // Chrome may stop returning words when a recognition begins in the middle of speech.
  needsFreshRun(atMs: number, quietMs: number): boolean {
    return (
      this.observedSpeech &&
      this.quietSinceMs !== null &&
      atMs - this.quietSinceMs >= quietMs &&
      atMs < this.dropThroughMs
    )
  }

  /** True when the monitor starts a new utterance before any words arrive. */
  frame(frame: CaptureFrame, capturing: boolean, tracker: UtteranceTracker): boolean {
    this.checkOpening(frame, capturing)
    const runStart = frame.runStartedAtMs
    const active =
      runStart !== null && runStart > this.dropThroughMs && runStart !== this.ignoredRunStartMs
    let started = false
    if (active) {
      const speechMs = frame.speechMs ?? frame.atMs - runStart
      if (!tracker.inProgress && speechMs >= this.timing.monitorRunMs) {
        tracker.begin(frame.atMs)
        started = true
      }
      if (!tracker.hasWords) {
        tracker.expectWordsBy(null)
      }
    } else if (this.runActive && tracker.inProgress && !tracker.hasWords) {
      tracker.expectWordsBy(frame.atMs + this.timing.wordsAfterRunMs)
    }
    if (runStart === null) {
      this.ignoredRunStartMs = null
    }
    this.runActive = active
    return started
  }

  covers(startedAtMs: number): boolean {
    return this.clippedContinuation || startedAtMs <= this.dropThroughMs
  }

  discard(decision: Extract<UtteranceDecision, { kind: 'utterance' }>): boolean {
    // A run that carried these words must not start another utterance after delivery.
    const runStart = currentCaptureFrame()?.runStartedAtMs ?? null
    if (runStart !== null && runStart <= decision.timing.speechEndedAtMs) {
      this.ignoredRunStartMs = runStart
    }
    const clipped = this.covers(decision.timing.startedAtMs)
    this.clippedContinuation = clipped && decision.continues
    return clipped
  }
}
