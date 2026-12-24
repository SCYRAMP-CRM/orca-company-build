import { useTranslate } from '@/i18n/use-translate'
import { useAgents } from './AgentsContext'
import { failureNoticeFor, StateNotice, EngineChip } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

// A roster bot has no registered instance yet. Never call instance.get, chat.open or a mapping
// operation on its behalf. Reloading the link must perform the same owner-only read again.
export function PendingAgentPanel({ id }: { id: string }): React.JSX.Element {
  const { host, version } = useAgents()
  const t = useTranslate()
  const { state, reload } = useAgentsLoad(async () => {
    const page = await host.call('agents.instances.list', {
      readOnly: true,
      withoutVisibleTemplate: true,
      limit: 1
    })
    return page.pendingBots?.find((bot) => bot.id === id) ?? null
  }, [host, id, version])
  if (state.status === 'loading') {
    return <StateNotice kind="loading" />
  }
  if (state.status !== 'ready') {
    return failureNoticeFor(state.failure, reload, t)
  }
  if (!state.data) {
    return (
      <StateNotice
        kind="empty"
        title={t(
          'agents.directory.noPending',
          'This pending entry is no longer available. Return to Agents to see the current list.'
        )}
      />
    )
  }
  return (
    <section data-agents-panel="pending" className="flex min-w-0 flex-col items-start gap-3">
      <h2 className="text-xl font-semibold break-all">{state.data.name}</h2>
      <EngineChip engine={state.data.engine} />
      <h3 className="font-medium">{t('agents.directory.registration', 'Registration pending')}</h3>
      <p className="text-sm text-muted-foreground">
        {t(
          'agents.directory.wait',
          'This bot is on this computer. Its instance details will appear when registration finishes.'
        )}
      </p>
      {state.data.hasHome && (
        <p data-existing-home="" className="text-sm">
          {t('agents.directory.existingHome', 'An existing Home chat is preserved.')}
        </p>
      )}
    </section>
  )
}
