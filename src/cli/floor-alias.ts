import { RuntimeClientError } from './runtime/connection/types'
import { findCliCommandIndex } from '../shared/cli/cli-argument-boundary'

const FLOOR_FLAG_TO_LEGACY: Readonly<Record<string, string>> = {
  floor: 'project',
  'floor-host-setup': 'project-host-setup'
}

const LEGACY_FLAGS = new Set(Object.values(FLOOR_FLAG_TO_LEGACY))

/**
 * `orca floor …` and `--floor` are the Floor spellings of `orca project …` and `--project`. They are
 * rewritten to the registered names before parsing, so every handler, spec and runtime still sees one command.
 */
export function canonicalizeFloorArgv(
  argv: readonly string[],
  commandPaths: readonly (readonly string[])[]
): string[] {
  const out = [...argv]
  const floorPaths = commandPaths
    .filter((path) => path[0] === 'project')
    .map((path) => ['floor', ...path.slice(1)])
  // The bare group (`orca floor --help`) is not a registered path, so match it as one too.
  floorPaths.push(['floor'])
  const helpIndex = out[0] === 'help' ? 1 : 0
  const commandIndex = findCliCommandIndex(out.slice(helpIndex), floorPaths)
  if (commandIndex !== -1) {
    out[helpIndex + commandIndex] = 'project'
  }
  const seen = new Map<string, string | true>()
  for (let index = 0; index < out.length; index += 1) {
    const token = out[index]!
    if (!token.startsWith('--')) {
      continue
    }
    const assignment = token.slice(2)
    const equals = assignment.indexOf('=')
    const name = equals === -1 ? assignment : assignment.slice(0, equals)
    const legacy = FLOOR_FLAG_TO_LEGACY[name] ?? (LEGACY_FLAGS.has(name) ? name : undefined)
    if (!legacy) {
      continue
    }
    const value: string | true =
      equals !== -1
        ? assignment.slice(equals + 1)
        : out[index + 1] !== undefined && !out[index + 1]!.startsWith('--')
          ? out[index + 1]!
          : true
    const earlier = seen.get(legacy)
    if (earlier !== undefined && earlier !== value) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--${name} and --${legacy} name different values`
      )
    }
    seen.set(legacy, value)
    if (name !== legacy) {
      out[index] = equals === -1 ? `--${legacy}` : `--${legacy}=${assignment.slice(equals + 1)}`
    }
  }
  return out
}
