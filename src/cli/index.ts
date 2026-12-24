#!/usr/bin/env node
import './runtime/app-launch/packaged-cli-interpreter'

// The SSH bridge runs here, but ORCA_CLI_CWD carries the remote caller's directory.
function resolveInvocationCwd(): string {
  const override = process.env.ORCA_CLI_CWD
  return typeof override === 'string' && override.length > 0 ? override : process.cwd()
}

function isMcpEntrypoint(argv: readonly string[]): boolean {
  return (
    argv[0] === 'mcp' &&
    (argv[1] === 'stdio-bridge' || (argv[1] === 'control' && argv.length === 2))
  )
}

export async function main(
  argv = process.argv.slice(2),
  cwd = resolveInvocationCwd(),
  configureExecutable?: (commandPath: readonly string[]) => void
): Promise<void> {
  if (isMcpEntrypoint(argv) && argv[1] === 'control') {
    const { runOrcaControlMcp } = await import('./mcp/orca-control/server.js')
    await runOrcaControlMcp()
    return
  }
  if (argv[0] === 'mcp' && argv[1] === 'stdio-bridge') {
    const { runMcpStdioBridge } = await import('./mcp/mcp-stdio-bridge.js')
    await runMcpStdioBridge(argv.slice(2), cwd)
    return
  }
  const { runCliMain } = await import('./cli-main.js')
  await runCliMain(argv, cwd, configureExecutable)
}

export async function runCliEntrypoint(
  argv = process.argv.slice(2),
  cwd = resolveInvocationCwd()
): Promise<void> {
  if (isMcpEntrypoint(argv)) {
    await main(argv, cwd)
    return
  }
  const { runCliExecutable } = await import('./cli-main.js')
  await runCliExecutable(argv, cwd)
}

if (require.main === module) {
  void runCliEntrypoint()
}
