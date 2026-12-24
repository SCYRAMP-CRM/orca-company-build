import React, { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useUserManagedRepos } from '@/store/repos/user-managed-repos'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'

const HiddenFloorsSectionSurface = lazy(() => import('./HiddenProjectsSectionSurface'))

/** Collapsed list of hidden projects under the workspace list, each with a Show action. */
const HiddenFloorsSection = React.memo(function HiddenFloorsSection() {
  const hasHiddenRepos = useUserManagedRepos().some(isRepoHidden)
  if (!hasHiddenRepos) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <HiddenFloorsSectionSurface />
    </Suspense>
  )
})

export default HiddenFloorsSection
