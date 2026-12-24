// The opening as a recording of the real thing, for browsers that cannot draw it themselves (host.ts says when); only its last picture for people who asked for less motion.
// A moving picture and not a <video>: it needs no leave to play, stops on its last frame by itself, and one file serves every browser.
// Without AVIF it is a still of the word; if that does not load either, the lettering underneath (login.css, .login.flat h1) stays.
import { useRef, useState } from 'react'
import tall from './opening-tall.avif'
import wide from './opening-wide.avif'
import tallEnd from './end-tall.webp'
import wideEnd from './end-wide.webp'
import { PHONE } from './chip.ts'
import { calm } from './host.ts'

const upright = matchMedia(PHONE).matches

export function Film() {
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState<string | null>(null)
  const began = useRef(0)
  if (failed) return null
  // A tap plays it again once it is over. A picture only starts anew under a new address, so it gets one; the file itself is already here.
  const replay = async (e: React.MouseEvent<HTMLImageElement>) => {
    const now = e.currentTarget.currentSrc
    if (calm || !/^blob:|avif/.test(now) || performance.now() - began.current < 9600) return
    began.current = performance.now()
    try { const file = await (await fetch(now)).blob(); setAgain(URL.createObjectURL(file)); if (again) URL.revokeObjectURL(again) } catch { /* it stays as it is */ }
  }
  return (
    <picture>
      {!calm && <source type="image/avif" srcSet={again ?? (upright ? tall : wide)} />}
      <img className="film" src={upright ? tallEnd : wideEnd} alt="" onClick={replay} onLoad={() => { began.current = performance.now() }} onError={() => setFailed(true)} />
    </picture>
  )
}
