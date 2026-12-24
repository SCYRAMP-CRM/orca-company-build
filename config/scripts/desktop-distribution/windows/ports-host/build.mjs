import { cp, mkdir, readFile, realpath, writeFile, copyFile } from 'node:fs/promises'
import { join, dirname, resolve, basename } from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import { ensure, inventory, digest } from './backup.mjs'

const root = resolve(import.meta.dirname, '../../../../..')
const src = join(root, 'src')
const target = join(root, 'out', 'ports-host')
const require = createRequire(join(root, 'package.json'))
const source = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: root,
  encoding: 'utf8',
  windowsHide: true
}).trim()
const electronDir = dirname(require.resolve('electron/package.json'))
const dist = join(electronDir, 'dist')
ensure(process.platform === 'win32' && process.arch === 'x64', 'Windows x64 only')
ensure(
  (await readFile(join(dist, 'version'), 'utf8')).trim() === '45.6.1',
  'unexpected-electron-version'
)
const hash = await digest(join(dist, 'electron.exe'))
ensure(
  hash === '31ad458e4d8d04164652574f4cbf9cf05e3e661975110e58585bbdcd1b035f32',
  'unverified-electron'
)
await mkdir(target)
for (const name of ['host.cjs', 'supervisor.mjs', 'ingress.mjs', 'backup.mjs']) {
  await copyFile(join(import.meta.dirname, name), join(target, name))
}
await writeFile(
  join(target, 'package.json'),
  JSON.stringify({
    name: 'orca',
    version: require('./package.json').version,
    main: 'host.cjs',
    private: true
  })
)
await cp(join(root, 'out', 'main'), join(target, 'main'), {
  recursive: true,
  filter: (name) => !name.endsWith('.map')
})
const bundled = new Set()
async function external(name, from, install = target, ancestors = []) {
  const lookup = createRequire(join(from, 'package.json'))
  const parent = lookup.resolve
    .paths(name)
    ?.find((dir) => require('node:fs').existsSync(join(dir, name, 'package.json')))
  ensure(parent, `Missing ${name}`)
  const folder = await realpath(join(parent, name))
  const meta = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'))
  const key = `${name}@${meta.version}`
  if (ancestors.includes(key)) {
    return
  }
  bundled.add(key)
  const dest = join(install, 'node_modules', name)
  const skip = new Set([
    'node_modules',
    '.git',
    '.bin',
    'test',
    'tests',
    'scripts',
    '__tests__',
    'examples',
    'fixtures',
    'bench',
    'benchmark',
    'benchmarks',
    'docs',
    'src',
    'third_party',
    'deps',
    'typings',
    'typescript',
    'prebuilds'
  ])
  await cp(folder, dest, {
    recursive: true,
    filter: (file) =>
      file === folder ||
      (!skip.has(basename(file)) &&
        !/\.(?:map|ts|tsx|gyp|mdx|log|pdb)$/.test(file) &&
        !basename(file).startsWith('.'))
  })
  for (const dep of Object.keys(meta.dependencies ?? {})) {
    if (dep !== 'node-addon-api') {
      await external(dep, folder, dest, [...ancestors, key])
    }
  }
}
for (const name of [
  '@orca/process-host',
  '@orca/windows-registry',
  '@orca/windows-security',
  '@orca/windows-notifications',
  '@parcel/watcher',
  '@parcel/watcher-win32-x64',
  'i18next',
  'jsonc-parser',
  'node-pty',
  'ssh2',
  'tweetnacl',
  'ws',
  '@anthropic-ai/claude-agent-sdk'
]) {
  await external(
    name,
    name === '@parcel/watcher-win32-x64' ? dirname(require.resolve('@parcel/watcher')) : root
  )
}
await copyFile(
  join(root, 'native/windows-security/build/Release/orca_windows_security.node'),
  join(target, 'orca_windows_security.node')
)
await build({
  stdin: {
    contents: [
      "export { RuntimeClient } from './cli/runtime/client'",
      "export { acquireOrcadInstanceLock } from './main/orcad/instance-lock/orcad-instance-lock'",
      "export { readProfileRuntimePublicKey } from './shared/remote-runtime/host-store/runtime-e2ee-keypair-file'",
      "export { findPrivateDaclViolation } from './shared/secure-storage/windows-secure-dacl'"
    ].join('\n'),
    resolveDir: src,
    loader: 'ts'
  },
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  outfile: join(target, 'runtime.cjs'),
  external: ['electron', '@orca/*', 'ws', 'ssh2', 'node-pty'],
  minify: true
})
const manifest = {
  version: 1,
  source,
  dependencies: [...bundled].sort(),
  node: await digest(process.execPath),
  electron: await inventory(dist),
  files: await inventory(target),
  web: await inventory(join(root, 'out/web'))
}
const file = join(target, 'payload.json')
await writeFile(file, `${JSON.stringify(manifest)}\n`)
console.log('Windows preview host', source, await digest(file), Object.keys(manifest.files).length)
