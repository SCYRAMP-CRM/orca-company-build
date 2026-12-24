import type { FloorSecretDeclaration } from '../../../shared/project/project-config-types'

const RESERVED_SECRET_ENV_EXACT = new Set([
  'PATH',
  'HOME',
  'USER',
  'SHELL',
  'TERM',
  'PWD',
  'OLDPWD',
  'TMPDIR',
  'NODE_OPTIONS',
  'NODE_PATH',
  'IFS',
  'ENV',
  'BASH_ENV',
  'PROMPT_COMMAND',
  'ZDOTDIR',
  'GIT_SSH_COMMAND',
  'GIT_ASKPASS',
  'SSH_ASKPASS',
  'PYTHONPATH',
  'RUBYOPT',
  'PERL5OPT',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'ANTHROPIC_BASE_URL',
  'OPENAI_BASE_URL'
])

const RESERVED_SECRET_ENV_PREFIXES = ['ORCA_', 'LD_', 'DYLD_', 'ELECTRON_', 'NPM_CONFIG_']

export function isAllowedFloorSecretEnvName(name: string): boolean {
  const upper = name.trim().toUpperCase()
  if (!upper || RESERVED_SECRET_ENV_EXACT.has(upper)) {
    return false
  }
  return !RESERVED_SECRET_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))
}

export function mergeSecretDeclarations(
  floorDeclarations: readonly FloorSecretDeclaration[] | undefined,
  yamlDeclarations: readonly FloorSecretDeclaration[] | undefined
): FloorSecretDeclaration[] {
  const byName = new Map<string, FloorSecretDeclaration>()
  for (const decl of yamlDeclarations ?? []) {
    if (!isAllowedFloorSecretEnvName(decl.name)) {
      continue
    }
    byName.set(decl.name, decl)
  }
  for (const decl of floorDeclarations ?? []) {
    if (!isAllowedFloorSecretEnvName(decl.name)) {
      continue
    }
    const existing = byName.get(decl.name)
    byName.set(decl.name, {
      ...existing,
      ...decl,
      required: Boolean(existing?.required || decl.required)
    })
  }
  return [...byName.values()]
}
