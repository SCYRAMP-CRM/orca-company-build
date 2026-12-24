import { readFile, readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { sha256Hex } from './mobile-web-bundle-manifest.mjs'

const mobileDir = fileURLToPath(new URL('../../../../mobile', import.meta.url))

async function readCatalogBytes(path) {
  return Buffer.from(JSON.stringify(JSON.parse(await readFile(path, 'utf8'))), 'utf8')
}

const localeCatalogDir = join(mobileDir, 'src', 'i18n', 'locales')

// Keep full translations in each lazy page chunk. Only the selected language is inflated,
// and the host still serves the same plain JSON to shells that load catalogs separately.
export const compressedLocaleCatalogPlugin = {
  name: 'orca-compressed-locale-catalog',
  setup(build) {
    build.onLoad({ filter: /[\\/]i18n[\\/]locales[\\/][^\\/]+\.json$/ }, async ({ path }) => {
      if (dirname(path) !== localeCatalogDir || basename(path) === 'en.json') {
        return
      }
      const json = await readCatalogBytes(path)
      const data = gzipSync(json, { level: 9 }).toString('base64')
      return {
        loader: 'js',
        resolveDir: mobileDir,
        contents: `
          import { gunzipSync, strFromU8 } from 'fflate'
          import { decodeBase64Bytes } from './src/transport/encryption/base64-byte-codec'
          const bytes = decodeBase64Bytes('${data}')
          export default JSON.parse(strFromU8(gunzipSync(bytes)))
        `
      }
    })
  }
}

// The same catalogs as JSON for the host to serve one at a time, to shells that skip the chunks;
// English is the page's inline fallback, so it has none.
export async function readLocaleCatalogs(directory = localeCatalogDir) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith('.json') && name !== 'en.json')
    .sort()
  return Promise.all(
    names.map(async (name) => {
      // Minify: the host sends and the phone keeps the parsed object, not the source layout.
      const bytes = await readCatalogBytes(join(directory, name))
      const sha256 = sha256Hex(bytes)
      return {
        locale: name.slice(0, -'.json'.length),
        bytes,
        path: `catalogs/${sha256}.json`,
        sha256,
        byteLength: bytes.byteLength
      }
    })
  )
}
