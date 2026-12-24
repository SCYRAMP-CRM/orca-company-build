const dispatched = new Set()
const markerPattern =
  /\b(?:(?:BOT-)?WORKER-|AUTOMATION-|IMPORT-)?SMOKE-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/

export function fromMessages(messages) {
  const text = (item) => {
    if (typeof item.content === 'string') {
      return item.content
    }
    return (item.content ?? [])
      .filter((part) => part.type === 'text' || part.type === 'input_text')
      .map((part) => part.text ?? '')
      .join('\n')
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const item = messages[index]
    if (item.role !== 'user') {
      continue
    }
    const prompt = text(item)
    const marker = markerPattern.exec(prompt)?.[0]
    if (marker) {
      return { marker, prompt, tail: messages.slice(index + 1) }
    }
  }
  return null
}

function field(prompt, key) {
  const prefix = new RegExp(`\\b${key} ("[^"\\n]+")`).exec(prompt)?.[1]
  return prefix ? JSON.parse(prefix) : null
}

function operations(turn) {
  if (!turn || /Reply with exactly.*without using tools/i.test(turn.prompt)) {
    return []
  }
  const p = turn.prompt
  if (p.includes('show_bot_import_plan')) {
    return [
      {
        name: 'show_bot_import_plan',
        args: {
          plan: {
            app: 'Disposable Source',
            name: 'Fixture Bot',
            items: [{ group: 'comes', what: 'Soul', to: 'Soul', why: 'Selected by the owner' }]
          }
        }
      }
    ]
  }
  const dispatch =
    /Call start_worker with worktree ("[^"\n]+"), agent (codex|claude), keepOpen (true|false), and the following spec verbatim\.\n([\s\S]+?)\nAfter start_worker returns/.exec(
      p
    )
  if (dispatch) {
    return [
      {
        name: 'start_worker',
        args: {
          worktree: JSON.parse(dispatch[1]),
          agent: dispatch[2],
          keepOpen: dispatch[3] === 'true',
          spec: dispatch[4]
        }
      }
    ]
  }
  if (p.includes('list_bots') && p.includes('list_bot_work')) {
    return [
      { name: 'list_bots', args: { allComputers: false } },
      { name: 'list_bot_work', args: {} }
    ]
  }
  const projectId = field(p, 'projectId')
  const workspaceId = field(p, 'for workspace')
  const name = field(p, 'display name to')
  if (!projectId) {
    return []
  }
  return [
    { name: 'get_runtime_details', args: {} },
    { name: 'list_workspaces', args: { projectId } },
    ...(p.includes('Call get_app_settings') ? [{ name: 'get_app_settings', args: {} }] : []),
    ...(workspaceId && name ? [{ name: 'rename_workspace', args: { workspaceId, name } }] : [])
  ]
}

export function findTool(tools, name, namespace) {
  for (const tool of tools ?? []) {
    if (tool.type === 'namespace' && Array.isArray(tool.tools)) {
      const match = findTool(tool.tools, name, tool.name)
      if (match) {
        return match
      }
    }
    if (tool.name && (tool.name === name || tool.name.endsWith(`__${name}`))) {
      return { name: tool.name, namespace }
    }
  }
  return null
}

export function decide(turn, tools, seen, searched = []) {
  const todo = operations(turn).find(
    ({ name }) => !seen.some((value) => value === name || value.endsWith(`__${name}`))
  )
  if (!todo) {
    return { text: turn?.marker ?? 'Orca MCP smoke fixture' }
  }
  if (todo.name === 'start_worker' && dispatched.has(turn.marker)) {
    return { text: turn.marker }
  }
  const tool = findTool(tools, todo.name)
  if (tool && todo.name === 'start_worker') {
    dispatched.add(turn.marker)
  }
  if (!tool && findTool(tools, 'ToolSearch') && !searched.includes(todo.name)) {
    return { name: 'ToolSearch', args: { query: `select:mcp__orca-control__${todo.name}` } }
  }
  return tool ? { ...tool, args: todo.args } : { text: `Fixture tool unavailable: ${todo.name}` }
}
