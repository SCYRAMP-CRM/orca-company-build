import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  constants,
  copyFile,
  rm,
  mkdir,
  lstat,
  readdir,
  realpath,
  readFile,
  writeFile,
  rename
} from 'node:fs/promises'
import { isAbsolute, join, resolve, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function ensure(condition, reason) {
  if (!condition) {
    throw new Error(reason)
  }
}

export async function canonical(location, directory = false) {
  ensure(
    typeof location === 'string' &&
      /^[A-Za-z]:[\\/]/.test(location) &&
      !location.slice(2).includes(':'),
    'invalid-local-path'
  )
  const file = resolve(location)
  const stat = await lstat(file)
  ensure(
    !stat.isSymbolicLink() &&
      (directory ? stat.isDirectory() : stat.isFile()) &&
      (await realpath(file)).toLowerCase() === file.toLowerCase(),
    'unsafe-path'
  )
  return file
}

export function inside(parent, file) {
  const path = relative(parent, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`)
}

export async function digest(file) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(file)) {
    hash.update(part)
  }
  return hash.digest('hex')
}

export async function inventory(root, skip = new Set()) {
  const files = {}
  const paths = []
  async function walk(folder, prefix) {
    const entries = await readdir(folder, { withFileTypes: true })
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const key = prefix + e.name
      if (skip.has(key)) {
        continue
      }
      ensure(
        !e.isSymbolicLink() && (e.isDirectory() || e.isFile()) && e.name !== '__proto__',
        'unsafe-tree'
      )
      const path = join(folder, e.name)
      if (e.isDirectory()) {
        files[`${key}/`] = null
        await walk(path, `${key}/`)
      } else {
        files[key] = null
        paths.push([key, path])
      }
    }
  }
  await walk(root, '')
  for (let index = 0; index < paths.length; index += 12) {
    await Promise.all(
      paths.slice(index, index + 12).map(async ([key, path]) => {
        files[key] = await digest(path)
      })
    )
  }
  return files
}

export async function verifyPayload(root, expected) {
  const actual = await inventory(root, new Set(['payload.json']))
  ensure(JSON.stringify(actual) === JSON.stringify(expected), 'host-payload-mismatch')
}

export async function verifySnapshot(root) {
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
  const data = await canonical(join(root, 'data'), true)
  ensure(
    JSON.stringify(await inventory(data)) === JSON.stringify(manifest.files),
    'backup-mismatch'
  )
  return manifest
}

export async function backup(profile, root, hostKey, source) {
  ensure(!inside(profile, root) && !inside(root, profile), 'backup-location')
  const name = randomUUID()
  const partial = join(root, `.partial-${name}`)
  const data = join(partial, 'data')
  await mkdir(partial)
  await mkdir(data)
  const excludes = new Set(['orcad.lock'])
  const files = await inventory(profile, excludes)
  for (const [key, value] of Object.entries(files)) {
    const dest = join(data, key)
    if (value === null) {
      await mkdir(dest)
      continue
    }
    await copyFile(await canonical(join(profile, key)), dest, constants.COPYFILE_EXCL)
  }
  const manifest = { version: 1, hostKey, source, files }
  await writeFile(join(partial, 'manifest.json'), JSON.stringify(manifest), {
    flag: 'wx',
    flush: true
  })
  await verifySnapshot(partial)
  ensure(
    JSON.stringify(await inventory(profile, excludes)) === JSON.stringify(files),
    'profile-changed'
  )
  for (const file of ['bot-items.sqlite', 'agent-session-domain.db', 'orchestration.db']) {
    if (!files[file]) {
      continue
    }
    const scratch = join(partial, file)
    for (const suffix of ['', '-wal', '-shm']) {
      if (files[file + suffix]) {
        await copyFile(join(data, file + suffix), scratch + suffix, constants.COPYFILE_EXCL)
      }
    }
    const db = new DatabaseSync(scratch, { readOnly: true })
    try {
      ensure(db.prepare('PRAGMA quick_check').get().quick_check === 'ok', 'database-check')
    } finally {
      db.close()
      for (const suffix of ['', '-wal', '-shm']) {
        await rm(scratch + suffix, { force: true })
      }
    }
  }
  await verifySnapshot(partial)
  const committed = join(root, name)
  await rename(partial, committed)
  await verifySnapshot(committed)
  return name
}
