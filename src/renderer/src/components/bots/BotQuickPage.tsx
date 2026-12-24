import { useCallback } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { AgentsRpc } from '../../../../shared/agents/agents-contract'
import type { AgentsCall } from '../agents/agents-api'
import { AgentQuickPage } from '../agents/AgentQuickPage'
import { StateNotice } from '../agents/AgentsUi'
import { leaveQuick } from './quick-navigation'

export default function BotQuickPage(): React.JSX.Element {
  const t = useTranslate()
  const target = useAppStore((s) => s.activeQuick)
  const call = useCallback<AgentsCall>(
    (method, params) => {
      if (!target) {
        return Promise.reject(
          new Error(t('agents.quick.invalidDestination', 'Invalid Quick destination.'))
        )
      }
      return callBotRpc<AgentsRpc[typeof method][1]>(target, method, params)
    },
    [target, t]
  )
  if (!target) {
    return (
      <StateNotice
        kind="error"
        title={t('agents.quick.invalidDestination', 'Invalid Quick destination.')}
        onRetry={leaveQuick}
      />
    )
  }
  return (
    <AgentQuickPage
      key={JSON.stringify([target.hostId, target.instanceId])}
      instanceId={target.instanceId}
      hostId={target.hostId}
      call={call}
      onBack={leaveQuick}
    />
  )
}
