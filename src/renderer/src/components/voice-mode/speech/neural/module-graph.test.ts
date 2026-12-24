import { describe, expect, it } from 'vitest'
import { buildModuleGraph, joinModulePath, NOT_PINNED_MODULE } from './module-graph'

describe('module graph', () => {
  it('resolves relative paths inside the package', () => {
    expect(joinModulePath('gpu/codec.js', './kernels.js')).toBe('gpu/kernels.js')
    expect(joinModulePath('gpu/engine.js', '../fetch.js')).toBe('fetch.js')
    expect(joinModulePath('worker.js', './wasm/phonon_tts.js')).toBe('wasm/phonon_tts.js')
  })

  it('points every import at the blob of the verified file, and nothing else', () => {
    const sources = new Map([
      [
        'index.js',
        [
          "import { a } from './a.js';",
          "export { b } from './gpu/b.js';",
          "/** @param {import('./index.js').Options} options */",
          "const worker = new URL('./worker.js', import.meta.url);",
          "const later = () => import('./wasm-threads/x.js');",
          "const url = 'https://cdn.example/x.js'; // from './a.js'"
        ].join('\n')
      ],
      ['a.js', "import './side.js'; export const a = 1"],
      ['side.js', 'globalThis.side = true'],
      ['gpu/b.js', "import { a } from '../a.js'; export const b = a"],
      ['worker.js', "const wasm = new URL('./wasm/w.wasm', import.meta.url)"]
    ])
    const made: string[] = []
    const urls = buildModuleGraph(sources, new Map([['wasm/w.wasm', 'blob:wasm']]), (code) => {
      made.push(code)
      return `blob:${made.length}`
    })
    expect([...urls.keys()].sort()).toEqual([
      'a.js',
      'gpu/b.js',
      'index.js',
      'side.js',
      'worker.js'
    ])
    expect(made.find((code) => code.includes('export const a'))).toContain(
      `import '${urls.get('side.js')}'`
    )
    const indexCode = made.find((code) => code.includes('const later')) ?? ''
    expect(indexCode).toContain(`from '${urls.get('a.js')}'`)
    expect(indexCode).toContain(`from '${urls.get('gpu/b.js')}'`)
    expect(indexCode).toContain(`const worker = "${urls.get('worker.js')}"`)
    expect(indexCode).toContain(`import('${NOT_PINNED_MODULE}')`)
    // Comments and other strings are left exactly as they were.
    expect(indexCode).toContain("@param {import('./index.js').Options}")
    expect(indexCode).toContain("const url = 'https://cdn.example/x.js'; // from './a.js'")
    expect(made.find((code) => code.includes('wasm ='))).toContain('const wasm = "blob:wasm"')
  })

  it('refuses an import cycle', () => {
    const sources = new Map([
      ['a.js', "import './b.js'"],
      ['b.js', "import { a } from './a.js'"]
    ])
    expect(() => buildModuleGraph(sources, new Map(), () => 'blob:x')).toThrow('import cycle')
  })
})
