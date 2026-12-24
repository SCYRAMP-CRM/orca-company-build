import {
  ContactRoundIcon,
  HomeIcon,
  ListChecksIcon,
  BotIcon,
  MessageCircleIcon,
  MessagesSquareIcon,
  StickyNoteIcon,
  TerminalSquareIcon,
  type LucideIcon
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import { samCrmEnabled } from './sam-crm-route'
import { whatsappEnabled } from './whatsapp-route'
import { WEB_ROUTES, type WebRoute } from './web-route'

/** `aliases`: older or looser names a person may still type for this page (Agents used to be called bots). */
type PageDetails = { label: string; hint: string; icon: LucideIcon; aliases?: readonly string[] }
export type WebRouteChoice = PageDetails & { route: WebRoute }
/** A Search pages entry: a page of the web app, or an action such as the CRM notes. */
export type WebSearchChoice = PageDetails & {
  id: string
  route?: WebRoute
  action?: 'notes'
}

/** Every page, then the CRM notes (the touch way to Alt+N). */
export function webSearchChoices(t: Translate, agentsOnly = false): WebSearchChoice[] {
  const choices: WebSearchChoice[] = [
    ...webRouteChoices(t).map((choice): WebSearchChoice => ({ ...choice, id: choice.route })),
    {
      id: 'notes',
      action: 'notes',
      label: t('web.routes.notes', 'Notes'),
      hint: t('web.routes.notesHint', 'Your private CRM notebook (Alt+N)'),
      icon: StickyNoteIcon
    }
  ]
  // A device that may only use Agents is offered nothing else: no host Home, terminals or other screens.
  return agentsOnly ? choices.filter((choice) => choice.route === 'agents') : choices
}

/** Not translated: these are the words people already type, in every language; they only add matches. */
const AGENTS_ALIASES = ['bot', 'bots']
const WHATSAPP_ALIASES = ['wacrm']

export function webRouteChoices(t: Translate): WebRouteChoice[] {
  const details: Record<WebRoute, PageDetails> = {
    home: {
      label: t('web.routes.home', 'Home'),
      hint: t('web.routes.startPage', 'Start page'),
      icon: HomeIcon
    },
    orca: {
      label: t('web.routes.orca', 'Orca'),
      hint: t('web.routes.orcaHint', 'Floors, terminals and agents'),
      icon: TerminalSquareIcon
    },
    crm: {
      label: t('web.routes.crm', 'CRM'),
      hint: samCrmEnabled()
        ? t('web.routes.samCrmHint', 'SamCRM workspace for contacts, projects and operations')
        : t('web.routes.crmHint', 'CRM service and provider connections'),
      icon: ContactRoundIcon
    },
    features: {
      label: t('web.routes.features', 'Features'),
      hint: t(
        'web.routes.featureLogHint',
        'Feature logs and Moving Parts'
      ),
      icon: ListChecksIcon
    },
    chats: {
      label: t('web.routes.chats', 'All chats'),
      hint: t('web.routes.chatsHint', 'Chat names from all your computers'),
      icon: MessagesSquareIcon
    },
    agents: {
      label: t('web.routes.agents', 'Agents'),
      hint: t('web.routes.agentsHint', 'Agent Templates, Agent Instances, Floors and goals'),
      icon: BotIcon,
      aliases: AGENTS_ALIASES
    },
    whatsapp: {
      label: t('web.routes.whatsapp', 'WhatsApp'),
      hint: t('web.routes.whatsappHint', 'Shared inbox, contacts, broadcasts and automations'),
      icon: MessageCircleIcon,
      aliases: WHATSAPP_ALIASES
    }
  }
  return WEB_ROUTES.filter((route) => route !== 'whatsapp' || whatsappEnabled()).map((route) => ({
    route,
    ...details[route]
  }))
}

const fold = (value: string): string => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
const WORD_BREAKS = /[\s\-_/.:()]+/

/** Ranks a choice like the agentic search: whole name, name start, word start, inside the name, then its hint. */
function score(choice: PageDetails, query: string): number {
  const name = fold(choice.label)
  const hint = fold(choice.hint)
  const terms = fold(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) {
    return 1
  }
  if (name.split(/\s+/).filter(Boolean).join(' ') === terms.join(' ')) {
    return 200
  }
  let total = 0
  for (const term of terms) {
    let points = 0
    if (name.startsWith(term)) {
      points = 100
    } else if (name.split(WORD_BREAKS).some((word) => word.startsWith(term))) {
      points = 80
    } else if (name.includes(term)) {
      points = 60
    } else if (choice.aliases?.some((alias) => alias.startsWith(term))) {
      points = 50
    } else if (hint.split(WORD_BREAKS).some((word) => word.startsWith(term))) {
      points = 35
    } else if (hint.includes(term)) {
      points = 20
    }
    if (points === 0) {
      return 0
    }
    total += points
  }
  return total / terms.length
}

export function filterWebRouteChoices<T extends PageDetails>(
  choices: readonly T[],
  query: string
): T[] {
  if (!query.trim()) {
    return [...choices]
  }
  return choices
    .map((choice, order) => ({ choice, order, points: score(choice, query) }))
    .filter((entry) => entry.points > 0)
    .sort((a, b) => b.points - a.points || a.order - b.order)
    .map((entry) => entry.choice)
}
