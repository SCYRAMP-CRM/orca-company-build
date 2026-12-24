// A CLI handler prints its answer. Inside an MCP server stdout carries the protocol, so what one
// call's handler writes is collected for that call and never reaches the stream.
import { AsyncLocalStorage } from 'node:async_hooks'
import { format } from 'node:util'

const captured = new AsyncLocalStorage<string[]>()
let installed = false

function install(): void {
  if (installed) {
    return
  }
  installed = true
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      const output = captured.getStore()
      if (output) {
        output.push(`${format(...args)}\n`)
        return
      }
      original(...args)
    }
  }
  const write = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    const output = captured.getStore()
    if (!output) {
      return (write as (...args: unknown[]) => boolean)(chunk, ...rest)
    }
    output.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString())
    const done = rest.find((arg) => typeof arg === 'function') as (() => void) | undefined
    done?.()
    return true
  }) as typeof process.stdout.write
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Runs one handler at a time: `process.exitCode`, how a handler reports failure, is process-wide.
 */
export function captureCommandOutput(
  run: () => Promise<void>
): Promise<{ output: string; failed: boolean }> {
  install()
  const next = queue.then(async () => {
    const output: string[] = []
    const before = process.exitCode
    process.exitCode = undefined
    try {
      await captured.run(output, run)
      return { output: output.join(''), failed: Boolean(process.exitCode) }
    } finally {
      process.exitCode = before
    }
  })
  queue = next.catch(() => {})
  return next
}
