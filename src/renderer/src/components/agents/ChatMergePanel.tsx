import { HomeChatName } from './HomeChatName'
import { homeDisplayName } from '../../../../shared/agents/home-prefix'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem
} from '@/components/ui/select'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentChatInstance } from '../../../../shared/agents/agents-contract'
import { failureNoticeFor, selectClass, StateNotice } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'
import { ChatMergeReview } from './ChatMergeReview'
import { MergedChatHistory } from './MergedChatHistory'
import { makeMergeInput, readMergeGroup, type ChatMergePanelProps } from './chat-merge-model'

export type { ChatMergePanelProps } from './chat-merge-model'

export function AgentMergeDialog(props: ChatMergePanelProps): React.JSX.Element {
  const t = useTranslate()
  const [committing, setCommitting] = useState(false)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !committing) {
          props.onClose()
        }
      }}
    >
      <DialogContent
        phoneSheet
        scrollable
        busy={committing}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {props.mode === 'history'
              ? t('agents.merge.history', 'Merged history')
              : props.mode === 'reduce'
                ? t('agents.merge.reduce', 'Reduce to X chats')
                : props.mode === 'quit'
                  ? t('agents.merge.quit', 'Merge context & quit')
                  : t('agents.merge.copy', 'Merge chat context')}
          </DialogTitle>
          <DialogDescription>
            {props.floorId
              ? t(
                  'agents.merge.floor',
                  'Lead chats on this Floor only. Workers stay inside the Floor.'
                )
              : t('agents.merge.home', 'Only this agent’s Home chats are included.')}
          </DialogDescription>
        </DialogHeader>
        <ChatMergePanel {...props} onCommitting={setCommitting} />
      </DialogContent>
    </Dialog>
  )
}
export function ChatMergePanel(props: ChatMergePanelProps): React.JSX.Element {
  if (props.mode === 'history') {
    return <MergedChatHistory {...props} />
  }
  return (
    <MergeGroupLoad
      key={JSON.stringify([
        props.instanceId,
        props.floorId,
        props.chatId,
        props.mode,
        props.initialCount
      ])}
      panel={props}
    />
  )
}

function MergeGroupLoad({ panel }: { panel: ChatMergePanelProps }): React.JSX.Element {
  const { call, instanceId, floorId } = panel
  const t = useTranslate()
  const { state, reload } = useAgentsLoad(
    () => readMergeGroup(call, { instanceId, floorId }),
    [call, instanceId, floorId]
  )
  if (state.status === 'error' || state.status === 'denied') {
    return failureNoticeFor(state.failure, reload, t)
  }
  if (state.status !== 'ready') {
    return <StateNotice kind="loading" />
  }
  const chats = state.data
  const main = chats.find((chat) => chat.main)
  const source = chats.find((chat) => chat.chatId === panel.chatId)
  const unavailable =
    chats.length < 2 ||
    !main ||
    (!!panel.chatId && !source) ||
    (panel.mode !== 'reduce' && (!source || (panel.mode === 'quit' && source.main)))
  if (unavailable) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-sm">
          {chats.length < 2
            ? t('agents.merge.minimum', 'One chat must stay open. Add another chat before merging.')
            : t(
                'agents.merge.unavailable',
                'Choose an active chat from this group. The main chat must stay open.'
              )}
        </p>
        <Button className="self-end" variant="outline" onClick={panel.onClose}>
          {t('agents.merge.close', 'Close')}
        </Button>
      </div>
    )
  }
  return <Selection chats={chats} panel={panel} refresh={reload} />
}

function Selection({
  panel,
  chats,
  refresh
}: {
  panel: ChatMergePanelProps
  chats: AgentChatInstance[]
  refresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { mode, chatId, instanceId, floorId } = panel
  const reduce = mode === 'reduce'
  const [locked, lock] = useState(false)
  const [count, setCount] = useState(String(panel.initialCount ?? 1))
  const [keep, setKeep] = useState(() =>
    chats.slice(0, panel.initialCount ?? 1).map((c) => c.chatId)
  )
  const [target, setTarget] = useState(() => {
    const name = panel.initialDestination?.trim().toLowerCase()
    if (!name) {
      return chats.find((c) => reduce || c.chatId !== chatId)?.chatId ?? ''
    }
    const matches = chats.filter(
      (c) =>
        c.chatId !== chatId &&
        (c.name.toLowerCase() === name ||
          (c.main && name === 'main') ||
          name === `${c.role} ${c.ordinal}`)
    )
    return matches.length === 1 ? matches[0]!.chatId : ''
  })
  const countId = useId(),
    selectId = useId()
  const n = Number(count)
  const valid = n >= 1 && n < chats.length && Number.isInteger(n)
  const displayName = (c: AgentChatInstance) => homeDisplayName(c.homeDisplay, c.name)
  const destinations = chats.filter((c) => (reduce ? keep.includes(c.chatId) : c.chatId !== chatId))
  const chosen =
    destinations.find((c) => c.chatId === target) ?? (target ? destinations[0] : undefined)
  const input = makeMergeInput(
    { instanceId, floorId },
    chats,
    mode,
    n,
    keep,
    chatId,
    chosen?.chatId ?? ''
  )
  function resize(value: string): void {
    setCount(value)
    const size = Number(value)
    if (Number.isInteger(size) && size > 0 && size < chats.length) {
      const next = chats.slice(0, size).map((c) => c.chatId)
      setKeep(next)
      setTarget(next[0]!)
    }
  }
  function toggle(id: string): void {
    setKeep((before) =>
      before.includes(id) ? before.filter((key) => key !== id) : [...before, id]
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-merge-panel={mode}>
      {reduce ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={countId} className="text-sm font-medium">
              {t('agents.merge.toKeep', 'Chats to keep')}
            </label>
            <Input
              type="number"
              min={1}
              max={chats.length - 1}
              step={1}
              inputMode="numeric"
              id={countId}
              disabled={locked}
              className="w-20"
              value={count}
              onChange={(e) => resize(e.target.value)}
            />
            <span className="text-sm text-muted-foreground">
              {t('agents.merge.of', 'of {{count}}', { count: chats.length })}
            </span>
          </div>
          {!valid ? (
            <p className="text-sm text-muted-foreground" role="alert">
              {t('agents.merge.range', 'Choose a whole number from 1 to {{max}}.', {
                max: chats.length - 1
              })}
            </p>
          ) : n > 1 ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">
                {t(
                  'agents.merge.choose',
                  'Select {{count}} chats to keep, including the main chat.',
                  { count: n }
                )}
              </p>
              <ul className="scrollbar-sleek max-h-44 overflow-y-auto rounded-md border border-border p-1">
                {chats.map((c) => (
                  <li key={c.chatId}>
                    <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground">
                      <Checkbox
                        checked={keep.includes(c.chatId)}
                        disabled={c.main || locked}
                        onCheckedChange={() => toggle(c.chatId)}
                      />
                      <span className="min-w-0 truncate">
                        <HomeChatName home={c.homeDisplay} fallback={c.name} />
                      </span>
                      {c.main ? (
                        <span className="text-xs text-muted-foreground">
                          {t('agents.parallel.main', 'Main')}
                        </span>
                      ) : null}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}
      {(!chosen || destinations.length > 1) && (!reduce || valid) ? (
        <div className="flex items-center gap-2">
          <label className="shrink-0 text-sm font-medium" htmlFor={selectId}>
            {t('agents.merge.into', 'Merge into')}
          </label>
          {destinations.some((c) => c.homeDisplay?.prefix) ? (
            <Select disabled={locked} value={chosen?.chatId ?? ''} onValueChange={setTarget}>
              <SelectTrigger id={selectId} className="min-w-0 flex-1">
                <SelectValue placeholder={t('agents.merge.chooseTarget', 'Choose a destination')} />
              </SelectTrigger>
              <SelectContent position="popper" className="w-(--radix-select-trigger-width)">
                {destinations.map((c) => (
                  <SelectItem
                    key={c.chatId}
                    value={c.chatId}
                    className="[&>span]:min-w-0"
                    textValue={displayName(c)}
                  >
                    <HomeChatName home={c.homeDisplay} fallback={c.name} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <select
              id={selectId}
              className={selectClass}
              disabled={locked}
              value={chosen?.chatId ?? ''}
              onChange={(e) => setTarget(e.target.value)}
            >
              {!chosen ? (
                <option value="" disabled>
                  {t('agents.merge.chooseTarget', 'Choose a destination')}
                </option>
              ) : null}
              {destinations.map((c) => (
                <option key={c.chatId} value={c.chatId}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      ) : null}
      {input && chosen ? (
        <ChatMergeReview
          key={JSON.stringify(input)}
          panel={panel}
          input={input}
          destination={displayName(chosen)}
          size={chats.length}
          names={chats.filter((x) => input.sourceChatIds.includes(x.chatId)).map(displayName)}
          refresh={refresh}
          lock={lock}
        />
      ) : (
        <>
          {valid && keep.length !== n ? (
            <p role="status" className="text-sm">
              {t('agents.merge.needCount', 'Selected {{selected}} of {{count}} to keep.', {
                selected: keep.length,
                count: n
              })}
            </p>
          ) : null}
          {valid && chats.length - n > 1000 ? (
            <p className="text-sm">
              {t('agents.merge.batch', 'Reduce by up to 1,000 chats at a time.')}
            </p>
          ) : null}
          <Button variant="outline" className="self-end" onClick={panel.onClose}>
            {t('agents.merge.cancel', 'Cancel')}
          </Button>
        </>
      )}
    </div>
  )
}
