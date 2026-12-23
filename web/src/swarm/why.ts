// /login?why: what happened on this device, as plain text on the page, for a screenshot. Nothing is sent anywhere, and nobody else downloads this.
import type { WebGLRenderer, WebGLRenderTarget } from 'three'
import { facts } from './begin.ts'
import { onFrame } from './host.ts'

const AVIF = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAiAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAABAAAAAQAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAqbWRhdAoKAAAAAq//jV8wCDIUEADwAj/+GEMAAAgBi1F+LzMRqew='
const errors: string[] = [], touches: Record<string, number> = {}
const keep = (...what: unknown[]) => {
  const text = what.map((w) => (w instanceof Error ? `${w.name}: ${w.message}` : String(w))).join(' ').replace(/\s+/g, ' ').slice(0, 260)
  if (errors.length < 6 && !errors.includes(text)) errors.push(text)
}
type Now = { mode: string; playing: boolean; word: number; room: string | null; skipped: boolean; canvas: HTMLCanvasElement | null }

export async function watch(now: () => Now) {
  addEventListener('error', (e) => keep('error', e.message || (e.target as HTMLElement)?.tagName + ' did not load'), true)
  addEventListener('unhandledrejection', (e) => keep('rejected', e.reason))
  for (const k of ['error', 'warn'] as const) { const say = console[k]; console[k] = (...a) => { keep(k, ...a); say(...a) } }      // three.js reports shader trouble here
  for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) addEventListener(k, () => { touches[k.slice(7)] = (touches[k.slice(7)] ?? 0) + 1 }, true)

  let avif = '?', model = '', picture = '-', looked = 0
  const img = new Image(); img.src = AVIF; img.decode().then(() => (avif = 'yes'), () => (avif = 'NO'))
  const ua = (navigator as unknown as { userAgentData?: { getHighEntropyValues(k: string[]): Promise<Record<string, string>> } }).userAgentData
  ua?.getHighEntropyValues(['model', 'platformVersion']).then((v) => (model = `${v.model} / Android ${v.platformVersion}`), () => {})

  const probe = document.createElement('canvas').getContext('webgl2'), has = (n: string) => `${n.replace(/^(EXT|OES)_/, '')} ${probe?.getExtension(n) ? 'yes' : 'NO'}`
  const extensions = probe ? ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear'].map(has).join(', ') : ''
  const highp = probe?.getShaderPrecisionFormat(probe.FRAGMENT_SHADER, probe.HIGH_FLOAT)?.precision
  probe?.getExtension('WEBGL_lose_context')?.loseContext()

  // Is there really a picture in the canvas? Twice a second, right after it was drawn: its average colour and how much it varies.
  const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; small.canvas.width = small.canvas.height = 8
  onFrame(() => {
    const { canvas } = now(); if (!canvas || performance.now() - looked < 500) return
    looked = performance.now(); small.drawImage(canvas, 0, 0, 8, 8)
    const d = small.getImageData(0, 0, 8, 8).data, mean = [0, 1, 2].map((k) => { let s = 0; for (let i = k; i < 256; i += 4) s += d[i]; return Math.round(s / 64) })
    let spread = 0; for (let i = 0; i < 256; i += 4) spread += Math.abs(d[i] - mean[0]) + Math.abs(d[i + 1] - mean[1])
    picture = `rgb ${mean.join(' ')}, varies ${Math.round(spread / 64)}`
  })

  let buffers = '-'
  const check = () => {
    const r = facts.renderer as WebGLRenderer | null; if (!r || !facts.scale || buffers !== '-') return
    const gl = r.getContext(), bad: string[] = [], before = r.getRenderTarget()
    for (const [name, t] of Object.entries((facts.targets as () => Record<string, WebGLRenderTarget | WebGLRenderTarget[]>)())) for (const one of [t].flat()) {
      r.setRenderTarget(one); const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) bad.push(`${name} 0x${s.toString(16)}`)
    }
    r.setRenderTarget(before); const e = gl.getError()
    buffers = (bad.length ? 'BROKEN: ' + bad.join(', ') : 'all complete') + (e ? `, GL error 0x${e.toString(16)}` : '')
  }

  const page = document.body.appendChild(document.createElement('pre'))
  page.style.cssText = 'position:fixed;z-index:99;inset:0 0 auto;margin:0;padding:8px;max-height:100%;overflow:hidden;background:#000a;color:#fff;font:600 12.5px/1.3 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;pointer-events:none'
  let last = { frames: 0, spent: 0 }, recent = '-'
  const show = () => {
    const v = now(), n = navigator as Navigator & { deviceMemory?: number }, film = document.querySelector<HTMLImageElement>('.film')
    try { check() } catch (e) { buffers = String(e) }
    if (facts.frames > last.frames + 5) { recent = ((facts.spent - last.spent) / (facts.frames - last.frames)).toFixed(1); last = { ...facts } }
    const lines: [string, unknown][] = [
      ['mode', `${v.mode}${v.playing ? ', playing' : ''}, word ${v.word}, room ${v.room ?? '-'}`],
      ['no 3D because', facts.reason || '-'],
      ['opening', `${v.skipped ? 'SEEN BEFORE, so skipped without ?why' : 'not seen before'}; plays now`],
      ['less motion', matchMedia('(prefers-reduced-motion: reduce)').matches ? 'YES' : 'no'],
      ['chip', facts.chip || '-'],
      ['WebGL 2', probe ? `yes, ${extensions}, highp ${highp}` : 'NO'],
      ['buffers', buffers],
      ['speed test', facts.costs.length ? `${facts.costs.map((c) => c.toFixed(1)).join(', ')} ms a frame` : '-'],
      ['sharpness', facts.scale ? `${facts.scale.toFixed(2)}, canvas ${v.canvas?.width}x${v.canvas?.height}${v.canvas?.classList.contains('dark') ? ' HIDDEN' : ''}` : '-'],
      ['frames', facts.frames ? `${facts.frames}, average ${(facts.spent / facts.frames).toFixed(1)} ms, lately ${recent} ms` : '-'],
      ['picture', picture],
      ['recording', film ? `${film.currentSrc.split('/').pop()} ${film.complete ? film.naturalWidth + 'px' : 'loading'}` : '-'],
      ['AVIF', avif],
      ['screen', `${innerWidth}x${innerHeight} @${devicePixelRatio}, ${n.hardwareConcurrency} cores, ${n.deviceMemory ?? '?'} GB`],
      ['touch', Object.entries(touches).map(([k, c]) => `${k} ${c}`).join(', ') || '-'],
      ['times (ms)', Object.entries(facts.times).map(([k, t]) => `${k} ${t}`).join(', ')],
      ['phone', model || '-'], ['browser', n.userAgent],
      ['errors', errors.join('\n') || 'none'],
    ]
    page.replaceChildren(...lines.flatMap(([k, t], i) => { const b = document.createElement('b'); b.textContent = k + ': '; b.style.color = '#ffd34d'; return [...(i ? ['\n'] : []), b, String(t)] }))
  }
  show(); setInterval(show, 500)
}
