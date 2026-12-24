import { spawnProcess } from '@orca/process-host'
import { mkdir } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'

export type EngramCall = (
  tool: 'mem_search' | 'mem_get_observation' | 'mem_session_start' | 'mem_save' | 'mem_delete',
  args: Record<string, unknown>
) => Promise<Record<string, unknown>>
function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && !!x && !Array.isArray(x)
}
const queues = new Map<string, Promise<void>>()
const failed = (): Error => new Error('Local Engram did not complete the request.')

// Stdio only. A client can never supply a path, project, executable, environment, or tool name.
export async function withEngram<T>(
  bin: string,
  dir: string,
  work: (call: EngramCall) => Promise<T>
): Promise<T> {
  if (!isAbsolute(bin) || !isAbsolute(dir)) {
    throw failed()
  }
  return runKeyedSerializedOperation(queues, dir, async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const child = spawnProcess({
      program: bin,
      args: ['mcp', '--project', 'orca'],
      cwd: dir,
      stdio: 'pipe',
      env: {
        ...(process.platform === 'win32'
          ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
          : {}),
        HOME: dir,
        USERPROFILE: dir,
        LOCALAPPDATA: dir,
        APPDATA: dir,
        ENGRAM_DATA_DIR: dir,
        ENGRAM_NO_UPDATE_CHECK: '1',
        ENGRAM_CLOUD_AUTOSYNC: '0'
      }
    })
    let seq = 0
    let stopped = false
    let buffer = ''
    let pending:
      | { id: number; accept: (value: unknown) => void; reject: (err: Error) => void }
      | undefined
    const stop = (): void => {
      stopped = true
      pending?.reject(failed())
      pending = undefined
    }
    child.on('error', stop)
    child.once('close', stop)
    child.stderr.on('error', stop)
    child.stderr.resume()
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > 1024 * 1024) {
        stop()
        return
      }
      let end: number
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (!line.trim()) {
          continue
        }
        try {
          const msg = JSON.parse(line)
          if (!pending || msg.id !== pending.id) {
            continue
          }
          if (msg.error || msg.result?.isError) {
            stop()
            return
          }
          pending.accept(msg.result)
          pending = undefined
        } catch {
          stop()
          return
        }
      }
    })
    const request = (method: string, params: unknown): Promise<unknown> =>
      new Promise((accept, reject) => {
        if (stopped || pending) {
          reject(failed())
          return
        }
        const id = ++seq
        pending = { accept, reject, id }
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
      })
    const timeout = setTimeout(() => {
      stop()
      child.kill()
    }, 5000)
    try {
      await request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'orca', version: '1' }
      })
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}\n')
      return await work(async (name, args) => {
        const result = await request('tools/call', { name, arguments: args })
        if (
          !result ||
          typeof result !== 'object' ||
          !('content' in result) ||
          !Array.isArray(result.content)
        ) {
          throw failed()
        }
        const text: unknown = result.content[0]?.text
        if (typeof text !== 'string' || !text) {
          throw failed()
        }
        if (name === 'mem_delete' && text === `Memory #${String(args.id)} soft-deleted`) {
          return { removed: true }
        }
        const parsed: unknown = JSON.parse(text)
        if (!isRecord(parsed)) {
          throw failed()
        }
        return parsed
      })
    } finally {
      clearTimeout(timeout)
      stop()
      child.stdin.end()
      if (child.exitCode === null && child.pid) {
        const grace = setTimeout(() => child.kill(), 800)
        grace.unref()
        child.once('close', () => clearTimeout(grace))
      }
    }
  })
}
