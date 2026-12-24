import { useState } from 'react'
import { RefreshCwIcon, NotebookPenIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { SharedDecision } from '../../../../shared/agents/agents-context-contract'
import { useAgents, useSearchBox } from './AgentsContext'
import { ActionError, textareaClass, useAgentsAction } from './AgentsUi'
import { OriginalMessages } from './OriginalMessages'
import { useAgentsLoad } from './use-agents-data'

export function SharedDecisions({
  instanceId,
  chatId,
  floorName
}: {
  instanceId: string
  chatId: string
  floorName?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [show, setShow] = useState(false)
  const { host } = useAgents()
  const [originals, setOriginals] = useState(false)
  return (
    <div className="min-w-0">
      <Button size="sm" variant="ghost" aria-expanded={show} onClick={() => setShow(!show)}>
        <NotebookPenIcon aria-hidden className="size-4" />
        {t('agents.shared.title', 'Shared context')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={originals}
        onClick={() => setOriginals(!originals)}
      >
        {t('agents.originals.search', 'Search messages')}
      </Button>
      {originals ? (
        <OriginalMessages key={chatId} instanceId={instanceId} chatId={chatId} call={host.call} />
      ) : null}
      {show ? (
        <Editor key={chatId} instanceId={instanceId} chatId={chatId} floorName={floorName} />
      ) : null}
    </div>
  )
}

function Editor({
  instanceId,
  chatId,
  floorName
}: {
  instanceId: string
  chatId: string
  floorName?: string
}): React.JSX.Element {
  const t = useTranslate()
  const { host } = useAgents()
  const { query, text, setText } = useSearchBox()
  const { state, reload } = useAgentsLoad(
    () => host.call('agents.context.list', { instanceId, chatId, query }),
    [host, instanceId, chatId, query]
  )
  const [current, setCurrent] = useState<SharedDecision | null>(null)
  const [topic, setTopic] = useState('')
  const [body, setBody] = useState('')
  const [removing, setRemoving] = useState(false)
  const action = useAgentsAction()
  function edit(row: SharedDecision | null): void {
    setCurrent(row)
    setTopic(row?.topic ?? '')
    setBody(row?.text ?? '')
    setRemoving(false)
    action.clearError()
  }
  async function apply(remove: boolean): Promise<void> {
    const saved =
      remove && current
        ? await action.run(() =>
            host.call('agents.context.remove', {
              instanceId,
              chatId,
              topic: current.topic,
              expectedRevision: current.revision
            })
          )
        : await action.run(() =>
            host.call('agents.context.save', {
              instanceId,
              chatId,
              topic,
              text: body,
              expectedRevision: current?.revision ?? null
            })
          )
    if (saved) {
      edit(null)
      setText('')
      reload()
    }
  }
  return (
    <div className="mt-1 flex min-w-0 flex-col gap-2 rounded-md border border-border bg-background p-3">
      <p className="text-xs text-muted-foreground">
        {floorName
          ? t(
              'agents.shared.floor',
              'Leads and workers on {{floor}} share these decisions. Type @floor({{floor}}) in Home to recall them.',
              { floor: floorName }
            )
          : t(
              'agents.shared.home',
              'All Home chats of this agent can recall these decisions. Use @floor(Floor name) in a Home message to include that Floor.'
            )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          'agents.shared.shortcut',
          'You can also send “Remember: topic = decision” as a chat message. Keep secrets out.'
        )}
      </p>
      <div className="flex items-center gap-1">
        <Input
          className="min-w-0"
          aria-label={t('agents.shared.search', 'Find a decision')}
          placeholder={t('agents.shared.search', 'Find a decision')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
        />
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('agents.shared.refresh', 'Refresh decisions')}
          onClick={reload}
        >
          <RefreshCwIcon aria-hidden className="size-4" />
        </Button>
      </div>
      {state.status === 'denied' || state.status === 'error' ? (
        <ActionError error={state.failure} />
      ) : state.status === 'loading' ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('agents.shared.loading', 'Reading Engram…')}
        </p>
      ) : (
        <>
          {state.data.decisions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('agents.shared.empty', 'No matching decisions.')}
            </p>
          ) : (
            <ul className="scrollbar-sleek max-h-60 divide-y divide-border overflow-auto">
              {state.data.decisions.map((d) => (
                <li key={d.revision} className="flex items-start gap-2 py-2">
                  <div className="min-w-0 flex-1 break-words text-sm">
                    <strong>{d.topic}</strong>
                    <p className="whitespace-pre-wrap">{d.text}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={action.busy}
                    onClick={() => edit(d)}
                  >
                    {t('agents.shared.edit', 'Edit')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Input
            aria-label={t('agents.shared.topic', 'Decision topic')}
            placeholder={t('agents.shared.topic', 'Decision topic')}
            maxLength={90}
            disabled={action.busy || !!current}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
          <textarea
            aria-label={t('agents.shared.text', 'Decision')}
            rows={3}
            className={textareaClass}
            maxLength={1200}
            disabled={action.busy}
            placeholder={t(
              'agents.shared.placeholder',
              'What should other chats remember? Leave out secrets.'
            )}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={action.busy || !topic.trim() || !body.trim()}
              onClick={() => void apply(false)}
            >
              {t('agents.shared.save', 'Save decision')}
            </Button>
            {current ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={action.busy}
                  onClick={() => edit(null)}
                >
                  {t('agents.shared.cancel', 'Cancel')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost-muted-destructive"
                  disabled={action.busy}
                  onClick={() => (removing ? void apply(true) : setRemoving(true))}
                >
                  {removing
                    ? t('agents.shared.confirm', 'Confirm removal')
                    : t('agents.shared.remove', 'Remove')}
                </Button>
              </>
            ) : null}
          </div>
          <ActionError error={action.error} />
        </>
      )}
    </div>
  )
}
