import assert from 'node:assert/strict'
import { isAbsolute } from 'node:path'
import { parseArgs } from 'node:util'
import type { Agent } from './session.mjs'

const usage =
  'pnpm exec tsx tests/tools/orca-mcp-session-smoke/run.mts --disposable-profile ABSOLUTE_PATH ' +
  '--run-dir ABSOLUTE_PATH --agent codex|claude [--phase full|seed|resume|workflows|automation|bot-worker] ' +
  '[--desktop-port LOCAL_CDP_PORT] [--control-cli PRIVATE_CLI_ABSOLUTE_PATH [--control-cli-entry ABSOLUTE_JS_ENTRY]] ' +
  '[--bot-worker-fresh-only] [--prior-dispatch FAILED_DISPATCH_ID]'

export function readSmokeOptions() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      'disposable-profile': { type: 'string' },
      'run-dir': { type: 'string' },
      'desktop-port': { type: 'string' },
      'control-cli': { type: 'string' },
      'control-cli-entry': { type: 'string' },
      'bot-worker-fresh-only': { type: 'boolean' },
      'prior-dispatch': { type: 'string' },
      agent: { type: 'string' },
      phase: { type: 'string', default: 'full' }
    }
  })
  if (values.help) {
    console.log(usage)
    return
  }

  const { 'disposable-profile': profileArg, 'run-dir': runDir, agent: agentArg, phase } = values
  assert(profileArg && isAbsolute(profileArg) && runDir && isAbsolute(runDir), usage)
  assert(agentArg === 'claude' || agentArg === 'codex', usage)
  const agent: Agent = agentArg
  assert(
    phase === 'full' ||
      phase === 'seed' ||
      phase === 'resume' ||
      phase === 'workflows' ||
      phase === 'bot-worker' ||
      phase === 'automation',
    usage
  )
  const controlCli = values['control-cli']
  const controlCliEntry = values['control-cli-entry']
  const desktopPort = Number(values['desktop-port'])
  if (phase === 'full' || phase === 'seed') {
    assert(Number.isInteger(desktopPort) && desktopPort > 0 && desktopPort <= 65535, usage)
  }
  if (phase === 'bot-worker') {
    assert(agent === 'codex' && controlCli && isAbsolute(controlCli), usage)
    assert(controlCliEntry === undefined || isAbsolute(controlCliEntry), usage)
  }
  return {
    profileArg,
    runDir,
    agent,
    phase,
    controlCli,
    controlCliEntry,
    desktopPort,
    freshOnly: values['bot-worker-fresh-only'] === true,
    priorDispatch: values['prior-dispatch']
  }
}
