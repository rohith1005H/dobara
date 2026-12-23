import { readdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { brotliCompress } from 'node:zlib'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer, defineConfig, type Plugin } from 'vite'
import { mockApi } from './mock/server.ts'
import { chip } from './src/swarm/chip.ts'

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

// door.html: the page with the sign-in form already in it, just as React draws it first, and its styles. The server sends it to whoever is
// signed out, so the form is there before any script is; then main.tsx takes it over.
const door = (): Plugin => ({
  name: 'door',
  apply: 'build',
  generateBundle: {
    order: 'post',
    async handler(_, files) {
      const text = (name: string) => { const f = files[name]; if (f?.type !== 'asset') throw new Error('not built: ' + name); return String(f.source) }
      const vite = await createServer({ configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } })
      Object.assign(globalThis, { matchMedia: () => ({ matches: true }), addEventListener() {}, document: { addEventListener() {} }, location: { search: '' } })      // what our code asks of a browser as it loads
      const { Login } = await vite.ssrLoadModule('/src/Login.tsx')
      await vite.close()
      const [, title, form] = renderToString(createElement(Login, { next: '/' })).match(/^(<title>.*?<\/title>)(<main.*)$/)!
      const boxes = Object.keys(files).filter((f) => /\/(theatre-.*\.js|landslide-.*\.bin|rapier.*\.wasm)$/.test(f)).map((f) => '/' + f)
      if (boxes.length !== 3) throw new Error('the boxes are other files now: look at door in vite.config.ts')
      // Until React is there: the picture for a tab that has seen the opening (host.ts), the cursor in the field, and a form sent early waits (Login.tsx).
      // Then, where the boxes will fly, their big files set out already now (begin.ts asks for the same ones).
      const early = `<script>{
        const main = document.querySelector('.login'), form = main.querySelector('form')
        try { if (sessionStorage.getItem('dobara.opening-seen') !== null && !new URLSearchParams(location.search).has('why')) main.classList.add('standing') } catch {}
        if (!matchMedia('(max-aspect-ratio: 4/5)').matches) form.password.focus()
        form.onsubmit = () => { form.dataset.sent = 1; return false }
        requestAnimationFrame(() => setTimeout(() => {
          try { (${chip})() } catch { return }
          for (const href of ${JSON.stringify(boxes)}) {
            const js = href.endsWith('.js')
            document.head.append(Object.assign(document.createElement('link'), { rel: js ? 'modulepreload' : 'preload', as: js ? 'script' : 'fetch', crossOrigin: '', fetchPriority: 'low', href }))
          }
        }))
      }</script>`
      let page = text('index.html')
      const swap = (what: RegExp, by: (found: string) => string) => {
        if (!what.test(page)) throw new Error('index.html has changed: look at door in vite.config.ts')
        page = page.replace(what, (_all, found) => by(found))
      }
      swap(/<title>.*?<\/title>/, () => title)
      swap(/<link rel="stylesheet"[^>]* href="\/(.*?)">/, (css) => `<style data-file="/${css}">${text(css)}</style>`)
      swap(/<div id="root"><\/div>/, () => `<div id="root">${form}</div>${early}`)
      this.emitFile({ type: 'asset', fileName: 'door.html', source: page })
    },
  },
})

// Packed once here, as small as it gets, instead of by the server for every visitor.
const brotli = (): Plugin => ({
  name: 'brotli',
  apply: 'build',
  async writeBundle({ dir }) {
    const files = (await readdir(dir!, { recursive: true })).filter((f) => /\.(html|js|css|wasm|bin)$/.test(f)).map((f) => `${dir}/${f}`)
    await Promise.all(files.map(async (f) => writeFile(f + '.br', await promisify(brotliCompress)(await readFile(f)))))      // quality 11 is the default
  },
})

// `npm run dev` proxies /api to the backend on :3000.
// `npm run dev:mock` answers /api from mock/server.ts instead. The mock only runs
// inside the dev server (Node), so it can never end up in the production bundle.
export default defineConfig({
  plugins: [bareRapier(), door(), brotli(), ...(process.env.MOCK ? [mockApi()] : [])],
  worker: { plugins: () => [bareRapier()] },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-simd-compat'] },
  server: {
    proxy: process.env.MOCK ? undefined : { '/api': 'http://localhost:3000' },
  },
})
