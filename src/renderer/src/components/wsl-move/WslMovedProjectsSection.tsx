import React, { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'

const WslMovedFloorsSectionSurface = lazy(() => import('./WslMovedProjectsSectionSurface'))

/**
 * Projects a WSL host now owns, listed read-only with the chats that stay on this computer, if any.
 * An entry with no chats can be hidden once its host lists it (`canHideWslMovedEntry`).
 */
const WslMovedFloorsSection = React.memo(function WslMovedFloorsSection() {
  const hasMovedFloors = useAppStore((state) => state.wslMovedProjects.length > 0)
  if (!hasMovedFloors) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <WslMovedFloorsSectionSurface />
    </Suspense>
  )
})

export default WslMovedFloorsSection
