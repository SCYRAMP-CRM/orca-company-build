import { useRef, useState } from 'react'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { botTarget, callBotRpc } from '@/lib/bot-hosts'
import { refreshBotHost } from '@/lib/bot-catalog'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { upsertAddedRepoWithFloorHostSetup } from '@/components/sidebar/project-admission/completion/add-repo-store-upsert'
import { repoCreateErrorText } from '@/components/sidebar/project-admission/create/repo-create-error-copy'
import { folderIdOfSelector } from '../../../../shared/workspace/identity/workspace-scope'
import type {
  AgentFloorLink,
  AgentInstanceSummary,
  AgentsWhoami
} from '../../../../shared/agents/agents-contract'
import type { AgentChatInstance } from '../../../../shared/agents/agents-chat-contract'
import type { Bot } from '../../../../shared/bot-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { RepoCreateFailure } from '../../../../shared/repository/creation/repo-create-failure-copy'
import { openBotChatTabIn } from './bot-floor-chat-open'

type Pending = { repo: Repo; key: string; scope: string }

export function BotCreateFloorButton({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [parent, setParent] = useState('')
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState('')
  const generation = useRef(0)
  const writing = useRef(false)
  const title = t('agents.newFloor.title', 'Create New Floor')
  const start = async (): Promise<void> => {
    const run = ++generation.current
    setOpen(true)
    setProblem('')
    if (pending) {
      return
    }
    setName('')
    setParent('')
    setLoading(true)
    try {
      const result = await callBotRpc<{ parentPath: string }>(bot, 'repo.defaultCreateParent')
      if (generation.current === run) {
        setParent(result.parentPath)
      }
    } catch {
      if (generation.current === run) {
        setProblem(
          t(
            'agents.newFloor.enterPath',
            'Enter the parent folder on the computer running this agent.'
          )
        )
      }
    }
    if (generation.current === run) {
      setLoading(false)
    }
  }
  const dismiss = (): void => {
    if (writing.current) {
      return
    }
    generation.current++
    setOpen(false)
  }
  const valid = Boolean(
    name.trim() && parent.trim() && !/[\\/]/.test(name) && !/^\.{1,2}$/.test(name.trim())
  )
  const create = async (): Promise<void> => {
    if (writing.current || loading || (!pending && !valid)) {
      return
    }
    writing.current = true
    setBusy(true)
    setProblem('')
    await linkFloor().finally(() => {
      writing.current = false
      setBusy(false)
    })
  }
  const linkFloor = async (): Promise<void> => {
    let work = pending
    let linked = false
    try {
      const instanceId = bot.id
      const actor = await callBotRpc<AgentsWhoami>(bot, 'agents.whoami')
      const scope = JSON.stringify([actor.organizationId, actor.userId, bot.hostId, instanceId])
      if (actor.role !== 'owner' || (work && work.scope !== scope)) {
        setProblem(
          t('agents.newFloor.owner', 'Sign in as the owner of this agent to create a Floor.')
        )
        return
      }
      const target = await callBotRpc<AgentInstanceSummary>(bot, 'agents.instances.get', {
        instanceId
      })
      if (target.id !== instanceId) {
        setProblem(
          t(
            'agents.newFloor.agentChanged',
            'The selected agent changed. Reopen the form from its sidebar.'
          )
        )
        return
      }
      const runtimeEnvironmentId = runtimeTargetEnvironmentId(botTarget(bot))
      if (!work) {
        const key = createNonSecureContextUuid()
        const before = await callBotRpc<{ repos: Repo[] }>(bot, 'repo.list', {})
        const result = await callBotRpc<{ repo: Repo } | RepoCreateFailure>(
          bot,
          'repo.create',
          {
            name: name.trim(),
            parentPath: parent.trim(),
            kind: 'folder'
          },
          { timeoutMs: 60000, wake: true }
        )
        if ('error' in result) {
          setProblem(repoCreateErrorText(result))
          return
        }
        if (before.repos.some((row) => row.id === result.repo.id)) {
          setProblem(
            t(
              'agents.newFloor.exists',
              'This Floor already exists. Choose a different name or use Assign Floor to link an existing one.'
            )
          )
          return
        }
        work = { repo: result.repo, key, scope }
        setPending(work)
      }
      const repoId = work.repo.id
      // A folder has its own identity. The main chat belongs to its Floor,
      // never to the underlying repo or to an unrelated multi-folder Floor.
      const { projects } = await callBotRpc<{
        projects: { id: string; sourceRepoIds: string[]; isStandalone?: boolean }[]
      }>(bot, 'project.list')
      const floors = projects.filter(
        (row) =>
          !row.isStandalone &&
          (row.id === repoId || (row.sourceRepoIds.length === 1 && row.sourceRepoIds[0] === repoId))
      )
      const floorId = floors.length === 1 ? floors[0]?.id : undefined
      if (!floorId) {
        setProblem(
          t(
            'agents.newFloor.pendingLink',
            'The new folder has no matching Floor yet. Retry to finish linking it.'
          )
        )
        return
      }
      upsertAddedRepoWithFloorHostSetup(work.repo, { runtimeEnvironmentId })
      const current = await callBotRpc<AgentsWhoami>(bot, 'agents.whoami')
      if (
        current.userId !== actor.userId ||
        current.organizationId !== actor.organizationId ||
        current.role !== actor.role
      ) {
        setProblem(
          t(
            'agents.newFloor.accountChanged',
            'The signed-in account changed. Return to the original account before retrying.'
          )
        )
        return
      }
      const link = await callBotRpc<AgentFloorLink>(bot, 'agents.floors.assign', {
        instanceId,
        floorId,
        requestKey: work.key
      })
      if (
        link.instanceId !== instanceId ||
        link.floorId !== floorId ||
        link.state !== 'linked' ||
        !link.chat
      ) {
        setProblem(
          t(
            'agents.newFloor.noLink',
            'The agent link is incomplete. Retry to finish linking the existing folder.'
          )
        )
        return
      }
      linked = true
      const chat = await callBotRpc<AgentChatInstance>(bot, 'agents.chat.open', {
        chatId: link.chat.chatId
      })
      const folder = chat.workspaceId && folderIdOfSelector(chat.workspaceId)
      if (
        !folder ||
        chat.instanceId !== instanceId ||
        chat.floorId !== floorId ||
        chat.chatId !== link.chat.chatId ||
        chat.role !== 'lead' ||
        !chat.main
      ) {
        setProblem(
          t(
            'agents.newFloor.wrongLead',
            'Could not verify the lead for this Floor. Retry to reopen it.'
          )
        )
        return
      }
      await Promise.all([
        refreshBotHost(bot.hostId),
        useAppStore.getState().fetchFolderWorkspaces({ runtimeEnvironmentId })
      ])
      if (!(await openBotChatTabIn(bot, chat.chatId, folder))) {
        setProblem(
          t('agents.newFloor.notOpened', 'The Floor is linked. Retry opening its lead chat.')
        )
        return
      }
      setPending(null)
      setOpen(false)
    } catch {
      setProblem(
        linked
          ? t('agents.newFloor.retryOpen', 'The Floor is linked. Retry opening its lead chat.')
          : work
            ? t(
                'agents.newFloor.retryLink',
                'The folder exists. Retry linking it to this agent without creating another folder.'
              )
            : t(
                'agents.newFloor.error',
                'Could not confirm creation. Check the folder and your access before retrying.'
              )
      )
    }
  }
  return (
    <>
      <Button
        variant="ghost-inset"
        size="xs"
        data-create-bot-floor={bot.id}
        className="w-full min-w-0 justify-start pointer-coarse:h-10"
        onClick={() => void start()}
      >
        <FolderPlus aria-hidden className="size-3.5 text-muted-foreground" />
        {title}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(value) => {
            if (!value) {
              dismiss()
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {t(
                  'agents.newFloor.description',
                  'Create a folder for {{name}} and open its first lead chat.',
                  { name: bot.name }
                )}
              </DialogDescription>
            </DialogHeader>
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault()
                void create()
              }}
            >
              <label className="grid gap-2 text-sm">
                {t('agents.newFloor.name', 'Floor name')}
                <Input
                  value={name}
                  required
                  maxLength={120}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy || !!pending}
                />
              </label>
              <label className="grid gap-2 text-sm">
                {t('agents.newFloor.parent', 'Parent folder')}
                <Input
                  value={parent}
                  required
                  onChange={(e) => setParent(e.target.value)}
                  disabled={busy || loading || !!pending}
                />
              </label>
              {problem && (
                <p role="alert" className="text-sm text-destructive">
                  {problem}
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={dismiss} disabled={busy}>
                  {t('agents.newFloor.cancel', 'Cancel')}
                </Button>
                <Button type="submit" disabled={busy || loading || (!pending && !valid)}>
                  {busy
                    ? t('agents.newFloor.creating', 'Creating…')
                    : pending
                      ? t('agents.newFloor.retry', 'Retry')
                      : title}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
