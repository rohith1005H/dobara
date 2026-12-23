// Starts every big download of the boxes at the same moment, so that none has to wait until another one has arrived.
import recording from './landslide.bin?url'
import physics from '../../node_modules/@dimforge/rapier3d-simd-compat/rapier_wasm3d_bg.wasm?url'

const get = async (url: string) => { const r = await fetch(url, { priority: 'low' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r }

export const parts = (worker: Worker) => Promise.all([
  import('./theatre.ts'), worker, WebAssembly.compileStreaming(get(physics)), get(recording).then((r) => r.arrayBuffer()),
])
