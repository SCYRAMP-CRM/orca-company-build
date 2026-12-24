import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../../runtime/client'
import { bridgedCommandSpecs, commandKey } from './command-bridge-catalog'
import { registerCommandBridgeTools } from './command-bridge-tools'
import { captureCommandOutput } from './command-output-capture'
import { COMMAND_TOOLS, commandArgv } from './command-tools'

async function bridge(call: RuntimeClient['call']) {
  const server = new McpServer({ name: 'bridge-test', version: '1.0.0' })
  registerCommandBridgeTools(server, { call, isRemote: false } as unknown as RuntimeClient)
  const client = new Client({ name: 'bridge-test', version: '1.0.0' })
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  await client.connect(clientSide)
  return async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })
    const text = (result.content as { text: string }[])[0]!.text
    return { isError: result.isError === true, value: JSON.parse(text) }
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CLI command bridge', () => {
  it('keeps credential, lifecycle and never-ending commands out', () => {
    const keys = new Set(bridgedCommandSpecs().map(commandKey))
    for (const key of ['diagnostics memory', 'webhooks list', 'plugin list', 'bot tools']) {
      expect(keys.has(key), key).toBe(true)
    }
    for (const key of ['plugin dev watch', 'bot tools add', 'bot tools connect', 'serve', 'pair']) {
      expect(keys.has(key), key).toBe(false)
    }
  })

  it('finds a command with its usage', async () => {
    const tool = await bridge(vi.fn() as unknown as RuntimeClient['call'])
    const found = await tool('find_orca_commands', { query: 'diagnostics memory' })
    expect(found.value.commands[0]).toMatchObject({ command: 'diagnostics memory' })
    expect(found.value.commands[0].usage).toContain('diagnostics memory')
  })

  it('runs the CLI handler and returns its result without writing to stdout', async () => {
    const call = vi.fn(async () => ({
      id: '1',
      ok: true,
      result: { samples: [] },
      _meta: { runtimeId: 'runtime-a' }
    }))
    const written = vi.spyOn(process.stdout, 'write')
    const tool = await bridge(call as unknown as RuntimeClient['call'])
    const answer = await tool('run_orca_command', { argv: ['diagnostics', 'memory'] })
    expect(answer).toEqual({ isError: false, value: { samples: [] } })
    expect(call).toHaveBeenCalledWith('diagnostics.memory')
    expect(written).not.toHaveBeenCalled()
  })

  it.each([
    ['a command with a typed tool', ['worktree', 'list']],
    ['another computer', ['webhooks', 'list', '--environment', 'laptop']],
    ['an unknown flag', ['webhooks', 'list', '--nope']]
  ])('refuses %s without calling the runtime', async (_label, argv) => {
    const call = vi.fn()
    const tool = await bridge(call as unknown as RuntimeClient['call'])
    const answer = await tool('run_orca_command', { argv })
    expect(answer.isError).toBe(true)
    expect(call).not.toHaveBeenCalled()
  })

  it('reports a handler that fails through the exit code, and restores it', async () => {
    const before = process.exitCode
    await expect(
      captureCommandOutput(async () => {
        console.log('partial')
        process.exitCode = 3
      })
    ).resolves.toEqual({ output: 'partial\n', failed: true })
    expect(process.exitCode).toBe(before)
  })
})

describe('typed command tools', () => {
  it('name only commands the bridge runs, with flags their specs allow', () => {
    const bridged = new Map(bridgedCommandSpecs().map((spec) => [commandKey(spec), spec]))
    for (const entry of COMMAND_TOOLS) {
      const spec = bridged.get(entry.command)
      expect(spec, entry.command).toBeDefined()
      for (const param of Object.keys(entry.params ?? {})) {
        const [flag] = commandArgv(entry, { [param]: 'x' }).slice(-1)
        const name = flag!.slice(2).split('=')[0]
        expect(spec!.allowedFlags, `${entry.tool} --${name}`).toContain(name)
      }
    }
  })

  it('keeps a value that starts with dashes as a value', () => {
    const entry = COMMAND_TOOLS.find((tool) => tool.tool === 'open_file')!
    expect(commandArgv(entry, { path: '--notes.md', focus: false })).toEqual([
      'file',
      'open',
      '--path=--notes.md'
    ])
  })
})
