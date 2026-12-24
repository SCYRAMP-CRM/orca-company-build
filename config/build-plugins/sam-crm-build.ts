import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'

export function samCrmBuild(): Plugin {
  let id: string | undefined
  return {
    name: 'orca-dev-sam-crm',
    buildStart() {
      id = undefined
      const config = resolve('.tmp/sam-crm-build.json')
      this.addWatchFile(config)
      if (!existsSync(config)) {
        return
      }
      const prepared = JSON.parse(readFileSync(config, 'utf8'))
      if (
        !/^[0-9a-f]{24}$/.test(prepared.id) ||
        typeof prepared.runtimeDir !== 'string' ||
        !existsSync(join(prepared.runtimeDir, prepared.id, 'server.js'))
      ) {
        this.error('Rebuild the SamCRM package before building the Dev web client.')
      }
      id = prepared.id
      this.emitFile({
        type: 'asset',
        fileName: 'assets/sam-crm.json',
        source: JSON.stringify({ id })
      })
    },
    transformIndexHtml() {
      return id
        ? [{ tag: 'meta', attrs: { name: 'orca-sam-crm', content: 'dev' }, injectTo: 'head' }]
        : []
    }
  }
}
