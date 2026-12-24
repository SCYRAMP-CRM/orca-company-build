// The browser ends a recognition by itself (silence, service limits, errors). It is started again
// at once, then after 250 ms, then after 1 s. Three ends each within 1 s of their start mean the
// recogniser is not working: that is reported, and attempts go on at the slowest pace.
export const RECOGNITION_RESTART = {
  delaysMs: [0, 250, 1_000],
  quickEndMs: 1_000,
  quickEndsToFail: 3
} as const

export type RestartDecision = { delayMs: number; failed: boolean }

export class RecognitionRestarts {
  private endsInRow = 0
  private quickEndsInRow = 0

  /** A recognition that started at `startedAtMs` ended by itself at `endedAtMs`. */
  ended(startedAtMs: number, endedAtMs: number): RestartDecision {
    const quick = endedAtMs - startedAtMs < RECOGNITION_RESTART.quickEndMs
    if (!quick) {
      this.endsInRow = 0
      this.quickEndsInRow = 0
    }
    this.endsInRow += 1
    this.quickEndsInRow = quick ? this.quickEndsInRow + 1 : 0
    const { delaysMs } = RECOGNITION_RESTART
    const delayMs = delaysMs[Math.min(this.endsInRow - 1, delaysMs.length - 1)] ?? 0
    if (this.quickEndsInRow < RECOGNITION_RESTART.quickEndsToFail) {
      return { delayMs, failed: false }
    }
    this.quickEndsInRow = 0
    return { delayMs: delaysMs.at(-1) ?? 0, failed: true }
  }

  /** The caller stopped or restarted recognition itself (pause, gate): a fresh sequence. */
  reset(): void {
    this.endsInRow = 0
    this.quickEndsInRow = 0
  }
}
