// Stage Orca's MCP server and its tool list in `out/mcp`, beside the server slot.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { runProcessSync } from '@orca/process-host'
import { describeProcessFailure } from '../../tool-invocation/process-failure-message.mjs'
import {
  ORCAD_BUNDLE_PLUGINS,
  ORCAD_COMMONJS_MODULE_OPTIONS,
  ORCAD_EXTERNAL_MODULES,
  ORCAD_SERVER_BUILD_TARGET
} from './orcad-entry-build.mjs'

const root = join(import.meta.dirname, '../../..', '..')
const source = join(root, 'src/cli/mcp')

// Everything the CLI finds relative to its own file (version, native add-ons, plugin files) is
// found the same way: the server reads its location as the CLI bundle's.
const AS_CLI_BUNDLE =
  "__filename = require('node:path').join(__dirname, '..', 'orcad', 'out', 'cli', 'index.js'); " +
  "__dirname = require('node:path').dirname(__filename); process.argv[1] = __filename;"

function bundle(entry, outfile, banner) {
  return build({
    ...ORCAD_COMMONJS_MODULE_OPTIONS,
    ...(banner ? { banner: { js: `${banner}\n${ORCAD_COMMONJS_MODULE_OPTIONS.banner.js}` } } : {}),
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    target: ORCAD_SERVER_BUILD_TARGET,
    format: 'cjs',
    outfile,
    external: ORCAD_EXTERNAL_MODULES,
    plugins: ORCAD_BUNDLE_PLUGINS,
    minify: true,
    sourcemap: false,
    logLevel: 'error'
  })
}

export async function stageOrcadMcpServer(serverSlot) {
  const out = resolve(serverSlot, '..', 'mcp')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  await bundle(
    join(source, 'orca-control/standalone-server.ts'),
    join(out, 'orca-control-server.js'),
    AS_CLI_BUNDLE
  )
  const listing = join(out, 'catalog-listing.cjs')
  await bundle(join(source, 'orca-control/catalog-listing.ts'), listing)
  const listed = runProcessSync({ program: process.execPath, args: [listing], timeoutMs: 60_000 })
  rmSync(listing, { force: true })
  if (listed.code !== 0 || listed.timedOut || listed.outputTruncated) {
    throw new Error(`[build-orcad] the MCP tool list failed.\n${describeProcessFailure(listed)}`)
  }
  writeFileSync(join(out, 'orca-control-tools.json'), listed.stdout)
  copyFileSync(join(source, 'README.md'), join(out, 'README.md'))
}
