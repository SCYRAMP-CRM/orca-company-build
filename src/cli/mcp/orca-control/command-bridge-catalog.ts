// The CLI commands the MCP server runs itself because no typed tool covers them. Sign-in,
// credential, pairing, server lifecycle and never-ending commands stay out.
import type { CommandSpec } from '../../discovery/command-spec'
import { COMMAND_SPECS } from '../../specs'
import { BROWSER_ADVANCED_COMMAND_SPECS } from '../../specs/browser-advanced'
import { BROWSER_BASIC_COMMAND_SPECS } from '../../specs/browser-basic'
import { BROWSER_MOUSE_COMMAND_SPECS } from '../../specs/browser-mouse'
import { BROWSER_TAB_PROFILE_COMMAND_SPECS } from '../../specs/browser-tab-profile'
import { COMPUTER_COMMAND_SPECS } from '../../specs/computer'
import { DIAGNOSTICS_COMMAND_SPECS } from '../../specs/diagnostics'
import { EMULATOR_COMMAND_SPECS } from '../../specs/emulator'
import { FILE_COMMAND_SPECS } from '../../specs/file'
import { PLUGIN_AUTHORING_COMMAND_SPECS, PLUGIN_RUNTIME_COMMAND_SPECS } from '../../specs/plugin'
import { PLUGIN_INSTALL_COMMAND_SPECS } from '../../specs/plugin-install'
import { PLUGIN_VIEW_COMMAND_SPECS } from '../../specs/plugin-view'
import { WEBHOOK_COMMAND_SPECS } from '../../specs/webhooks'
import { WORKSPACE_CLEANUP_COMMAND_SPECS } from '../../specs/workspace-cleanup'

const BRIDGED_GROUPS: readonly (readonly CommandSpec[])[] = [
  BROWSER_BASIC_COMMAND_SPECS,
  BROWSER_ADVANCED_COMMAND_SPECS,
  BROWSER_MOUSE_COMMAND_SPECS,
  BROWSER_TAB_PROFILE_COMMAND_SPECS,
  COMPUTER_COMMAND_SPECS,
  EMULATOR_COMMAND_SPECS,
  FILE_COMMAND_SPECS,
  DIAGNOSTICS_COMMAND_SPECS,
  WEBHOOK_COMMAND_SPECS,
  WORKSPACE_CLEANUP_COMMAND_SPECS,
  PLUGIN_AUTHORING_COMMAND_SPECS,
  PLUGIN_RUNTIME_COMMAND_SPECS,
  PLUGIN_INSTALL_COMMAND_SPECS,
  PLUGIN_VIEW_COMMAND_SPECS
]

/** Single gaps in groups the typed tools otherwise cover. */
const BRIDGED_PATHS = [
  'agent show',
  'bot look-around set',
  'bot tools',
  'bot tools rm',
  'host list',
  'host name',
  'linear list',
  'linear view issues',
  'linear view list',
  'linear view projects',
  'linear view show',
  'repo set',
  'vm env doctor',
  'vm recipe doctor'
]

/** Waits for a person at a terminal and ends the process when stopped. */
const NEVER_BRIDGED = new Set(['plugin dev watch'])

export const commandKey = (spec: CommandSpec): string => spec.path.join(' ')

export function bridgedCommandSpecs(): CommandSpec[] {
  const wanted = new Set([
    ...BRIDGED_GROUPS.flatMap((group) => group.map(commandKey)),
    ...BRIDGED_PATHS
  ])
  return COMMAND_SPECS.filter(
    (spec) => wanted.has(commandKey(spec)) && !NEVER_BRIDGED.has(commandKey(spec))
  )
}
