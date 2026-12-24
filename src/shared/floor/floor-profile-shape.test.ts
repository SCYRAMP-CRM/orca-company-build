import { describe, expect, it } from 'vitest'
import {
  profileUsesFloorShape,
  toFloorProfileShape,
  toLegacyProfileShape
} from './floor-profile-shape'

type ProfileRows = Record<string, Record<string, unknown>[]>
function profileRows(profile: Record<string, unknown>): ProfileRows {
  const result: ProfileRows = {}
  for (const [name, rows] of Object.entries(profile)) {
    if (Array.isArray(rows)) {
      result[name] = rows.map((row: unknown) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
          throw new Error(`Expected profile row in ${name}`)
        }
        return Object.fromEntries(Object.entries(row))
      })
    }
  }
  return result
}

function legacyProfile(): Record<string, unknown> {
  return {
    schemaVersion: 7,
    repos: [
      { id: 'r1', displayName: 'Alpha', projectGroupId: 'g1', projectGroupOrder: 0 },
      { id: 'r2', displayName: 'Beta' }
    ],
    projects: [
      { id: 'r1', displayName: 'Alpha', sourceRepoIds: ['r1'] },
      { id: 'p-multi', displayName: 'Multi', sourceRepoIds: ['r1', 'r2'], isStandalone: true }
    ],
    projectHostSetups: [{ id: 's1', projectId: 'r1', repoId: 'r1', hostId: 'local' }],
    projectGroups: [{ id: 'g1', name: 'Group' }],
    folderWorkspaces: [{ id: 'f1', projectGroupId: 'g1' }],
    worktreeMeta: {
      'r1::/a': { projectId: 'r1', projectHostSetupId: 's1', displayName: 'A' }
    },
    automations: [{ id: 'a1', projectId: 'r1', projectHostSetupId: 's1' }],
    automationRuns: [{ id: 'run1', projectId: 'r1' }],
    bots: [
      { id: 'b1', projectId: 'r1', skillProjects: ['r2'], projectSecretGrants: ['KEY'] },
      { id: 'b2' }
    ],
    settings: {
      githubProjects: { pinned: [{ projectId: 'PVT_gh', projects: [1] }] },
      theme: 'dark'
    },
    ui: { projectOrderBy: 'manual', linear: { project: { id: 'lin' } } },
    githubCache: { pr: {}, issue: {} },
    unknownTopLevel: { projectId: 'kept as written' }
  }
}

describe('floor profile shape', () => {
  it('renames Floor identity in the listed sections and nothing else', () => {
    const converted = toFloorProfileShape(legacyProfile())
    const floor = profileRows(converted)
    expect(floor.floors!.map((f) => f.id)).toEqual(['r1', 'p-multi'])
    expect(converted.projects).toBeUndefined()
    expect(floor.floorHostSetups![0]).toEqual({
      id: 's1',
      floorId: 'r1',
      repoId: 'r1',
      hostId: 'local'
    })
    expect(floor.floorGroups).toEqual([{ id: 'g1', name: 'Group' }])
    expect(floor.repos![0]).toEqual({
      id: 'r1',
      displayName: 'Alpha',
      floorGroupId: 'g1',
      floorGroupOrder: 0
    })
    expect(converted.worktreeMeta).toHaveProperty(['r1::/a'], {
      floorId: 'r1',
      floorHostSetupId: 's1',
      displayName: 'A'
    })
    expect(floor.bots![0]).toEqual({
      id: 'b1',
      floorId: 'r1',
      skillFloors: ['r2'],
      floorSecretGrants: ['KEY']
    })
  })

  it('leaves GitHub, Linear and unknown sections alone', () => {
    const legacy = legacyProfile()
    const floor = toFloorProfileShape(legacy)
    expect(floor.settings).toEqual(legacy.settings)
    expect(floor.ui).toEqual(legacy.ui)
    expect(floor.unknownTopLevel).toEqual({ projectId: 'kept as written' })
  })

  it('keeps every id and record: counts and ids match before and after', () => {
    const legacy = profileRows(legacyProfile())
    const floor = profileRows(toFloorProfileShape(legacyProfile()))
    expect(floor.floors).toHaveLength(legacy.projects!.length)
    expect(floor.floorHostSetups).toHaveLength(legacy.projectHostSetups!.length)
    expect(floor.floorGroups).toHaveLength(legacy.projectGroups!.length)
    expect(floor.repos).toHaveLength(legacy.repos!.length)
    expect(floor.floors!.map((f) => f.id)).toEqual(legacy.projects!.map((p) => p.id))
  })

  it('rolls back to exactly the original bytes, in the same key order', () => {
    const legacy = legacyProfile()
    const before = JSON.stringify(legacy)
    const round = toLegacyProfileShape(toFloorProfileShape(legacy))
    expect(JSON.stringify(round)).toBe(before)
  })

  it('is idempotent: migrating twice or rolling back twice changes nothing more', () => {
    const legacy = legacyProfile()
    const once = toFloorProfileShape(legacy)
    expect(JSON.stringify(toFloorProfileShape(once))).toBe(JSON.stringify(once))
    const back = toLegacyProfileShape(once)
    expect(JSON.stringify(toLegacyProfileShape(back))).toBe(JSON.stringify(back))
    expect(JSON.stringify(toLegacyProfileShape(legacy))).toBe(JSON.stringify(legacy))
  })

  it('does not mutate its input', () => {
    const legacy = legacyProfile()
    const copy = JSON.parse(JSON.stringify(legacy))
    toFloorProfileShape(legacy)
    expect(legacy).toEqual(copy)
  })

  it('refuses a profile that holds both spellings of a section', () => {
    expect(() => toFloorProfileShape({ projects: [], floors: [] })).toThrow(/both spellings/)
  })

  it('tells the shapes apart', () => {
    expect(profileUsesFloorShape(legacyProfile())).toBe(false)
    expect(profileUsesFloorShape(toFloorProfileShape(legacyProfile()))).toBe(true)
  })
})

describe('what the Floor spelling must not touch', () => {
  function profileWithCrmAndChats(): Record<string, unknown> {
    return {
      ...legacyProfile(),
      settings: {
        crm: { projectId: 'CRM-PROJ-77', projects: [{ id: 'CRM-PROJ-77', name: 'Site A' }] },
        githubProjects: { pinned: [{ projectId: 'PVT_gh' }] }
      },
      ui: {
        crmProjectFilter: 'CRM-PROJ-77',
        draftsByChat: { c1: 'half typed message about projects' }
      },
      workspaceSession: {
        tabsByWorktree: { 'r1::/a': [{ id: 't1', projectId: 'terminal-owned' }] }
      },
      chatNames: { c1: { name: 'Site A kickoff', projectName: 'Alpha' } }
    }
  }

  it('keeps CRM Project ids, chats, drafts and sessions byte for byte in both directions', () => {
    const before = profileWithCrmAndChats()
    const floor = toFloorProfileShape(before)
    for (const section of ['settings', 'ui', 'workspaceSession', 'chatNames'] as const) {
      expect(JSON.stringify(floor[section])).toBe(JSON.stringify(before[section]))
    }
    const back = toLegacyProfileShape(floor)
    expect(JSON.stringify(back)).toBe(JSON.stringify(before))
  })

  it('keeps every floor id, bot assignment and automation target across the spelling change', () => {
    const before = profileRows(profileWithCrmAndChats())
    const floor = profileRows(toFloorProfileShape(profileWithCrmAndChats()))
    expect(floor.floors!.map((f) => f.id)).toEqual(before.projects!.map((p) => p.id))
    expect(floor.bots!.map((b) => b.floorId)).toEqual(before.bots!.map((b) => b.projectId))
    expect(floor.automations!.map((a) => a.floorId)).toEqual(
      before.automations!.map((a) => a.projectId)
    )
    expect(floor.floorHostSetups!.map((s) => s.floorId)).toEqual(
      before.projectHostSetups!.map((s) => s.projectId)
    )
  })

  it('handles a fresh profile with no floors in either spelling', () => {
    const fresh = {
      schemaVersion: 7,
      repos: [],
      projects: [],
      projectHostSetups: [],
      projectGroups: []
    }
    const floor = toFloorProfileShape(fresh)
    expect(floor).toEqual({
      schemaVersion: 7,
      repos: [],
      floors: [],
      floorHostSetups: [],
      floorGroups: []
    })
    expect(JSON.stringify(toLegacyProfileShape(floor))).toBe(JSON.stringify(fresh))
  })
})
