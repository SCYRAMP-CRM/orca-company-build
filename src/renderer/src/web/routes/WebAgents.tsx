import { useMemo } from 'react'
import { AgentsPage } from '@/components/agents/AgentsPage'
import type { AgentsHost } from '@/components/agents/agents-api'
import { useTranslate } from '@/i18n/use-translate'
import { createWebAgentsHost } from './web-agents-client'
import { openAgentChatInOrca } from './web-agents-open-chat'
import { reportAgentsAccess } from './web-access'
import type { WebRoute } from './web-route'

/** The Agents page of the web app. */
export default function WebAgents({
  navigate
}: {
  navigate: (route: WebRoute) => void
}): React.JSX.Element {
  const t = useTranslate()
  const host = useMemo<AgentsHost>(
    () =>
      createWebAgentsHost((target) =>
        openAgentChatInOrca(
          target,
          navigate,
          t(
            'agents.chat.notHere',
            'This instance is not on this computer yet, so its chat cannot open here. Try again in a moment.'
          )
        )
      ),
    [navigate, t]
  )
  return (
    <div className="h-full" data-web-agents="">
      <AgentsPage host={host} onAccess={reportAgentsAccess} />
    </div>
  )
}
