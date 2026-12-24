import { useId } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { IS_LOCAL_WEB_PREVIEW } from '@/web/web-local-preview'
import { LANDING_ACTION_BUTTON_CLASS } from './landing-layout'

const LANDING_AGENTS = ['claude', 'codex'] as const

/** Claude and Codex in the no-workspace state: they start in a workspace, so each leads to the step that makes one. */
export function LandingAgentChoices({ hasProjects }: { hasProjects: boolean }): React.JSX.Element {
  const t = useTranslate()
  const openModal = useAppStore((s) => s.openModal)
  const reasonId = useId()
  const reason = IS_LOCAL_WEB_PREVIEW
    ? t(
        'landing.agentChoices.preview',
        'Agents start in connected Dev. This browser preview has no host to run them.'
      )
    : hasProjects
      ? t(
          'landing.agentChoices.needsWorkspace',
          'Claude and Codex start in a workspace. Create or select one first.'
        )
      : t(
          'landing.agentChoices.needsProject',
          'Claude and Codex start inside a floor. Add a floor first.'
        )
  const startFromPrerequisite = (): void => {
    if (hasProjects) {
      openModal('new-workspace-composer', { telemetrySource: 'unknown' })
    } else {
      openModal('add-repo')
    }
  }

  return (
    <div
      role="group"
      aria-label={t('landing.agentChoices.label', 'Start an agent')}
      className="flex w-full max-w-sm flex-col items-center gap-2"
    >
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {LANDING_AGENTS.map((agent) => (
          <button
            key={agent}
            type="button"
            disabled={IS_LOCAL_WEB_PREVIEW}
            aria-describedby={reasonId}
            title={reason}
            className={cn(
              LANDING_ACTION_BUTTON_CLASS,
              'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-secondary/70'
            )}
            onClick={startFromPrerequisite}
          >
            <AgentIcon agent={agent} size={14} />
            {getAgentLabel(agent)}
          </button>
        ))}
      </div>
      <p id={reasonId} className="text-center text-xs text-muted-foreground">
        {reason}
      </p>
    </div>
  )
}
