import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'
import { getPlatformUserDataPath } from '../../../src/cli/runtime/profile/metadata'
import { profileStateRoot } from '../../../src/main/bots/profile-state-root'
import { createElectronHomeIsolation } from '../../e2e/desktop/electron-fixtures/electron-home-isolation'
import { getE2ECompletedOnboardingProfile } from '../../e2e/desktop/electron-fixtures/e2e-completed-onboarding-profile'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { 'app-executable': { type: 'string' }, resume: { type: 'boolean' } }
})
const [profile, fixturePortArg, desktopPortArg] = positionals
const packagedExecutable = values['app-executable']
const resume = values.resume === true
assert(profile && isAbsolute(profile), 'Pass an absolute disposable profile path')
assert(!packagedExecutable || isAbsolute(packagedExecutable), 'Pass an absolute app executable')
const fixturePort = Number(fixturePortArg)
assert(
  Number.isInteger(fixturePort) && fixturePort >= 1024 && fixturePort <= 65535,
  'Pass the loopback fixture port'
)
const desktopPort = Number(desktopPortArg ?? fixturePort + 1)
assert(
  Number.isInteger(desktopPort) && desktopPort >= 1024 && desktopPort <= 65535,
  'Pass a desktop loopback port'
)
const inheritedProfile = process.env.ORCA_USER_DATA_PATH
assert(
  !inheritedProfile || relative(inheritedProfile, profile),
  'Choose a profile separate from the calling Orca'
)
assert.equal(
  profileStateRoot({
    userData: profile,
    appData: dirname(getPlatformUserDataPath()),
    home: homedir(),
    ...(process.env.XDG_DATA_HOME ? { xdgDataHome: process.env.XDG_DATA_HOME } : {})
  }),
  profile,
  'Choose a profile with its own bot storage'
)
const appRoot = resolve(import.meta.dirname, '../../..')
if (!packagedExecutable) {
  execFileSync(
    process.execPath,
    [join(import.meta.dirname, 'check-renderer-singletons.mjs'), appRoot],
    {
      cwd: appRoot,
      stdio: 'inherit'
    }
  )
}
const devElectron =
  process.platform === 'win32'
    ? 'electron.exe'
    : process.platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron'
const electron = realpathSync(
  packagedExecutable ?? join(appRoot, 'node_modules', 'electron', 'dist', devElectron)
)
const commit = packagedExecutable
  ? undefined
  : JSON.parse(readFileSync(join(appRoot, 'out', 'package.json'), 'utf8')).commit
const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) =>
      !name.startsWith('ORCA_') &&
      !name.startsWith('ELECTRON_') &&
      !/^(?:NODE_OPTIONS|NODE_REPL_EXTERNAL_MODULE|ANTHROPIC_.+|OPENAI_.+|CODEX_API_KEY|CLAUDE_CODE_.+)$/i.test(
        name
      )
  )
)
const isolation = createElectronHomeIsolation({
  inheritedEnv,
  launchEnv: {
    ORCA_BACKGROUND_LAUNCH: '1',
    ORCA_TELEMETRY_DISABLED: '1',
    NODE_ENV: packagedExecutable ? 'production' : 'development'
  },
  extraEnv: { ORCA_E2E_HEADLESS: '1' },
  userDataDir: profile
})
const appData = join(isolation.isolatedHome, 'AppData')
const env = {
  ...isolation.env,
  ...(process.platform === 'win32'
    ? { APPDATA: join(appData, 'Roaming'), LOCALAPPDATA: join(appData, 'Local') }
    : {
        XDG_CONFIG_HOME: join(isolation.isolatedHome, '.config'),
        XDG_DATA_HOME: join(isolation.isolatedHome, '.local', 'share'),
        XDG_CACHE_HOME: join(isolation.isolatedHome, '.cache'),
        XDG_STATE_HOME: join(isolation.isolatedHome, '.local', 'state')
      }),
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${fixturePort}/claude`,
  ANTHROPIC_API_KEY: 'orca-smoke-claude',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_TELEMETRY: '1',
  ORCA_SMOKE_CODEX_API_KEY: 'orca-smoke-codex'
}
const codexFixtureHome = join(isolation.isolatedHome, '.codex')
mkdirSync(codexFixtureHome, { recursive: true })
function writeSyntheticFile(name: string, content: string): void {
  const path = join(codexFixtureHome, name)
  try {
    writeFileSync(path, content, { flag: 'wx' })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
    const existing = readFileSync(path, 'utf8')
    if (resume && name === 'config.toml') {
      assert(
        existing.includes('model_provider = "orca_smoke"') &&
          existing.includes(`base_url = "http://127.0.0.1:${fixturePort}/codex/v1"`) &&
          existing.includes('env_key = "ORCA_SMOKE_CODEX_API_KEY"'),
        'The resumed provider home no longer uses the disposable loopback model'
      )
    } else {
      assert(existing === content, 'The provider home already contains a different configuration')
    }
  }
}
writeSyntheticFile(
  'config.toml',
  [
    'model_provider = "orca_smoke"',
    'model = "gpt-5.2"',
    'check_for_update_on_startup = false',
    'model_reasoning_effort = "low"',
    '[model_providers.orca_smoke]',
    'name = "Orca smoke loopback fixture"',
    `base_url = "http://127.0.0.1:${fixturePort}/codex/v1"`,
    'env_key = "ORCA_SMOKE_CODEX_API_KEY"',
    'wire_api = "responses"',
    'requires_openai_auth = false',
    ''
  ].join('\n')
)
writeSyntheticFile(
  'auth.json',
  JSON.stringify({
    auth_mode: 'apikey',
    OPENAI_API_KEY: 'orca-smoke-codex'
  })
)
const seed = getE2ECompletedOnboardingProfile()
try {
  writeFileSync(
    join(profile, 'orca-data.json'),
    JSON.stringify({
      ...seed,
      settings: {
        ...seed.settings,
        telemetry: { ...seed.settings.telemetry, optedIn: false },
        nativeChatProviders: { codex: true, claude: true },
        agentStatusHooksEnabled: true
      }
    }),
    { flag: 'wx' }
  )
} catch (error) {
  if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
    throw error
  }
}
const logPath = join(profile, 'private-electron.log')
const log = openSync(logPath, 'a')
const child = spawn(
  electron,
  [
    '--disable-gpu',
    '--disable-gpu-compositing',
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${desktopPort}`,
    ...(packagedExecutable ? [] : [appRoot])
  ],
  {
    cwd: packagedExecutable ? profile : appRoot,
    env,
    windowsHide: true,
    stdio: ['ignore', log, log]
  }
)
await new Promise<void>((resolve, reject) => {
  child.once('spawn', resolve)
  child.once('error', reject)
})
closeSync(log)
console.log(JSON.stringify({ electron, pid: child.pid, profile, commit, logPath }))
process.exitCode = await new Promise<number>((resolve) => {
  child.once('exit', (code) => resolve(code ?? 1))
})
