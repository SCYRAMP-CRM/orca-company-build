import { describe, expect, it } from 'vitest'
import { RecognitionRestarts } from './recognition-restarts'

describe('recognition restarts', () => {
  it('restarts at once, then after 250 ms and 1 s, and fails on three quick ends', () => {
    const restarts = new RecognitionRestarts()
    // A long recognition ended by the browser, then the restarts keep ending at once.
    expect(restarts.ended(0, 60_000)).toEqual({ delayMs: 0, failed: false })
    expect(restarts.ended(60_000, 60_100)).toEqual({ delayMs: 250, failed: false })
    expect(restarts.ended(60_400, 60_500)).toEqual({ delayMs: 1_000, failed: false })
    expect(restarts.ended(61_500, 61_600)).toEqual({ delayMs: 1_000, failed: true })
    // After the report, attempts go on at the slowest pace.
    expect(restarts.ended(62_600, 62_700)).toEqual({ delayMs: 1_000, failed: false })
  })

  it('reports three quick ends in a row from the very first start', () => {
    const restarts = new RecognitionRestarts()
    expect(restarts.ended(0, 50).failed).toBe(false)
    expect(restarts.ended(50, 120).failed).toBe(false)
    expect(restarts.ended(370, 400).failed).toBe(true)
  })

  it('starts a fresh sequence after a recognition that lasted', () => {
    const restarts = new RecognitionRestarts()
    restarts.ended(0, 100)
    restarts.ended(100, 200)
    expect(restarts.ended(450, 8_450)).toEqual({ delayMs: 0, failed: false })
    expect(restarts.ended(8_450, 8_500).failed).toBe(false)
  })
})
