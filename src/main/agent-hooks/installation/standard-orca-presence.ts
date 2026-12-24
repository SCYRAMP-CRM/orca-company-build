import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Standard Orca's hooks report to whichever app's endpoint a terminal carries, so they already
// serve Company terminals. A second set would report every event twice, to both apps.
const STANDARD_HOOK_ENTRY = /\.orca[\\/]+agent-hooks[\\/]/

const AGENT_HOOK_CONFIGS = [
  ['.claude', 'settings.json'],
  ['.codex', 'hooks.json'],
  ['.cursor', 'hooks.json'],
  ['.gemini', 'settings.json']
] as const

function referencesStandardHooks(path: string): boolean {
  try {
    return STANDARD_HOOK_ENTRY.test(readFileSync(path, 'utf8'))
  } catch {
    return false
  }
}

export function isStandardOrcaPresent(
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const installRoots = [
    env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'Programs', 'Orca') : null,
    env.ProgramFiles ? join(env.ProgramFiles, 'Orca') : null
  ]
  return (
    installRoots.some((root) => root !== null && existsSync(join(root, 'Orca.exe'))) ||
    AGENT_HOOK_CONFIGS.some((parts) => referencesStandardHooks(join(home, ...parts)))
  )
}
