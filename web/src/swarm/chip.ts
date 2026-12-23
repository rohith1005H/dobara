/** Throws when this browser should not even try the boxes. door.html runs it too, copied into the page before any script is there (vite.config.ts), so it must not use anything from outside. */
export function chip(tell?: (name: string) => void) {
  if (new URLSearchParams(location.search).has('flat')) throw new Error('asked for')
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) throw new Error('no WebGL 2')
  // Without a graphics chip it is far too slow anyway. Android's emulator has the 3D but cannot live with it: drawing in software it can
  // crash as a whole, and with the computer's chip (-gpu host) Chrome in it may never show what WebGL drew. So nothing of the boxes may start before this.
  const name = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  tell?.(name)
  if (/android emulator|swiftshader|llvmpipe|softpipe|basic render/i.test(name)) throw new Error('not on this chip: ' + name)
}
