import { isCmdJPaletteQueryTooLarge } from './palette-results'
import type { FloorGroupingSettings } from '../../../../shared/project/grouping/project-grouping-settings'
import {
  cmdJPaletteTokenScore,
  isCmdJPaletteQueryLongEnough,
  isCmdJPaletteQueryOverTokenLimit,
  isCmdJPaletteSingleCharacterQuery,
  keepCmdJPaletteTitleStartCandidates,
  uniqueCmdJPaletteQueryTokens,
  normalizeCmdJPaletteQuery,
  uniqueNormalizedCmdJPaletteKeywords
} from './palette-query-tokens'
import type { PaletteResultQualityClass } from '../../../../shared/palette-match/match-quality'
import type { FloorGroup } from '../../../../shared/project/groups/project-group-types'
import type { Floor, FloorHostSetup } from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getFloorGroupHeaderKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { getDistinctFloorGroups } from '../../../../shared/project/groups/project-groups'
import { getProjectHeaderRevealTarget } from '../../../../shared/sidebar-list/sections/project-section-grouping'
import type { ProjectGroupingModel } from '../../../../shared/sidebar-list/sections/project-section-grouping'

export type CmdJFloorGroupResult = {
  id: string
  kind: 'project-group'
  title: string
  description: string
  rowKey: string
  order: number
  keywords: string[]
}

export type CmdJFloorResult = {
  id: string
  kind: 'project'
  title: string
  description: string
  rowKey: string
  repo: Repo
  order: number
  keywords: string[]
}

export type CmdJFloorSearchResult = CmdJFloorGroupResult | CmdJFloorResult

/** Ranked row plus the cross-section class that decides which palette section leads. */
export type CmdJRankedFloorSearchResult = CmdJFloorSearchResult & {
  qualityClass: PaletteResultQualityClass
}

type RankedFloorResult = {
  result: CmdJFloorSearchResult
  rule: number
  score: number
}

/** Only exact own-title matches signal decisive intent; generic project/repo aliases must not lead the whole section. */
function projectRuleQualityClass(rule: number): PaletteResultQualityClass {
  if (rule === 1) {
    return 'exact-intent'
  }
  return rule <= 4 ? 'visible-prefix' : 'partial-evidence'
}

const PROJECT_GROUP_ALIASES = ['group', 'repo group']
const PROJECT_ALIASES = ['project', 'repo']

function buildCmdJFloorSearchCandidates(
  {
    projectGroups,
    repos,
    projects,
    projectHostSetups,
    groupingSettings,
    renderableRepoIds
  }: {
    projectGroups: readonly FloorGroup[]
    repos: readonly Repo[]
    projects: readonly Floor[]
    projectHostSetups: readonly FloorHostSetup[]
    groupingSettings?: FloorGroupingSettings
    renderableRepoIds?: ReadonlySet<string>
  },
  t: Translate = translate
): CmdJFloorSearchResult[] {
  const floorGrouping: ProjectGroupingModel = { projects, projectHostSetups, groupingSettings }
  const repoMap = new Map(repos.map((repo) => [repo.id, repo]))
  const candidates: CmdJFloorSearchResult[] = []

  getDistinctFloorGroups(projectGroups).forEach((group, order) => {
    candidates.push({
      id: `project-group:${group.id}`,
      kind: 'project-group',
      title: group.name,
      description: t('auto.components.cmd.j.palette.project.results.repoGroup', 'Repo group'),
      rowKey: getFloorGroupHeaderKey(group.id),
      order,
      keywords: uniqueNormalizedCmdJPaletteKeywords([group.name, ...PROJECT_GROUP_ALIASES])
    })
  })

  const seenRowKeys = new Set<string>()
  repos.forEach((repo, repoIndex) => {
    if (renderableRepoIds && !renderableRepoIds.has(repo.id)) {
      return
    }
    const target = getProjectHeaderRevealTarget(repo.id, repoMap, floorGrouping)
    if (!target.repo || seenRowKeys.has(target.key)) {
      return
    }
    seenRowKeys.add(target.key)
    candidates.push({
      id: `project:${target.key}`,
      kind: 'project',
      title: target.label,
      description: t('auto.components.cmd.j.palette.project.results.project', 'Floor'),
      rowKey: target.key,
      repo: target.repo,
      order: projectGroups.length + repoIndex,
      keywords: uniqueNormalizedCmdJPaletteKeywords([
        target.label,
        repo.displayName,
        ...PROJECT_ALIASES
      ])
    })
  })

  return candidates
}

export function hasCmdJFloorSearchCandidates(
  {
    projectGroups,
    repos,
    projects,
    projectHostSetups,
    groupingSettings,
    renderableRepoIds
  }: {
    projectGroups: readonly FloorGroup[]
    repos: readonly Repo[]
    projects: readonly Floor[]
    projectHostSetups: readonly FloorHostSetup[]
    groupingSettings?: FloorGroupingSettings
    renderableRepoIds?: ReadonlySet<string>
  },
  t?: Translate
): boolean {
  return (
    buildCmdJFloorSearchCandidates(
      {
        projectGroups,
        repos,
        projects,
        projectHostSetups,
        groupingSettings,
        renderableRepoIds
      },
      t
    ).length > 0
  )
}

function projectRankingForCandidate(
  query: string,
  queryTokens: readonly string[],
  candidate: CmdJFloorSearchResult
): RankedFloorResult | null {
  const title = normalizeCmdJPaletteQuery(candidate.title)
  if (query === title) {
    return { result: candidate, rule: 1, score: 0 }
  }
  if (title.startsWith(query)) {
    return { result: candidate, rule: 2, score: 0 }
  }
  const aliasKeywords = candidate.kind === 'project-group' ? PROJECT_GROUP_ALIASES : PROJECT_ALIASES
  if (aliasKeywords.map(normalizeCmdJPaletteQuery).includes(query)) {
    return { result: candidate, rule: 3, score: 0 }
  }
  if (candidate.keywords.some((keyword) => keyword.startsWith(query))) {
    return { result: candidate, rule: 4, score: 0 }
  }
  const score = cmdJPaletteTokenScore(queryTokens, [candidate.title, ...candidate.keywords])
  return score > 0 ? { result: candidate, rule: 5, score } : null
}

function compareFloorRanked(a: RankedFloorResult, b: RankedFloorResult): number {
  if (a.rule !== b.rule) {
    return a.rule - b.rule
  }
  if (a.score !== b.score) {
    return b.score - a.score
  }
  if (a.result.order !== b.result.order) {
    return a.result.order - b.result.order
  }
  return a.result.id.localeCompare(b.result.id)
}

export function searchCmdJFloorResults(
  {
    query,
    projectGroups,
    repos,
    projects,
    projectHostSetups,
    groupingSettings,
    renderableRepoIds
  }: {
    query: string
    projectGroups: readonly FloorGroup[]
    repos: readonly Repo[]
    projects: readonly Floor[]
    projectHostSetups: readonly FloorHostSetup[]
    groupingSettings?: FloorGroupingSettings
    renderableRepoIds?: ReadonlySet<string>
  },
  t?: Translate
): CmdJRankedFloorSearchResult[] {
  // Bound pasted queries before scanning potentially private project, repo or group names.
  if (isCmdJPaletteQueryTooLarge(query)) {
    return []
  }
  const normalizedQuery = normalizeCmdJPaletteQuery(query)
  // Require two characters (one for Han/Kana/Hangul) before adding broad project/group navigation targets.
  if (
    !isCmdJPaletteQueryLongEnough(normalizedQuery) ||
    isCmdJPaletteQueryOverTokenLimit(normalizedQuery)
  ) {
    return []
  }
  const queryTokens = uniqueCmdJPaletteQueryTokens(normalizedQuery)
  const isSingleCharacter = isCmdJPaletteSingleCharacterQuery(normalizedQuery)
  const candidates = buildCmdJFloorSearchCandidates(
    {
      projectGroups,
      repos,
      projects,
      projectHostSetups,
      groupingSettings,
      renderableRepoIds
    },
    t
  )
  return keepCmdJPaletteTitleStartCandidates(normalizedQuery, candidates)
    .map((candidate) => projectRankingForCandidate(normalizedQuery, queryTokens, candidate))
    .filter((entry): entry is RankedFloorResult => entry !== null)
    .sort(compareFloorRanked)
    .map((entry) => ({
      ...entry.result,
      qualityClass: isSingleCharacter ? 'partial-evidence' : projectRuleQualityClass(entry.rule)
    }))
}
