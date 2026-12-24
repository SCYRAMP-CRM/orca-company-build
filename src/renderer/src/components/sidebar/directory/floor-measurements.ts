import { createContext } from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'

type Snapshot = {
  signal: string
  width: number
  scale: number
  rows: VirtualItem[]
}

// The sidebar outlives its closed drawer. Only the next mount needs the measured sizes.
export function createFloorMeasurements() {
  let snapshot: Snapshot | undefined
  return {
    read(signal: string): VirtualItem[] {
      return snapshot &&
        snapshot.signal === signal &&
        snapshot.width === window.innerWidth &&
        snapshot.scale === (window.visualViewport?.scale ?? 1)
        ? snapshot.rows
        : []
    },
    save(signal: string, rows: VirtualItem[]) {
      snapshot = {
        signal,
        rows,
        width: window.innerWidth,
        scale: window.visualViewport?.scale ?? 1
      }
    },
    clear() {
      snapshot = undefined
    }
  }
}

export const FloorMeasurementsContext = createContext<ReturnType<
  typeof createFloorMeasurements
> | null>(null)
