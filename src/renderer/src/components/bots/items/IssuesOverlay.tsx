// Ctrl+L's list on a page with no right sidebar (Settings, Tasks and the like): over the page's right
// edge, without leaving the page.
import { lazy, Suspense } from 'react'
import { canShowRightSidebarForView } from '@/components/right-sidebar/visibility/right-sidebar-visibility'
import { useAppStore } from '@/store'
import { useIssuesPanel, useIssuesPanelShown } from './issues-panel-state'

const IssuesPanel = lazy(() => import('./IssuesPanel'))

export function IssuesOverlay(): React.JSX.Element | null {
  const kind = useIssuesPanel().scope?.kind
  const shown = useIssuesPanelShown()
  const covered = useAppStore((s) => !canShowRightSidebarForView(s.activeView))
  if (kind !== 'lead' || !shown || !covered) {
    return null
  }
  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-96 max-w-full flex-col border-l border-border bg-sidebar shadow-lg">
      <Suspense fallback={null}>
        <IssuesPanel />
      </Suspense>
    </div>
  )
}
