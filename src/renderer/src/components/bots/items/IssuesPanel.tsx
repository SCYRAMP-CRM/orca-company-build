// The right sidebar's Issues panel: a Floor's issues, listed as a bot's Home lists them, Ctrl+L's Lead
// Bot list, or Alt+G's panel of every bot's. Each opens on the same issue page.
import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { botItemWalkReturnRow } from '../../../../../shared/bots/bot-item-walk'
import { issueGroups, issueRowsInOrder, useScopeIssues, type IssueRow } from './issues-panel-items'
import { closeIssuesPanel, useIssuesPanel, type IssueListScope } from './issues-panel-state'
import { IssuesPanelAll } from './IssuesPanelAll'
import { IssuesPanelLead } from './IssuesPanelLead'
import { IssuesPanelList } from './IssuesPanelList'
import { IssuesPanelOpened, IssuesPanelShell } from './IssuesPanelShell'
import { useBotItemWalk } from './use-bot-item-walk'

type FloorScope = Extract<IssueListScope, { kind: 'floor' }>

export default function IssuesPanel(): React.JSX.Element | null {
  const panel = useIssuesPanel()
  if (!panel.scope) {
    return null
  }
  if (panel.scope.kind === 'all') {
    return <IssuesPanelAll focusRequest={panel.focusRequest} />
  }
  if (panel.scope.kind === 'lead') {
    return <IssuesPanelLead focusRequest={panel.focusRequest} />
  }
  // Another Floor is another list: nothing read for the last one is kept on screen.
  return (
    <FloorIssues key={panel.scope.repoId} scope={panel.scope} focusRequest={panel.focusRequest} />
  )
}

function FloorIssues({
  scope,
  focusRequest
}: {
  scope: FloorScope
  focusRequest: number
}): React.JSX.Element {
  const t = useTranslate()
  const now = useNow(60_000)
  const issues = useScopeIssues(scope)
  const groups = issueGroups(issues.reads, issues.rows, now)
  const walk = useBotItemWalk(
    { groups, closedTotal: groups.closed.length, loadMoreClosed: null, closedEnded: true },
    `floor:${scope.repoId}`
  )
  const opened = walk.uid ? issues.rows.find((row) => row.item.uid === walk.uid) : undefined
  // The row Back returns focus to.
  const [returnTo, setReturnTo] = useState<string | null>(null)
  const open = (row: IssueRow): void => {
    setReturnTo(null)
    walk.open(row.item.uid)
  }
  const back = (): void => {
    const left = walk.close()
    const listed = issueRowsInOrder(groups, issues.rows).map((row) => row.item.uid)
    setReturnTo(left ? botItemWalkReturnRow(left.walk, left.uid, listed) : null)
  }

  return (
    <IssuesPanelShell
      focusRequest={focusRequest}
      className="flex min-h-0 flex-1 flex-col bg-sidebar text-foreground outline-none"
    >
      {issues.readers}
      {opened ? (
        <IssuesPanelOpened row={opened} walk={walk} onBack={back} />
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
            <h2 className="min-w-0 flex-1 truncate text-sm">
              <span className="font-semibold">{scope.name || t('bots.issues.floor', 'Floor')}</span>
              <span className="text-muted-foreground">
                {' · '}
                {t('bots.issues.coversFloor', 'only this floor')}
              </span>
            </h2>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('bots.issues.close', 'Close goals')}
              onClick={closeIssuesPanel}
            >
              <X />
            </Button>
          </div>
          <IssuesPanelList
            foldKey={`issues-panel:${scope.repoId}`}
            rows={issues.rows}
            groups={groups}
            reads={issues.reads}
            now={now}
            loading={issues.loading}
            failed={issues.failed}
            onRetry={issues.retry}
            focusUid={returnTo}
            onOpen={open}
          />
        </>
      )}
    </IssuesPanelShell>
  )
}
