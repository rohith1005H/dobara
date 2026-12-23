// The opening as a recording of the real thing, for browsers that cannot draw it themselves (host.ts says when); only its last picture for people who asked for less motion.
// A moving picture and not a <video>: it needs no leave to play, stops on its last frame by itself, and one file serves every browser.
// Without AVIF it is a still of the word; if that does not load either, the lettering underneath (login.css, .login.flat h1) stays.
import { useState } from 'react'
import tall from './opening-tall.avif'
import wide from './opening-wide.avif'
import tallEnd from './end-tall.webp'
import wideEnd from './end-wide.webp'
import { calm } from './host.ts'

const upright = matchMedia('(max-aspect-ratio: 4/5)').matches

export function Film() {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <picture>
      {!calm && <source type="image/avif" srcSet={upright ? tall : wide} />}
      <img className="film" src={upright ? tallEnd : wideEnd} alt="" onError={() => setFailed(true)} />
    </picture>
  )
}
