import React from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { requestNativeChatComposerFocus } from '@/components/native-chat/composer/focus/native-chat-composer-focus-intent'
import { focusTerminalTabSurface } from '@/components/terminal-pane/input/focus/focus-terminal-tab-surface'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useAgentDetectionTargetForWorktree } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { IS_LOCAL_WEB_PREVIEW } from '@/web/web-local-preview'
import type { NewTabAgentMenuRow } from '../../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { isAgentMenuZeroReady } from '../../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import {
  chatUnavailableLabel,
  rowStatusLabel,
  rowTitle
} from '../../agent/launch-menu/agent-menu-row-presentation'
import {
  terminalPendingReason,
  type NewTabAgentMenuModel
} from '../../agent/launch-menu/new-tab-agent-menu-model'
import { useNewTabAgentMenuRows } from '../../agent/launch-menu/use-new-tab-agent-menu-rows'
import { useTabAgentMenuLaunch } from '../../agent/launch-menu/use-tab-agent-menu-launch'

const QUICK_LAUNCH_AGENTS = ['claude', 'codex'] as const satisfies readonly TuiAgent[]

type QuickLaunchChoice = { row: NewTabAgentMenuRow | null; title: string; blocked: boolean }

// A ready surface beats one that installs the agent first, which beats one that cannot start.
function bestRowFor(
  rows: readonly NewTabAgentMenuRow[],
  agent: TuiAgent
): NewTabAgentMenuRow | null {
  const own = rows.filter((row) => row.agent === agent)
  const ready = own.find((row) => !isAgentMenuZeroReady({ state: 'settled', rows: [row] }))
  return ready ?? own.find((row) => row.kind === 'chat') ?? own[0] ?? null
}

function choiceFor(agent: TuiAgent, model: NewTabAgentMenuModel, t: Translate): QuickLaunchChoice {
  const label = getAgentLabel(agent)
  if (model.state === 'loading') {
    return {
      row: null,
      blocked: true,
      title: t('tabBar.agentQuickLaunch.loading', 'Checking which agents this host runs…')
    }
  }
  const row = bestRowFor(model.rows, agent)
  if (!row) {
    return {
      row: null,
      blocked: true,
      title: t('tabBar.agentQuickLaunch.unavailable', '{{value0}} is not available on this host', {
        value0: label
      })
    }
  }
  if (row.kind === 'chat-unavailable') {
    return { row: null, blocked: true, title: `${label}: ${chatUnavailableLabel(row.reason, t)}` }
  }
  const pending = terminalPendingReason(model.terminalPending, row, t)
  if (pending) {
    return { row, blocked: true, title: `${label}: ${pending}` }
  }
  const status = rowStatusLabel(row, t)
  const title = rowTitle(row, label, t)
  return { row, blocked: false, title: status ? `${title} (${status})` : title }
}

function QuickLaunchGroup({
  choiceOf,
  launch
}: {
  choiceOf: (agent: TuiAgent) => QuickLaunchChoice
  launch?: (row: NewTabAgentMenuRow) => unknown
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="group"
      aria-label={t('tabBar.agentQuickLaunch.label', 'Start an agent')}
      className="my-auto ml-0.5 flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag] @max-[260px]/tab-strip:hidden"
    >
      {QUICK_LAUNCH_AGENTS.map((agent) => {
        const { row, title, blocked } = choiceOf(agent)
        return (
          <button
            key={agent}
            type="button"
            title={title}
            aria-disabled={blocked || undefined}
            data-agent-quick-launch={agent}
            className={cn(
              'flex h-pill shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-pill-hover-bg hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring forced-colors:focus-visible:outline-solid! forced-colors:focus-visible:outline-2! forced-colors:focus-visible:outline-offset-1! forced-colors:focus-visible:outline-[Highlight]!',
              blocked &&
                'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground'
            )}
            onClick={() => {
              if (!blocked && row) {
                launch?.(row)
              }
            }}
          >
            <AgentIcon agent={agent} size={14} />
            <span className="@max-[420px]/tab-strip:sr-only">{getAgentLabel(agent)}</span>
          </button>
        )
      })}
    </div>
  )
}

const ActiveTabBarAgentQuickLaunch = React.memo(function ActiveTabBarAgentQuickLaunch({
  worktreeId,
  groupId
}: {
  worktreeId: string
  groupId: string
}): React.JSX.Element {
  const t = useTranslate()
  const detectionTarget = useAgentDetectionTargetForWorktree(worktreeId)
  const model = useNewTabAgentMenuRows(worktreeId, true, detectionTarget, {
    observationGroup: { worktreeId, groupId }
  })
  const launch = useTabAgentMenuLaunch({
    worktreeId,
    groupId,
    launchSource: 'tab_bar_quick_launch',
    // Why: the new tab mounts after this click, so focus waits a frame for its surface.
    onFocusTerminal: (tabId) => requestAnimationFrame(() => focusTerminalTabSurface(tabId)),
    onFocusChat: (tabId) => requestNativeChatComposerFocus(tabId)
  })
  return <QuickLaunchGroup choiceOf={(agent) => choiceFor(agent, model, t)} launch={launch} />
})

const previewChoice = (title: string): QuickLaunchChoice => ({ row: null, blocked: true, title })

/** Claude and Codex beside "+": the new-tab menu's own rows and launch, one click away for the shown workspace. */
export function TabBarAgentQuickLaunch({
  worktreeId,
  groupId
}: {
  worktreeId: string
  groupId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  // Why: hidden workspaces stay mounted, so only the shown one observes its host's agents.
  const shown = useAppStore((state) => state.activeWorktreeId === worktreeId)
  if (!shown) {
    return null
  }
  // Why: the browser preview has no host, so it states that instead of observing one.
  return IS_LOCAL_WEB_PREVIEW ? (
    <QuickLaunchGroup
      choiceOf={() =>
        previewChoice(
          t(
            'landing.agentChoices.preview',
            'Agents start in connected Dev. This browser preview has no host to run them.'
          )
        )
      }
    />
  ) : (
    <ActiveTabBarAgentQuickLaunch worktreeId={worktreeId} groupId={groupId} />
  )
}
