import { describe, expect, it } from 'vitest'
import { canonicalizeFloorArgv } from './floor-alias'

const PATHS = [
  ['project', 'list'],
  ['project', 'setups'],
  ['project', 'setup-existing-folder'],
  ['repo', 'list'],
  ['worktree', 'create']
]

describe('canonicalizeFloorArgv', () => {
  it('turns orca floor commands into the registered project commands', () => {
    expect(canonicalizeFloorArgv(['floor', 'list', '--json'], PATHS)).toEqual([
      'project',
      'list',
      '--json'
    ])
    expect(canonicalizeFloorArgv(['--json', 'floor', 'setups'], PATHS)).toEqual([
      '--json',
      'project',
      'setups'
    ])
    expect(canonicalizeFloorArgv(['help', 'floor', 'list'], PATHS)).toEqual([
      'help',
      'project',
      'list'
    ])
  })

  it('turns the bare group into the project group so its help is reachable', () => {
    expect(canonicalizeFloorArgv(['floor', '--help'], PATHS)).toEqual(['project', '--help'])
    expect(canonicalizeFloorArgv(['help', 'floor'], PATHS)).toEqual(['help', 'project'])
  })

  it('leaves the old spelling and other commands as they are', () => {
    expect(canonicalizeFloorArgv(['project', 'list'], PATHS)).toEqual(['project', 'list'])
    expect(canonicalizeFloorArgv(['repo', 'list'], PATHS)).toEqual(['repo', 'list'])
  })

  it('does not rewrite the word floor when it is a value or part of another command', () => {
    expect(canonicalizeFloorArgv(['worktree', 'create', '--name', 'floor'], PATHS)).toEqual([
      'worktree',
      'create',
      '--name',
      'floor'
    ])
    expect(canonicalizeFloorArgv(['floor', 'frobnicate'], PATHS)).toEqual(['project', 'frobnicate'])
  })

  it('accepts --floor wherever --project is accepted', () => {
    expect(
      canonicalizeFloorArgv(['floor', 'setups', '--floor', 'f1', '--host', 'local'], PATHS)
    ).toEqual(['project', 'setups', '--project', 'f1', '--host', 'local'])
    expect(canonicalizeFloorArgv(['worktree', 'create', '--floor=f1'], PATHS)).toEqual([
      'worktree',
      'create',
      '--project=f1'
    ])
  })

  it('accepts both flags when they agree and refuses when they differ', () => {
    expect(
      canonicalizeFloorArgv(['project', 'setups', '--floor', 'f1', '--project', 'f1'], PATHS)
    ).toEqual(['project', 'setups', '--project', 'f1', '--project', 'f1'])
    expect(() =>
      canonicalizeFloorArgv(['project', 'setups', '--floor', 'f1', '--project', 'f2'], PATHS)
    ).toThrow(/different values/)
  })
})
