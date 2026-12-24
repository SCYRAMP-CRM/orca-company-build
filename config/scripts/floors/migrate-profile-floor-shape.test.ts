import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(import.meta.dirname, 'migrate-profile-floor-shape.mjs')

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-floor-migrate-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

function run(args: string[]): string {
  return execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

function legacyDocument(): string {
  const doc = {
    schemaVersion: 7,
    repos: [{ id: 'r1', projectGroupId: 'g1', projectGroupOrder: 1 }],
    projects: [{ id: 'repo:r1', displayName: 'Alpha', sourceRepoIds: ['r1'] }],
    projectHostSetups: [{ id: 's1', projectId: 'repo:r1', hostId: 'local' }],
    projectGroups: [{ id: 'g1', name: 'G' }],
    worktreeMeta: { 'r1::/a': { projectId: 'repo:r1' } },
    automations: [{ id: 'a1', projectId: 'repo:r1' }],
    bots: [{ id: 'b1', projectId: 'repo:r1', skillProjects: [] }],
    settings: { githubProjects: { pinned: [{ projectId: 'PVT_1' }] } },
    ui: {}
  }
  return `${JSON.stringify(doc, null, 2)}\n`
}

describe('migrate-profile-floor-shape', () => {
  it('migrates a legacy export, twice with the same result, and rolls back to the same bytes', () => {
    const original = legacyDocument()
    const file = join(dir, 'profile.json')
    writeFileSync(file, original)

    run(['--in', file, '--to', 'floor', '--in-place'])
    const migrated = readFileSync(file, 'utf8')
    expect(migrated).not.toBe(original)
    expect(JSON.parse(migrated)).toHaveProperty('floors')
    expect(JSON.parse(migrated)).not.toHaveProperty('projects')
    expect(JSON.parse(migrated).settings).toEqual(JSON.parse(original).settings)

    const second = join(dir, 'second.json')
    const reportSecond = JSON.parse(run(['--in', file, '--to', 'floor', '--out', second]))
    expect(reportSecond.alreadyInThatSpelling).toBe(true)
    expect(sha(readFileSync(second, 'utf8'))).toBe(sha(migrated))

    const back = join(dir, 'back.json')
    run(['--in', file, '--to', 'legacy', '--out', back])
    expect(sha(readFileSync(back, 'utf8'))).toBe(sha(original))
  })

  it('keeps a backup of the file it changed in place, and refuses to overwrite one', () => {
    const original = legacyDocument()
    const file = join(dir, 'profile.json')
    writeFileSync(file, original)
    run(['--in', file, '--to', 'floor', '--in-place'])
    const backup = `${file}.pre-floor.bak`
    expect(existsSync(backup)).toBe(true)
    expect(readFileSync(backup, 'utf8')).toBe(original)
    expect(() => run(['--in', file, '--to', 'floor', '--in-place'])).toThrow()
    expect(readFileSync(backup, 'utf8')).toBe(original)
  })

  it('writes nothing when only checking, and reports the record counts', () => {
    const file = join(dir, 'profile.json')
    writeFileSync(file, legacyDocument())
    const report = JSON.parse(run(['--in', file, '--to', 'floor', '--check']))
    expect(report.counts).toEqual({
      floors: 1,
      floorHostSetups: 1,
      floorGroups: 1,
      repos: 1,
      bots: 1,
      automations: 1
    })
    expect(readFileSync(file, 'utf8')).toBe(legacyDocument())
  })

  it('migrates a fresh profile with no floors, and keeps CRLF line endings', () => {
    const fresh = `${JSON.stringify(
      { schemaVersion: 7, repos: [], projects: [], projectHostSetups: [], projectGroups: [] },
      null,
      2
    ).replace(/\n/g, '\r\n')}\r\n`
    const file = join(dir, 'fresh.json')
    writeFileSync(file, fresh)
    const out = join(dir, 'out.json')
    run(['--in', file, '--to', 'floor', '--out', out])
    const text = readFileSync(out, 'utf8')
    expect(text.includes('\r\n')).toBe(true)
    expect(JSON.parse(text).floors).toEqual([])
    const back = join(dir, 'back.json')
    run(['--in', out, '--to', 'legacy', '--out', back])
    expect(sha(readFileSync(back, 'utf8'))).toBe(sha(fresh))
  })
})
