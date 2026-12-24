import { useEffect, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { callBotRpc, type BotOnHost, type BotRef } from '@/lib/bot-hosts'
import type {
  BotOwnSkillsView,
  BotSkillFloorView
} from '../../../../../shared/bots/bot-skill-projects'

/** The projects' skills as the bot's host reads them: its projects are that host's. */
export function scanBotSkillFloors(
  bot: BotOnHost,
  repoIds: readonly string[]
): Promise<BotSkillFloorView[]> {
  return callBotRpc<{ projects: BotSkillFloorView[] }>(bot, 'bots.skillProjects.scan', {
    repoIds
  }).then((answer) => answer.projects)
}

/** The projects' skills, read again whenever the list changes; null until the first read lands. */
export function useBotSkillFloors(
  bot: BotOnHost,
  repoIds: readonly string[],
  enabled = true
): Map<string, BotSkillFloorView> | null {
  const [views, setViews] = useState<Map<string, BotSkillFloorView> | null>(null)
  const key = repoIds.join('\n')
  const { hostId } = bot
  useEffect(() => {
    if (!enabled) {
      return
    }
    let current = true
    const ids = key ? key.split('\n') : []
    void scanBotSkillFloors({ hostId }, ids)
      .then((floors) => {
        if (current) {
          setViews(new Map(floors.map((floor) => [floor.repoId, floor])))
        }
      })
      .catch(() => {
        if (current) {
          setViews(new Map())
        }
      })
    return () => {
      current = false
    }
  }, [key, enabled, hostId])
  return views
}

/** The bot's own skills as its host reads them, read again when its agent changes; undefined until
 *  the read lands, null from a host too old to send them. */
export function useBotOwnSkills(
  bot: BotRef & { agent: string }
): BotOwnSkillsView | null | undefined {
  const [own, setOwn] = useState<BotOwnSkillsView | null | undefined>(undefined)
  const { hostId, id, agent } = bot
  useEffect(() => {
    let current = true
    setOwn(undefined)
    void callBotRpc<{ own?: BotOwnSkillsView }>({ hostId }, 'bots.skillProjects.scan', {
      repoIds: [],
      botId: id
    })
      .then((answer) => answer.own ?? null)
      .catch(() => null)
      .then((read) => {
        if (current) {
          setOwn(read)
        }
      })
    return () => {
      current = false
    }
  }, [hostId, id, agent])
  return own
}

/** What a bot loads skills from, as a names line lists it: its own skills, when it has any, then its projects. */
export function botSkillSourceNames(
  own: BotOwnSkillsView | null | undefined,
  floorNames: readonly string[]
): string[] {
  const hasOwn = own ? own.skills.length + own.agentOnly.length > 0 : false
  return [
    ...(hasOwn ? [translate('settings.bots.skills.ownShort', 'Own skills')] : []),
    ...floorNames
  ]
}
