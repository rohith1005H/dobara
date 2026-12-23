import { readdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { brotliCompress } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import { mockApi } from './mock/server.ts'

// The physics package carries its WebAssembly as text inside the script. swarm/begin.ts loads the same file from the same package on
// its own instead: half the download, compiled while it arrives.
const bareRapier = (): Plugin => ({
  name: 'bare-rapier',
  transform(code, id) {
    if (!id.includes('rapier3d-simd-compat/rapier.mjs')) return
    const out = code.replace(/\w+\.toByteArray\("[\w+/=]{100000,}"\)\.buffer/, 'self.rapier')
    if (out === code) throw new Error('rapier.mjs has changed: look at bareRapier in vite.config.ts')
    return { code: out, map: null }
  },
})

// Packed once here, as small as it gets, instead of by the server for every visitor.
const brotli = (): Plugin => ({
  name: 'brotli',
  apply: 'build',
  async writeBundle({ dir }) {
    const files = (await readdir(dir + '/assets')).filter((f) => /\.(js|css|wasm|bin)$/.test(f)).map((f) => `${dir}/assets/${f}`)
    await Promise.all(files.map(async (f) => writeFile(f + '.br', await promisify(brotliCompress)(await readFile(f)))))      // quality 11 is the default
  },
})

// `npm run dev` proxies /api to the backend on :3000.
// `npm run dev:mock` answers /api from mock/server.ts instead. The mock only runs
// inside the dev server (Node), so it can never end up in the production bundle.
export default defineConfig({
  plugins: [bareRapier(), brotli(), ...(process.env.MOCK ? [mockApi()] : [])],
  worker: { plugins: () => [bareRapier()] },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-simd-compat'] },
  server: {
    proxy: process.env.MOCK ? undefined : { '/api': 'http://localhost:3000' },
  },
})
