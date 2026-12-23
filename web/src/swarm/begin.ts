// Starts every big download of the boxes at the same moment, so that none has to wait until another one has arrived.
import recording from './landslide.bin?url'
import physics from '../../node_modules/@dimforge/rapier3d-simd-compat/rapier_wasm3d_bg.wasm?url'

const get = async (url: string) => { const r = await fetch(url, { priority: 'low' }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r }

// The letters for the boxes come along too. Only this family: a list would load all four, 1.6 MB. The rupee sign has a file of its own (fonts.css);
// asking for it by its text would also load all of extended Latin.
const letters = () => Promise.all([document.fonts.load('800 40px "Anek Latin Variable"', 'DOBARA 0123456789'), ...[...document.fonts].filter((f) => f.unicodeRange === 'U+20B9').map((f) => f.load())])

export type Parts = ReturnType<typeof parts>
export function parts() {
  const all = {
    theatre: import('./theatre.ts'), letters: letters(),
    physics: WebAssembly.compileStreaming(get(physics)), recording: get(recording).then((r) => r.arrayBuffer()),
  }
  Promise.all(Object.values(all)).catch(() => {})      // whoever waits for one of them hears about it
  return all
}
