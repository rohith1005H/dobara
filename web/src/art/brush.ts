// The painter's hand. Everything painted in Dobara comes from here: one paint box, one brush stroke
// (a line through points, each with its own width) and one small, repeatable wobble.

// Each paint has four flat steps: line (the outline, a darker version of the fill, never black), shade, base, light.
export const PAINT = {
  marigold: { line: '#8f4a00', shade: '#e08600', base: '#f9ae17', light: '#ffdc7a' },
  red: { line: '#6b1316', shade: '#ab1f1c', base: '#dc3b24', light: '#f98a62' },
  blue: { line: '#101c4d', shade: '#1c3a8a', base: '#2c62c4', light: '#8abdf0' },
  teal: { line: '#063f40', shade: '#0b6d6a', base: '#17a094', light: '#8ddcc6' },
  green: { line: '#133f22', shade: '#1d6b38', base: '#3c9d4b', light: '#aeda70' },
  pink: { line: '#7b1546', shade: '#c42f6d', base: '#f0709a', light: '#ffc6d2' },
  cream: { line: '#a87b3c', shade: '#f0d7a4', base: '#fff2d4', light: '#ffffff' },
  night: { line: '#120e2e', shade: '#1d1845', base: '#2c2563', light: '#5b4f9e' },
} as const
export type Paint = keyof typeof PAINT

export type Point = [x: number, y: number, width: number]

const n1 = (n: number) => Math.round(n * 10) / 10
const toPath = (pts: number[][]) => 'M' + pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L') + 'Z'

// The smooth line through the points (Catmull-Rom), with the direction of travel at every step.
function follow(points: Point[], closed: boolean) {
  const at = (i: number) => points[closed ? (i + points.length) % points.length : Math.min(Math.max(i, 0), points.length - 1)]
  const spans = closed ? points.length : points.length - 1
  const line: { x: number; y: number; w: number; nx: number; ny: number }[] = []
  for (let i = 0; i < spans; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const steps = i === spans - 1 && !closed ? 9 : 8
    for (let s = 0; s < steps; s++) {
      const t = s / 8
      const [x, y, w] = [0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t ** 2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3))
      line.push({ x, y, w, nx: 0, ny: 0 })
    }
  }
  line.forEach((p, i) => {
    const prev = line[i - 1] ?? (closed ? line[line.length - 1] : p)
    const next = line[i + 1] ?? (closed ? line[0] : p)
    const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1
    ;[p.nx, p.ny] = [(next.y - prev.y) / len, -(next.x - prev.x) / len]
  })
  return line
}

// One brush stroke as a filled outline. A closed stroke (the letter O) comes out as a ring.
export function brush(points: Point[], closed = false) {
  const line = follow(points, closed)
  const left = line.map((p) => [p.x + (p.nx * p.w) / 2, p.y + (p.ny * p.w) / 2])
  const right = line.map((p) => [p.x - (p.nx * p.w) / 2, p.y - (p.ny * p.w) / 2]).reverse()
  return closed ? toPath(left) + toPath(right) : toPath([...left, ...right])
}

// The thin light stroke a sign painter adds along the top-left of a fat one. It fades out where the
// stroke turns away from the light, so it breaks at the bends like a real one.
export function highlight(points: Point[], closed = false, size = 0.1) {
  const runs: number[][][] = [[]]
  const line = follow(points, closed)
  line.forEach((p, i) => {
    const lit = -0.62 * p.nx - 0.78 * p.ny // how much the edge faces the light
    const end = closed ? 1 : Math.min(1, (Math.min(i, line.length - 1 - i) + 0.4) / 4)
    if (Math.abs(lit) < 0.42 || end < 0.35) return void (runs[runs.length - 1].length && runs.push([]))
    const off = Math.sign(lit) * p.w * 0.27
    runs[runs.length - 1].push([p.x + p.nx * off, p.y + p.ny * off, p.w * size * end * Math.min(1, (Math.abs(lit) - 0.3) * 3)])
  })
  return runs.filter((r) => r.length > 3).map((r) => brush(thin(r) as Point[])).join('')
}
const thin = (r: number[][]) => r.filter((_, i) => i % 3 === 0 || i === r.length - 1)

// A steady "random" number from -1 to 1 for a given seed: the same petal wobbles the same way every time.
export function wobble(seed: number) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return (s - Math.floor(s)) * 2 - 1
}
