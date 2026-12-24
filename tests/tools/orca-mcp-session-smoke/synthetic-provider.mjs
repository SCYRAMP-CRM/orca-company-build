import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { decide, findTool, fromMessages } from './synthetic-turn.mjs'

const port = Number(process.argv[2])
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Provide a loopback port')
}
const prior = new Map()
const commandId = () => randomUUID().replaceAll('-', '')

function stream(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
}

function claude(res, request) {
  const turn = fromMessages(request.messages ?? [])
  const seen = (turn?.tail ?? []).flatMap((msg) =>
    msg.role === 'assistant' && Array.isArray(msg.content)
      ? msg.content.filter((part) => part.type === 'tool_use').map((part) => part.name)
      : []
  )
  const searched = (turn?.tail ?? []).flatMap((msg) =>
    msg.role === 'assistant' && Array.isArray(msg.content)
      ? msg.content.flatMap((part) =>
          part.type === 'tool_use' && part.name === 'ToolSearch'
            ? [part.input?.query?.split('__').at(-1)]
            : []
        )
      : []
  )
  const next = decide(turn, request.tools, seen, searched)
  const id = `msg_${commandId()}`
  const tool = 'name' in next
  const stop = tool ? 'tool_use' : 'end_turn'
  const model = request.model ?? 'claude-sonnet-4-6'
  if (!request.stream) {
    const content = tool
      ? [{ type: 'tool_use', id: `toolu_${commandId()}`, name: next.name, input: next.args }]
      : [{ type: 'text', text: next.text }]
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id,
        type: 'message',
        role: 'assistant',
        content,
        model,
        stop_reason: stop,
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 3 }
      })
    )
    return
  }
  const emit = stream(res)
  emit('message_start', {
    message: {
      id,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 12, output_tokens: 0 }
    }
  })
  emit('content_block_start', {
    index: 0,
    content_block: tool
      ? { type: 'tool_use', id: `toolu_${commandId()}`, name: next.name, input: {} }
      : { type: 'text', text: '' }
  })
  emit('content_block_delta', {
    index: 0,
    delta: tool
      ? { type: 'input_json_delta', partial_json: JSON.stringify(next.args) }
      : { type: 'text_delta', text: next.text }
  })
  emit('content_block_stop', { index: 0 })
  emit('message_delta', {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 3 }
  })
  emit('message_stop', {})
  res.end()
}

function codex(res, request) {
  const input = Array.isArray(request.input) ? request.input : []
  const earlier = prior.get(request.previous_response_id)
  const turn = fromMessages(input) ?? earlier?.turn
  const seen = [
    ...(earlier?.seen ?? []),
    ...(turn?.tail ?? []).filter((item) => item.type === 'function_call').map((item) => item.name)
  ]
  const next = decide(turn, request.tools, seen)
  const id = `resp_${commandId()}`
  const tool = 'name' in next
  const response = {
    id,
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress',
    model: request.model ?? 'gpt-5.2',
    output: [],
    error: null,
    parallel_tool_calls: false,
    tool_choice: 'auto',
    tools: [],
    usage: null
  }
  const emit = stream(res)
  emit('response.created', { response })
  let item
  if (tool) {
    item = {
      id: `fc_${commandId()}`,
      call_id: `call_${commandId()}`,
      type: 'function_call',
      status: 'in_progress',
      name: next.name,
      ...(next.namespace ? { namespace: next.namespace } : {}),
      arguments: ''
    }
    emit('response.output_item.added', { output_index: 0, item })
    item = { ...item, arguments: JSON.stringify(next.args), status: 'completed' }
    emit('response.function_call_arguments.delta', {
      output_index: 0,
      item_id: item.id,
      delta: item.arguments
    })
    emit('response.function_call_arguments.done', {
      output_index: 0,
      item_id: item.id,
      arguments: item.arguments
    })
  } else {
    item = {
      id: `msg_${commandId()}`,
      type: 'message',
      role: 'assistant',
      status: 'in_progress',
      content: []
    }
    emit('response.output_item.added', { output_index: 0, item })
    emit('response.content_part.added', {
      output_index: 0,
      item_id: item.id,
      content_index: 0,
      part: { type: 'output_text', text: '', annotations: [] }
    })
    emit('response.output_text.delta', {
      output_index: 0,
      item_id: item.id,
      content_index: 0,
      delta: next.text
    })
    emit('response.output_text.done', {
      output_index: 0,
      item_id: item.id,
      content_index: 0,
      text: next.text
    })
    item = {
      ...item,
      status: 'completed',
      content: [{ type: 'output_text', text: next.text, annotations: [] }]
    }
  }
  prior.set(id, { turn, seen: tool ? [...seen, next.name] : [] })
  emit('response.output_item.done', { output_index: 0, item })
  emit('response.completed', {
    response: {
      ...response,
      status: 'completed',
      output: [item],
      usage: {
        input_tokens: 12,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens: 3,
        output_tokens_details: { reasoning_tokens: 0 },
        total_tokens: 15
      }
    }
  })
  res.end()
}

const captures = { codex: 0, claude: 0, denied: 0 }
createServer(async (req, res) => {
  try {
    const isCodex = req.url?.startsWith('/codex/v1/')
    const isClaude = req.url?.startsWith('/claude/v1/')
    const codexAuth = req.headers.authorization === 'Bearer orca-smoke-codex'
    const claudeAuth =
      req.headers['x-api-key'] === 'orca-smoke-claude' ||
      req.headers.authorization === 'Bearer orca-smoke-claude'
    const auth = isCodex ? codexAuth : isClaude && claudeAuth
    if (!auth) {
      captures.denied += 1
      res
        .writeHead(401, { 'content-type': 'application/json' })
        .end('{"error":{"message":"Missing fixture credential"}}')
      return
    }
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"object":"list","data":[]}')
      return
    }
    let raw = ''
    for await (const chunk of req) {
      raw += chunk.toString()
      if (raw.length > 2_000_000) {
        throw new Error('Fixture request exceeded its size limit')
      }
    }
    const request = JSON.parse(raw)
    if (req.url?.includes('count_tokens')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":12}')
      return
    }
    const provider = isCodex ? 'codex' : 'claude'
    captures[provider] += 1
    console.log(
      JSON.stringify({
        provider,
        request: captures[provider],
        tools: request.tools?.length ?? 0,
        toolSearch: Boolean(findTool(request.tools, 'ToolSearch')),
        seesBotTool: Boolean(findTool(request.tools, 'list_bots'))
      })
    )
    if (isCodex) {
      codex(res, request)
    } else {
      claude(res, request)
    }
  } catch {
    if (!res.headersSent) {
      res.writeHead(400)
    }
    res.end()
  }
}).listen(port, '127.0.0.1', () => console.log(JSON.stringify({ listening: port })))
