// The made files still fit the code that uses them. Run: npm run check
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { N, STRIDE } from '../src/swarm/data.ts'
import { readLandslide } from '../src/swarm/landslide.ts'

const src = (f: string) => readFileSync(new URL('../src/' + f, import.meta.url))

// The small fonts hold every fixed Hindi, Tamil and Telugu word.
const text = [src('Login.tsx').toString().match(/const LINES[\s\S]*?\n\]/)![0], src('api.ts').toString().match(/export const LANGS = \{.*?\}/)![0], ...src('swarm/show.ts').toString().match(/words: \[\[.*/g)!].join(' ').replaceAll('\\n', ' ')
const have = new Set(src('fonts/again.txt').toString().split('\n'))
const missing = (text.match(/[\u0900-\u097f\u200c\u200d]+|[\u0b80-\u0bff\u200c\u200d]+|[\u0c00-\u0c7f\u200c\u200d]+/g) ?? []).filter((w) => !have.has(w))
assert.deepEqual(missing, [], 'fixed words have changed: run web/scripts/again-fonts.py')

// The recording: every box is in the room, above the floor and turned by a real rotation, from start to end.
const slide = readLandslide(new Uint8Array(src('swarm/landslide.bin')).buffer), pose = new Float32Array(N * STRIDE)
for (const t of [0, 1.7, 3.2, slide.seconds]) {
  slide.sample(t, pose)
  for (let o = 0; o < pose.length; o += STRIDE) {
    assert.ok(Math.abs(Math.hypot(...pose.subarray(o + 4, o + 8)) - 1) < 1e-4)
    assert.ok(Math.abs(pose[o]) <= 16 && pose[o + 1] > 0 && pose[o + 1] < 21 && Math.abs(pose[o + 2] - 1) <= 17)
  }
}
console.log('assets ok')
