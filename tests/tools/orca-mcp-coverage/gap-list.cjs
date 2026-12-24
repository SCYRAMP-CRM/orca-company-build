// Write the CLI commands without a typed MCP tool, from the current command catalog.
// usage (checkout root): node tests/tools/orca-mcp-coverage/gap-list.cjs <out-dir> <temp.json>
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const [outDir, temp] = process.argv.slice(2)
execFileSync(process.execPath, [path.join(__dirname, 'analyze.cjs'), temp], { stdio: 'ignore' })
const data = require(path.resolve(temp))

const all = new Set(data.all)
const reached = (m) =>
  all.has(m) || [...all].some((a) => a.endsWith('*') && m.startsWith(a.slice(0, -1)))
// Calls made only to work out which workspace, terminal or host a command means.
const RESOLVERS = new Set(
  'status.get worktree.show worktree.list terminal.resolvePane terminal.resolveActive terminal.resolveIdentity worktree.resolveCallerParent session.tabs.listAll repo.list ssh.listTargets ssh.listTargetSummaries ssh.getState orchestration.callerShow orchestration.partyLocation bots.list bots.roster folderWorkspace.list projectGroup.list worktree.lineageList browser.tabList browser.tabCurrent settings.getAgentLaunch preflight.detectAgents preflight.installedAgents'.split(
    ' '
  )
)
// Checked by hand: the method comparison cannot see these.
const HAS_TOOL = {
  status: 'status',
  search: 'search_agent_sessions',
  'worktree create': 'create_workspace',
  'terminal switch': 'select_terminal',
  'reference add': 'add_workspace_references',
  'reference remove': 'remove_workspace_references',
  'orchestration worker-start': 'start_worker',
  'bot import read': 'read_bot_import_file',
  'linear create': 'save_linear_issue',
  'skills list': 'get_skill_guide',
  'skills install': 'apply_bundled_skills',
  'skills update': 'apply_bundled_skills'
}
// The table-driven typed tools name their command.
const table = fs.readFileSync('src/cli/mcp/orca-control/command-tools.ts', 'utf8')
for (const [, tool, command] of table.matchAll(/tool: '([a-z_]+)',\s+command: '([a-z -]+)'/g)) {
  HAS_TOOL[command] = tool
}
/** First match wins: why a command is deliberately not offered to agents. */
const KEPT_OUT = [
  [
    /^(account|auth|speech|google (client|connect|disconnect|default|bot)|linear connect|bot tools connect)\b/,
    'Sign-in or credentials: the owner does these in Settings.'
  ],
  [/^(pair|environment)\b/, 'Pairing and server lifecycle: owner only, outside a chat.'],
  [
    /^(serve|open$|terminal-daemon|host rm|profile state|claude-teams)/,
    'Starts, stops or recovers Orca itself, or removes a machine.'
  ],
  [/^mcp\b/, 'Starts MCP servers or bridges; it cannot run inside one.'],
  [/^agent hooks\b/, 'Changes hooks on the local machine; kept manual.'],
  [/^plugin dev watch$/, 'Never returns: it waits for a person at a terminal.'],
  [/^agent-context$/, 'Prints the CLI schema; find_orca_commands replaces it.']
]
const ORDER = [
  ['Show files to the owner', /^file\b/],
  ['Browser tabs', /^(tab\b|open-url)/],
  ['Linear lists and views', /^linear (list|view)/],
  [
    'Browser reading and input',
    /^(get|is|find|check|uncheck|focus|clear|select-all|dblclick|scrollintoview|inserttext|drag|upload|download|dialog|clipboard|highlight|mouse)\b/
  ],
  [
    'Browser capture, storage and settings',
    /^(full-screenshot|pdf|capture|network|intercept|cookie|storage|set|viewport|geolocation|exec|extension|wait|browser)\b/
  ],
  ['Desktop input', /^computer\b/],
  ['Single gaps', /^(agent show|repo set|bot|host|workspace|diagnostics|webhooks|vm)\b/],
  ['Emulator', /^emulator\b/],
  ['Plugin development', /^plugin\b/]
]

const rows = data.specs.map((spec) => {
  let primary = spec.methods.filter((m) => !RESOLVERS.has(m))
  if (!primary.length) {
    primary = spec.methods
  }
  const kept = KEPT_OUT.find(([pattern]) => pattern.test(spec.key))
  const typed =
    !kept && (HAS_TOOL[spec.key] !== undefined || (primary.length > 0 && primary.every(reached)))
  const state = spec.bridged
    ? typed
      ? 'typed'
      : 'bridge'
    : typed
      ? 'typed'
      : kept
        ? 'out'
        : 'none'
  return { ...spec, state, why: kept?.[1] }
})
const of = (state) => rows.filter((row) => row.state === state)
const [typed, bridge, out, none] = ['typed', 'bridge', 'out', 'none'].map(of)

let text = `# Orca CLI commands without a typed MCP tool

Built from this checkout's command catalog (${rows.length} commands).

| | Commands |
|---|---|
| Typed MCP tool | ${typed.length} |
| Only through find_orca_commands and run_orca_command | ${bridge.length} |
| Kept out on purpose | ${out.length} |
| No MCP route at all | ${none.length} |
| Without a typed tool | ${bridge.length + out.length + none.length} |

"Typed" means a tool reaches the same runtime method. Options have not been compared one by one.
The bridge is for owner chats only; bot chats have the typed tools they had.

## Only through the bridge, in the order typed tools will be added

The order is judgement about how often agents need them, not measured use.
`
const placed = new Set()
ORDER.forEach(([title, pattern], index) => {
  const group = bridge.filter((row) => !placed.has(row.key) && pattern.test(row.key))
  group.forEach((row) => placed.add(row.key))
  if (group.length) {
    text += `\n### ${index + 1}. ${title} (${group.length})\n\n${group.map((row) => `- ${row.key}`).join('\n')}\n`
  }
})
const rest = bridge.filter((row) => !placed.has(row.key))
if (rest.length) {
  text += `\n### ${ORDER.length + 1}. Everything else (${rest.length})\n\n${rest.map((row) => `- ${row.key}`).join('\n')}\n`
}
text += `\n## Kept out on purpose (${out.length})\n`
for (const why of new Set(out.map((row) => row.why))) {
  const group = out.filter((row) => row.why === why)
  text += `\n${why} (${group.length})\n\n${group.map((row) => `- ${row.key}`).join('\n')}\n`
}
if (none.length) {
  text += `\n## No MCP route at all (${none.length})\n\n${none.map((row) => `- ${row.key}`).join('\n')}\n`
}
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'gap-list.md'), text)
console.log(
  `total ${rows.length} typed ${typed.length} bridge ${bridge.length} out ${out.length} none ${none.length}`
)
