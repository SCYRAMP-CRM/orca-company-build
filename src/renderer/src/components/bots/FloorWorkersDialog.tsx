import { useMemo } from 'react'
import { AttachedWorktreeCards } from '@/components/sidebar/AttachedWorktreeCards'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { Worktree } from '../../../../shared/worktree/types'
import type { FloorWorkerGroup } from './use-floor-worker-groups'
import { useBotWorkerWorkspaceStatuses } from './use-bot-worker-statuses'

export function FloorWorkersDialog({
  name,
  groups,
  childrenByParent,
  onOpen,
  onClose
}: {
  name: string
  groups: readonly FloorWorkerGroup[]
  childrenByParent: ReadonlyMap<string, Worktree[]>
  onOpen: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const ids = useMemo(() => groups.flatMap((g) => g.members.map((w) => w.id)), [groups])
  const statuses = useBotWorkerWorkspaceStatuses(ids)
  const open = () => {
    onClose()
    onOpen()
  }
  return (
    <Dialog
      open
      onOpenChange={(shown) => {
        if (!shown) {
          onClose()
        }
      }}
    >
      <DialogContent
        size="form"
        phoneSheet
        scrollable
        showCloseButton
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {name} · {t('agents.parallel.workers', 'Floor workers')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'agents.workerGroups.hint',
              'Active work appears first. Expand history to reopen an earlier workspace.'
            )}
          </DialogDescription>
        </DialogHeader>
        {groups.map(({ root, members }) => {
          const current: Worktree[] = []
          const history: Worktree[] = []
          for (const row of members) {
            const status = statuses.get(row.id)
            // An open terminal alone has 'active' status even with no worker running.
            if (
              !row.isUnread &&
              (!status || status === 'active' || status === 'done' || status === 'inactive')
            ) {
              history.push(row)
            } else {
              current.push(row)
            }
          }
          const rows = (list: Worktree[]) => (
            <AttachedWorktreeCards
              roots={list}
              lineageChildrenByParentIdentity={childrenByParent}
              compactLine
              lineOwnerHostId={root.hostId}
              onOpen={open}
            />
          )
          return (
            <section className="min-w-0 border-t border-border py-2" key={root.id}>
              <h3 className="break-words text-sm font-medium">
                {root.displayName} · {members.length}
              </h3>
              {current.length ? rows(current) : null}
              {history.length ? (
                <details>
                  <summary className="cursor-pointer py-2 text-sm text-muted-foreground">
                    {t('agents.workerGroups.history', 'History ({{count}})', {
                      count: history.length
                    })}
                  </summary>
                  {rows(history)}
                </details>
              ) : null}
            </section>
          )
        })}
      </DialogContent>
    </Dialog>
  )
}
