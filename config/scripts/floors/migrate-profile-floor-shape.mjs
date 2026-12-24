#!/usr/bin/env node
// Rewrites an exported Orca profile document between the Project spelling every released build reads and
// the Floor spelling. Works on a copy by default; --in-place keeps a backup next to the file first.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { build } from 'esbuild'

// Why: the shape code is TypeScript shared with the app, so the script bundles it rather than keeping a copy.
const bundled = await build({
  entryPoints: [resolve(import.meta.dirname, '../../../src/shared/floor/floor-profile-shape.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent'
})
const shapeSource = bundled.outputFiles[0].text
const { profileUsesFloorShape, toFloorProfileShape, toLegacyProfileShape } = await import(
  `data:text/javascript;base64,${Buffer.from(shapeSource).toString('base64')}`
)

function parseArgs(argv) {
  const args = { to: null, in: null, out: null, inPlace: false, check: false }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    if (flag === '--in') {
      args.in = argv[++i]
    } else if (flag === '--out') {
      args.out = argv[++i]
    } else if (flag === '--to') {
      args.to = argv[++i]
    } else if (flag === '--in-place') {
      args.inPlace = true
    } else if (flag === '--check') {
      args.check = true
    } else {
      throw new Error(`Unknown flag ${flag}`)
    }
  }
  if (!args.in || (args.to !== 'floor' && args.to !== 'legacy')) {
    throw new Error(
      'Usage: --in <profile.json> --to floor|legacy [--out <file> | --in-place] [--check]'
    )
  }
  return args
}

function counts(profile) {
  const size = (value) => (Array.isArray(value) ? value.length : 0)
  return {
    floors: size(profile.floors ?? profile.projects),
    floorHostSetups: size(profile.floorHostSetups ?? profile.projectHostSetups),
    floorGroups: size(profile.floorGroups ?? profile.projectGroups),
    repos: size(profile.repos),
    bots: size(profile.bots),
    automations: size(profile.automations)
  }
}

export function migrateProfileText(text, to) {
  const profile = JSON.parse(text)
  const before = counts(profile)
  const next = to === 'floor' ? toFloorProfileShape(profile) : toLegacyProfileShape(profile)
  const after = counts(next)
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error(`Record counts changed: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`)
  }
  const unchanged = profileUsesFloorShape(profile) === (to === 'floor')
  const indent = /^\{\r?\n( +)"/.exec(text)?.[1]?.length ?? 2
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const trailing = /\r?\n$/.test(text) ? eol : ''
  const out = JSON.stringify(next, null, indent).replace(/\n/g, eol) + trailing
  return { out, counts: after, unchanged }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  const text = readFileSync(args.in, 'utf8')
  const result = migrateProfileText(text, args.to)
  process.stdout.write(
    `${JSON.stringify({ to: args.to, alreadyInThatSpelling: result.unchanged, counts: result.counts })}\n`
  )
  if (args.check) {
    process.exit(0)
  }
  if (args.inPlace) {
    const backup = `${args.in}.pre-${args.to}.bak`
    if (existsSync(backup)) {
      throw new Error(`Backup ${backup} already exists; refusing to overwrite it`)
    }
    copyFileSync(args.in, backup)
    writeFileSync(args.in, result.out)
  } else if (args.out) {
    writeFileSync(args.out, result.out)
  } else {
    throw new Error('Give --out <file>, --in-place or --check')
  }
}
