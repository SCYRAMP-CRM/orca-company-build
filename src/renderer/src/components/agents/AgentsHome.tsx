import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentInstanceSummary } from '../../../../shared/agents/agents-contract'
import { useAgents } from './AgentsContext'
import { FloorsTab } from './FloorsTab'
import { InstancePicker } from './AgentsPickers'
import { IssuesPanel } from './IssuesPanel'
import { Chip, StateNotice, TabBar } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

type HomeTab = 'issues' | 'chats'

/**
 * Home: every issue the caller may see, across all assigned Floors plus Standalone Issues, and a way into the
 * main chat any instance has on a Floor. Home itself is not a Floor chat.
 */
export function AgentsHome(): React.JSX.Element {
  const t = useTranslate()
  const { host, version, me, tab: urlTab, setTab: setUrlTab } = useAgents()
  const tab: HomeTab = urlTab === 'chats' ? 'chats' : 'issues'
  const setTab = (next: HomeTab): void => setUrlTab(next)
  const counts = useAgentsLoad(() => host.call('agents.counts', undefined), [host, version])
  const c = counts.state.data
  return (
    <div className="flex min-w-0 flex-col gap-4" data-agents-panel="home">
      <header className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold">{t('agents.home.title', 'Home')}</h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'agents.home.intro',
            'Goals you may see across every assigned Floor, and the ones that belong to no Floor.'
          )}
        </p>
        {c ? (
          <div className="flex flex-wrap gap-1.5" data-agents-counts="">
            <Chip tone="warn">
              {t('agents.home.open', '{{count}} open goals', {
                count: c.openIssues,
                defaultValue_one: '{{count}} open goal'
              })}
            </Chip>
            <Chip>
              {t('agents.home.standalone', '{{count}} Standalone', { count: c.standaloneIssues })}
            </Chip>
            <Chip>
              {t('agents.home.myInstances', '{{count}} of your instances', {
                count: c.myInstances
              })}
            </Chip>
            <Chip>{t('agents.home.signedInAs', 'You are {{name}}', { name: me.displayName })}</Chip>
          </div>
        ) : null}
      </header>
      <TabBar
        tabs={[
          { id: 'issues', label: t('agents.tab.issues', 'All Goals') },
          { id: 'chats', label: t('agents.home.floorChats', 'Floor chats') }
        ]}
        value={tab}
        onChange={setTab}
        label={t('agents.home.tabs', 'Home sections')}
      />
      {tab === 'issues' ? <IssuesPanel allowCreate /> : <FloorChats />}
    </div>
  )
}

function FloorChats(): React.JSX.Element {
  const t = useTranslate()
  const { me } = useAgents()
  const [instance, setInstance] = useState<AgentInstanceSummary | null>(null)
  return (
    <section className="flex flex-col gap-3" data-agents-tab="floor-chats">
      <p className="text-xs text-muted-foreground">
        {t(
          'agents.home.chatsHint',
          'Each instance has one main chat per Floor, named for the Floor. Pick an instance to see its Floors; a chat opens only when you open it.'
        )}
      </p>
      <InstancePicker
        label={t('agents.home.pickInstance', 'Instance')}
        value={instance?.id ?? ''}
        onChange={setInstance}
      />
      {instance ? (
        <FloorsTab
          key={instance.id}
          instance={instance}
          canManage={instance.ownerUserId === me.userId}
        />
      ) : (
        <StateNotice kind="empty" title={t('agents.home.pickFirst', 'Pick an instance.')} />
      )}
    </section>
  )
}
