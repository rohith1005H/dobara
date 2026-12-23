// The physics worker. It owns where every box is and runs apart from drawing, so a heavy moment never drops a frame.
//
// A box is always in one of four states:
//   REST   lying in the heap. Costs nothing.
//   HELD   in its place in a letter, a digit or a stack. A small spring lets it flinch, but it stays.
//   FLY    leaping somewhere on purpose.
//   LOOSE  fallen: gravity and collisions decide.
//
// Every deliberate movement is the same thing: a leap. The launch speed is solved from the ballistic equation, the physics
// engine moves the box and lets it bump into others, and steering pulls it back towards its planned curve before it lands.
import R from '@dimforge/rapier3d-simd-compat';
import { N, STRIDE, halfSizes, randomizer, sizeList, sizeOf } from './data.ts';
import { CELL, pack, turnFor, type Mask, type Slot } from './pack.ts';

const REST = 0, HELD = 1, FLY = 2, LOOSE = 3;
const DT = 1 / 60, G = 9.81;
const STATIC = 1, FLYING = 2, FALLEN = 4, FLOOR = 8, HAND = 16;
const groups = (is: number, meets: number) => (is << 16) | meets;

type V3 = [number, number, number];
type Q4 = [number, number, number, number];
interface Leap { to: V3; turn: Q4; time: number; wait: number; out: number; in: number; flips: number; miss?: boolean; drop?: boolean }
interface Flight { p0: V3; v0: V3; v1: V3; q0: Q4; axis: V3; angle: number; leap: Leap; start: number }

const rnd = randomizer(21);
const pose = new Float32Array(N * STRIDE);
const state = new Uint8Array(N);
const home = new Float32Array(N * 7);        // the place a box belongs, if it has one
const held = new Float32Array(N * 7);        // the place it is being held in right now
const hasHome = new Uint8Array(N);
const calm = new Uint8Array(N);              // boxes the hand does not disturb
const flinch = new Float32Array(N * 6);      // spring: offset and speed
const lean = new Float32Array(N * 2);        // how far a held box tips away from the hand
const route: (Leap[] | null)[] = new Array(N).fill(null);
const flight: (Flight | null)[] = new Array(N).fill(null);
const since = new Float32Array(N);           // when the box fell, or how long it has been still
const quiet = new Uint8Array(N);
const woke = new Float32Array(N * 3);
const drops: { at: number; i: number; v: V3 }[] = [];
let now = 0, world: R.World, bodies: R.RigidBody[] = [], colliders: R.Collider[] = [], hand: R.RigidBody;
interface Ray { o: V3; d: V3 }
let pointer = { on: false, o: [0, 0, 0] as V3, d: [0, 0, -1] as V3, v: [0, 0, 0] as V3, power: 1, radius: 0, force: 1 };
const blown = new Float32Array(N).fill(-9);  // when the hand last sent the box flying
let restless = 0;                            // counts down while springs are still moving

// ------------------------------------------------------------------ small vector helpers
const mulQ = (a: Q4, b: Q4): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const spinQ = (x: number, y: number, z: number, angle: number): Q4 => { const s = Math.sin(angle / 2); return [x * s, y * s, z * s, Math.cos(angle / 2)]; };
const position = (i: number): V3 => [pose[i * STRIDE], pose[i * STRIDE + 1], pose[i * STRIDE + 2]];
const rotation = (i: number): Q4 => [pose[i * STRIDE + 4], pose[i * STRIDE + 5], pose[i * STRIDE + 6], pose[i * STRIDE + 7]];

// ------------------------------------------------------------------ changing state
function setState(i: number, s: number) {
  if (state[i] === s) return;
  const b = bodies[i], still = s === REST || s === HELD;
  if (still !== (state[i] === REST || state[i] === HELD) || !b.isValid()) b.setBodyType(still ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true);
  colliders[i].setCollisionGroups(still ? groups(STATIC, FALLEN) : s === FLY ? groups(FLYING, FLYING | FALLEN | HAND) : groups(FALLEN, STATIC | FLYING | FALLEN | FLOOR | HAND));
  state[i] = s;
  if (still) place(i);
}
function place(i: number) {
  const o = i * STRIDE;
  bodies[i].setTranslation({ x: pose[o], y: pose[o + 1], z: pose[o + 2] }, false);
  bodies[i].setRotation({ x: pose[o + 4], y: pose[o + 5], z: pose[o + 6], w: pose[o + 7] }, false);
}
function fall(i: number, v: V3, spin = 5) {
  flight[i] = null; route[i] = null;
  if (state[i] === HELD || state[i] === REST) place(i);
  setState(i, LOOSE);
  bodies[i].setLinvel({ x: v[0], y: v[1], z: v[2] }, true);
  bodies[i].setAngvel({ x: (rnd() - 0.5) * 2 * spin, y: (rnd() - 0.5) * 2 * spin, z: (rnd() - 0.5) * 2 * spin }, true);
  since[i] = now; quiet[i] = 0;
  woke.set(position(i), i * 3);
}

/** Half the height a box takes up when turned by q. */
function standing(i: number, [x, y, z, w]: Q4) {
  const o = i * 3;
  return Math.abs(2 * (x * y + z * w)) * halfSizes[o] + Math.abs(1 - 2 * (x * x + z * z)) * halfSizes[o + 1] + Math.abs(2 * (y * z - x * w)) * halfSizes[o + 2];
}

/** Boxes lying on top of something that has just left must fall too. */
function undermine(i: number) {
  const [x, y, z] = [woke[i * 3], woke[i * 3 + 1], woke[i * 3 + 2]], r = Math.max(halfSizes[i * 3], halfSizes[i * 3 + 2]) + 0.16;
  for (let j = 0; j < N; j++) {
    if (state[j] !== REST) continue;
    const o = j * STRIDE, dy = pose[o + 1] - y;
    if (dy < 0.03 || dy > 0.5) continue;
    const dx = pose[o] - x, dz = pose[o + 2] - z, reach = r + halfSizes[j * 3] * 0.8;
    if (dx * dx + dz * dz < reach * reach) fall(j, [dx * 0.5, 0.2, dz * 0.5], 0.6);
  }
}

// ------------------------------------------------------------------ leaping
function takeOff(i: number, leap: Leap) {
  const p0 = position(i), q0 = rotation(i), T = leap.time, d: V3 = [leap.to[0] - p0[0], leap.to[1] - p0[1], leap.to[2] - p0[2]];
  if (state[i] === REST || state[i] === HELD) { woke.set(p0, i * 3); undermine(i); }     // whatever lay on it comes down
  flinch.fill(0, i * 6, i * 6 + 6);
  // Shortest turn from here to there, plus whole flips for show.
  let q = mulQ(leap.turn, [-q0[0], -q0[1], -q0[2], q0[3]]);
  if (q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
  let angle = 2 * Math.acos(Math.min(1, q[3])), s = Math.sqrt(Math.max(1e-9, 1 - q[3] * q[3])), axis: V3 = angle > 1e-3 ? [q[0] / s, q[1] / s, q[2] / s] : [1, 0, 0];
  if (leap.flips && angle > 0.4) { angle -= 2 * Math.PI * leap.flips; }
  flight[i] = {
    p0, q0, axis, angle, leap, start: now,
    // Up and down is pure gravity. Sideways starts quick and eases, as if thrown and then caught.
    v0: [(1.45 * d[0]) / T, d[1] / T + (G * T) / 2, leap.out || (1.45 * d[2]) / T],
    v1: [(0.35 * d[0]) / T, d[1] / T - (G * T) / 2, leap.in || (0.35 * d[2]) / T],
  };
  setState(i, FLY);
  const v = flight[i]!.v0;
  bodies[i].setLinvel({ x: v[0], y: v[1], z: v[2] }, true);
}
/** Where the plan says a box should be, `u` = 0..1 of the way. */
function planned(f: Flight, u: number): V3 {
  const T = f.leap.time, t = u * T, a = (2 * u - 3) * u * u + 1, b = ((u - 2) * u + 1) * u * T, c = (3 - 2 * u) * u * u, e = (u - 1) * u * u * T;
  return [
    a * f.p0[0] + b * f.v0[0] + c * f.leap.to[0] + e * f.v1[0],
    f.p0[1] + f.v0[1] * t - (G * t * t) / 2,
    a * f.p0[2] + b * f.v0[2] + c * f.leap.to[2] + e * f.v1[2],
  ];
}
function steer(i: number, f: Flight) {
  const T = f.leap.time, u = (now - f.start) / T, b = bodies[i];
  if (u >= 1) return land(i, f);
  const aim = planned(f, Math.min(1, u + DT / T)), o = i * STRIDE, late = u > 0.8 ? 1 : 0.35 + 0.5 * u;
  const v = b.linvel();
  b.setLinvel({
    x: v.x + ((aim[0] - pose[o]) / DT - v.x) * late, y: v.y + ((aim[1] - pose[o + 1]) / DT - v.y) * late, z: v.z + ((aim[2] - pose[o + 2]) / DT - v.z) * late,
  }, true);
  // Turn at a steady rate, finishing just before landing, so the box arrives square.
  const e = Math.min(1, u / 0.93), want = mulQ(spinQ(f.axis[0], f.axis[1], f.axis[2], f.angle * e), f.q0), have = rotation(i);
  let q = mulQ(want, [-have[0], -have[1], -have[2], have[3]]);
  if (q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
  const k = (2 / DT) * (u > 0.7 ? 1 : 0.4);
  b.setAngvel({ x: q[0] * k, y: q[1] * k, z: q[2] * k }, true);
  if (u > 0.86) colliders[i].setCollisionGroups(groups(FLYING, 0));     // slide home without shoving the neighbours
}
function land(i: number, f: Flight) {
  const o = i * STRIDE;
  pose.set(f.leap.to, o); pose.set(f.leap.turn, o + 4);
  flight[i] = null;
  const rest = route[i] ?? [], next = rest.shift();
  if (f.leap.miss) {      // so close. It hits the edge, drops, lies there, and then tries again.
    fall(i, [0.3, 0.9, 1.5], 4);
    if (next) schedule(i, now + next.wait, [next, ...rest]);
    return;
  }
  if (f.leap.drop) return fall(i, [f.v1[0] * 0.6, f.v1[1] * 0.4, f.v1[2] * 0.6], 4);     // let go above the heap and let gravity finish
  if (next) {
    held.set([...f.leap.to, ...f.leap.turn], i * 7); setState(i, HELD); flinch.fill(0, i * 6, i * 6 + 6);
    if (next.wait > 0) return schedule(i, now + next.wait, [next, ...rest]);
    route[i] = rest; takeOff(i, next); return;
  }
  route[i] = null;
  if (hasHome[i]) held.set([...f.leap.to, ...f.leap.turn], i * 7);
  setState(i, hasHome[i] ? HELD : REST);
  if (!hasHome[i]) stray(i);
  // The thud: the box digs in a little and its neighbours feel it.
  const hit = Math.min(1, Math.hypot(...f.v1) / 7);
  flinch.set([0, 0, 0, f.v1[0] * 0.05, f.v1[1] * 0.06, f.v1[2] * 0.12], i * 6);
  if (hasHome[i]) for (let j = 0; j < N; j++) {
    if (state[j] !== HELD || j === i) continue;
    const dx = pose[j * STRIDE] - pose[o], dy = pose[j * STRIDE + 1] - pose[o + 1];
    const near = 1 - (dx * dx + dy * dy) / 0.36;
    if (near > 0) { flinch[j * 6 + 4] += f.v1[1] * 0.018 * near * hit; flinch[j * 6 + 5] += f.v1[2] * 0.03 * near * hit; }
  }
  restless = 60;
  landed++;
  if (i === lastOne) lastOne = -1;
}
let landed = 0, lastOne = -1;      // the one everybody is waiting for

/** Sends a box home (or anywhere) in one leap. */
function leapTo(i: number, to: V3, turn: Q4, extra: Partial<Leap> = {}) {
  const p = position(i), dist = Math.hypot(to[0] - p[0], to[2] - p[2]), up = Math.max(0, to[1] - p[1]);
  const time = extra.time ?? Math.min(1.45, Math.max(0.62, 0.55 + up * 0.075 + dist * 0.045 + rnd() * 0.12));
  return { to, turn, time, wait: 0, out: 0, in: 0, flips: time > 0.95 && rnd() < 0.3 ? 1 : 0, ...extra } as Leap;
}
const homeLeap = (i: number, extra: Partial<Leap> = {}) =>
  leapTo(i, [home[i * 7], home[i * 7 + 1], home[i * 7 + 2]], [home[i * 7 + 3], home[i * 7 + 4], home[i * 7 + 5], home[i * 7 + 6]], extra);

/** Crosses the floor the way a carton would if it had to: tumbling edge over edge in short hops. */
function walk(i: number, p: V3, x: number, z: number, stride = 1.35): Leap[] {
  const dx = x - p[0], dz = z - p[2], dist = Math.hypot(dx, dz), n = Math.max(1, Math.round(dist / stride)), leaps: Leap[] = [];
  let q = spinQ(0, 1, 0, Math.atan2(-dz, dx) + (rnd() - 0.5) * 0.15);
  for (let k = 1; k <= n; k++) {
    q = mulQ(spinQ(dz / (dist || 1), 0, -dx / (dist || 1), Math.PI / 2), q);
    leaps.push({ to: [p[0] + (dx * k) / n, standing(i, q) + 0.002, p[2] + (dz * k) / n], turn: q, time: 0.27 + rnd() * 0.04, wait: 0, out: 0, in: 0, flips: 0 });
  }
  return leaps;
}

// Where the heap belongs, as [left, right, back, front]. A stray box that comes to rest anywhere else gets up and hops back onto it.
let heap: number[] | null = null;
function astray(i: number) {
  const x = pose[i * STRIDE], z = pose[i * STRIDE + 2];
  return heap !== null && !hasHome[i] && (x < heap[0] - 0.7 || x > heap[1] + 1.2 || z < heap[2] - 1.5 || z > heap[3] + 0.8);
}
function stray(i: number) {
  if (!heap || !astray(i)) return;
  const to: V3 = [heap[0] + rnd() * (heap[1] - heap[0]) * 0.8, 0.8 + rnd() * 0.5, heap[2] + rnd() * (heap[3] - heap[2])];
  const time = 0.55 + rnd() * 0.1 + 0.03 * Math.hypot(to[0] - pose[i * STRIDE], to[2] - pose[i * STRIDE + 2]);      // low and quick, so nothing sails through the words above the heap
  schedule(i, now + 0.02 + rnd() * 0.3, [leapTo(i, to, rotation(i), { drop: true, flips: 1, time })]);
}

const queue: { at: number; i: number; leaps: Leap[] }[] = [];
function schedule(i: number, at: number, leaps: Leap[]) { queue.push({ at, i, leaps }); }

// ------------------------------------------------------------------ building a shape
export interface Shape {
  masks: { mask: Mask; x: number; y: number; z: number; depth: number; solid?: boolean; boxes?: number[] }[];
  boxes: number[];                        // who may take part
  style: 'rise' | 'swap' | 'now';         // now: everything is in place at once, for people who come back or asked for less motion
  spare: 'stay' | 'fall';                 // the ones without a place stay where they are, or get down on the floor
  delay?: number;
  pace?: number;                          // below 1 is quicker
  left?: number[];                        // boxes that should end up on the left: they are needed there next
  last?: { box: number; at: number; near: number[]; hop?: number[]; path: number[][]; misses?: boolean };   // one box that arrives alone, on foot
}
/** One box, one place. */
export interface Place { box: number; at: number[]; turn: number[]; wait: number; time: number; flips: number }

function put(place: Place) {
  const i = place.box, to = place.at as V3, turn = place.turn as Q4;
  forget(i);
  hasHome[i] = 1; calm[i] = 1;
  home.set([...to, ...turn], i * 7);
  schedule(i, now + place.wait, [leapTo(i, to, turn, { flips: place.flips, time: place.time })]);
}
/** Cancels whatever a box was about to do. */
function forget(i: number) {
  route[i] = null;
  for (let k = queue.length - 1; k >= 0; k--) if (queue[k].i === i) queue.splice(k, 1);
  for (let k = drops.length - 1; k >= 0; k--) if (drops[k].i === i) drops.splice(k, 1);
}

function build(shape: Shape) {
  // 1. Pack every mask with the boxes it is given.
  const slots: { slot: Slot; at: V3; turn: Q4; group: number }[] = [];
  const pool = [...shape.boxes];
  shape.masks.forEach((m, group) => {
    const mine = m.boxes ?? pool, stock = sizeList.map((_, s) => mine.filter((i) => sizeOf[i] === s).length);
    for (const slot of pack(m.mask, sizeList, { depth: m.depth, stock, solid: m.solid, seed: 7 + group })) {
      const uneven = (rnd() - 0.5) * 0.018, out = rnd() > 0.95 && slot.z < (slot.d * CELL) / 2 + 0.001, nudge = uneven + (out ? 0.03 : 0);      // stacked by hand: a few at the front stick out
      slots.push({ slot, group, at: [m.x + slot.x, m.y + slot.y, m.z - slot.z + nudge], turn: turnFor(sizeList[slot.size], slot, rnd) as Q4 });
      if (!m.boxes) { const k = pool.findIndex((i) => sizeOf[i] === slot.size); pool.splice(k, 1); }
    }
  });
  if (!slots.length) return;

  // 2. Decide who goes where. Boxes on top of the heap leave first and take the lowest places, so nothing has to pass through anything.
  const width = Math.max(...slots.map((s) => s.at[0])) - Math.min(...slots.map((s) => s.at[0])) || 1, left = Math.min(...slots.map((s) => s.at[0]));
  const chosen = new Map<number, (typeof slots)[number]>();
  const byGroup = new Map<string, number[]>();
  shape.masks.forEach((m, g) => { for (const i of m.boxes ?? shape.boxes) { const key = `${m.boxes ? g : 'all'}|${sizeOf[i]}`; (byGroup.get(key) ?? byGroup.set(key, []).get(key)!).push(i); if (!m.boxes && g > 0) byGroup.get(key)!.pop(); } });
  const order = [...slots].sort((a, b) => a.at[1] - b.at[1] + (a.at[0] - b.at[0]) * 0.12);
  const west = new Uint8Array(N); for (const i of shape.left ?? []) west[i] = 1;
  const divide = left + width * ((shape.left?.length ?? 0) / shape.boxes.length);
  const last = shape.last;
  if (last) {      // keep one visible gap for it, right where people are looking: in the front face, with boxes on all four sides
    const walled = ({ slot, group }: (typeof slots)[number]) => {
      const { cells, width } = shape.masks[group].mask, x0 = Math.round(slot.x / CELL - slot.w / 2), y0 = Math.round(slot.y / CELL - slot.h / 2);
      for (let y = y0 - 2; y < y0 + slot.h + 2; y++) for (let x = x0 - 2; x < x0 + slot.w + 2; x++) if (!(x >= 0 && y >= 0 && x < width && cells[y * width + x])) return false;
      return slot.z - (slot.d * CELL) / 2 < 0.01 && slot.w * slot.h >= 6;
    };
    const any = order.filter((s) => s.slot.size === sizeOf[last.box] && (!shape.masks[s.group].boxes || shape.masks[s.group].boxes!.includes(last.box))), free = any.filter(walled);
    const best = (free.length ? free : any).sort((a, b) => Math.hypot(a.at[0] - last.near[0], a.at[1] - last.near[1]) - Math.hypot(b.at[0] - last.near[0], b.at[1] - last.near[1]))[0];
    if (best) {
      order.splice(order.indexOf(best), 1); chosen.set(last.box, best); lastOne = last.box;
      for (const list of byGroup.values()) { const k = list.indexOf(last.box); if (k >= 0) list.splice(k, 1); }
    }
  }
  for (const s of order) {
    const list = byGroup.get(`${shape.masks[s.group].boxes ? s.group : 'all'}|${s.slot.size}`)!;
    let best = 0, bestCost = Infinity;
    for (let k = 0; k < list.length; k++) {
      const i = list[k], o = i * STRIDE;
      const dx = pose[o] - s.at[0], dy = pose[o + 1] - s.at[1], dz = pose[o + 2] - s.at[2];
      const side = shape.left && !!west[i] !== s.at[0] < divide ? 6 : 0;
      const cost = side + (shape.style === 'swap' ? Math.abs(dx) + Math.abs(dy) * 0.6 + Math.abs(dz) * 1.5 : Math.abs(dx) * 0.5 - pose[o + 1] * 1.6 + Math.abs(dz) * 0.05);
      if (cost < bestCost) { bestCost = cost; best = k; }
    }
    chosen.set(list.splice(best, 1)[0], s);
  }

  // 3. Everyone without a place.
  const used = new Set(chosen.keys());
  if (shape.style === 'now') {
    for (const i of chosen.keys()) woke.set(position(i), i * 3);
    for (const [i, s] of chosen) {
      forget(i); flight[i] = null; hasHome[i] = 1; calm[i] = 0; flinch.fill(0, i * 6, i * 6 + 6);
      home.set([...s.at, ...s.turn], i * 7); held.set([...s.at, ...s.turn], i * 7); pose.set([...s.at, 1, ...s.turn], i * STRIDE);
      setState(i, HELD); place(i);
    }
    for (const i of chosen.keys()) undermine(i);      // what lay on it comes down
    for (let i = 0; i < N; i++) if (!hasHome[i] && state[i] === HELD) fall(i, [0, 0, 0], 0);
    landed++; return;
  }
  for (const i of shape.boxes) if (!used.has(i)) {
    hasHome[i] = 0;
    if (shape.spare === 'stay' || state[i] === REST) continue;
    forget(i);      // down behind the word: anywhere else it would get stuck between the ones that are arriving
    schedule(i, now + rnd() * 0.6, [leapTo(i, [pose[i * STRIDE] + rnd() * 2 - 1, 0.5, -2 - rnd() * 2], rotation(i), { drop: true })]);
  }

  const start = now + (shape.delay ?? 0);

  // 4. Timing. A few leaders, a wave, and stragglers.
  for (const [i, s] of chosen) {
    home.set([...s.at, ...s.turn], i * 7); hasHome[i] = 1; calm[i] = 0;
    if (last && i === last.box) {
      let p = position(i); const leaps: Leap[] = [];
      if (last.hop) { leaps.push(leapTo(i, [last.hop[0], standing(i, s.turn) + 0.002, last.hop[1]], s.turn, { time: 0.72, flips: 1 })); p = leaps[0].to; }     // out of the heap, onto open floor
      for (const [x, z] of last.path) { leaps.push(...walk(i, p, x, z)); p = leaps[leaps.length - 1].to; }
      if (last.misses) {
        leaps.push({ ...homeLeap(i, { time: 0.86, flips: 0 }), to: [s.at[0] + 0.12, s.at[1] - 0.20, 0.17], miss: true });
        // A small hop on the spot to gather itself, and then the real one.
        leaps.push({ to: [p[0] - 0.05, standing(i, s.turn) + 0.002, p[2] + 0.1], turn: s.turn, time: 0.3, wait: 0.95, out: 0, in: 0, flips: 0 });
        leaps.push({ ...homeLeap(i, { time: 0.92, in: -2.2, flips: 1 }), wait: 0.16 });
      } else leaps.push(homeLeap(i, { time: 1.05, in: -1.6, flips: 1 }));
      leaps[0].wait = 0;
      schedule(i, start + last.at, leaps);
      continue;
    }
    const fx = (s.at[0] - left) / width, fy = s.at[1] / 6, front = s.at[2] > -0.55;
    let at: number, leaps: Leap[];
    if (shape.style === 'swap') {
      at = fx * 0.95 + fy * 0.35 + rnd() * 0.4 + (rnd() > 0.97 ? 0.5 : 0);
      leaps = [homeLeap(i, { out: (front ? 1 : -1) * (2.2 + rnd() * 2.2), in: (front ? -1 : 1) * 2.4 })];
    } else {
      at = fy * 2.3 + fx * 0.55 + rnd() * 0.45 - (rnd() > 0.985 ? 0.35 : 0) + (rnd() > 0.985 ? 0.5 : 0);
      leaps = [homeLeap(i, { in: front ? -1.8 : -1.2 })];
    }
    schedule(i, start + Math.max(0, at) * (shape.pace ?? 1), leaps);
  }
}

// ------------------------------------------------------------------ the hand hits
/** Sends the boxes under the hand flying towards whoever is watching. `from` and `to`: where it was and where it is, so a fast swipe leaves nothing out. */
function blow(from: Ray, to: Ray, radius: number, v: V3, force: number, ripple: boolean) {
  let loose = 0; for (let i = 0; i < N; i++) if (state[i] === LOOSE) loose++;
  for (let i = 0; i < N; i++) {
    if (!hasHome[i] || calm[i] || route[i]?.length || (state[i] !== HELD && state[i] !== FLY)) continue;
    const p = i * STRIDE, s = i * 6, z = pose[p + 2], f = (z - from.o[2]) / from.d[2], t = (z - to.o[2]) / to.d[2];      // at the depth of this box
    const ax = from.o[0] + from.d[0] * f, ay = from.o[1] + from.d[1] * f, bx = to.o[0] + to.d[0] * t - ax, by = to.o[1] + to.d[1] * t - ay;
    const u = Math.max(0, Math.min(1, ((pose[p] - ax) * bx + (pose[p + 1] - ay) * by) / (bx * bx + by * by || 1)));
    const rx = pose[p] - ax - bx * u, ry = pose[p + 1] - ay - by * u, dist = Math.hypot(rx, ry) + 0.01, w = 1 - dist / radius;
    if (w > 0 && loose < 700) {
      const out = force * (3.5 + 5 * w + rnd() ** 2 * 5), side = force * (1.5 + rnd() * 2);
      fall(i, [(rx / dist) * side + v[0] * 0.35 - to.d[0] * out, (ry / dist) * side + v[1] * 0.3 - to.d[1] * out + force * (1.5 + rnd() * 2.5), -to.d[2] * out], 8);
      colliders[i].setCollisionGroups(groups(FALLEN, FLOOR));      // out of the letter without catching on its neighbours
      blown[i] = now; loose++;
    } else if (ripple && state[i] === HELD && dist < radius * 2.2) {
      const near = 1 - dist / (radius * 2.2);
      flinch[s + 3] += (rx / dist) * 4 * near; flinch[s + 4] += (ry / dist) * 4 * near; flinch[s + 5] += 9 * near;
    }
  }
}

// ------------------------------------------------------------------ one step of time
function step() {
  now += DT;

  for (let k = queue.length - 1; k >= 0; k--) if (queue[k].at <= now) {
    const { i, leaps } = queue[k];
    queue[k] = queue[queue.length - 1]; queue.pop();
    route[i] = leaps.slice(1); takeOff(i, leaps[0]);
  }
  for (let k = drops.length - 1; k >= 0; k--) if (drops[k].at <= now) { const d = drops[k]; drops[k] = drops[drops.length - 1]; drops.pop(); if (state[d.i] !== LOOSE) fall(d.i, d.v); }

  // --- the hand: held boxes near it tip open like petals. The ones it hits are sent flying by blow()
  const { o, d } = pointer;
  if (pointer.on) { const t = -o[2] / d[2]; hand.setNextKinematicTranslation({ x: o[0] + d[0] * t, y: o[1] + d[1] * t, z: 0.5 }); } else hand.setNextKinematicTranslation({ x: 0, y: -5, z: 0 });

  let busy = queue.length + drops.length > 0;
  for (let i = 0; i < N; i++) {
    if (state[i] !== HELD) continue;
    const s = i * 6, h = i * 7;
    let tx = 0, ty = 0, tz = 0, lx = 0, ly = 0;
    if (pointer.on && !calm[i]) {
      const cx = held[h] - o[0], cy = held[h + 1] - o[1], cz = held[h + 2] - o[2], t = cx * d[0] + cy * d[1] + cz * d[2];
      const rx = cx - d[0] * t, ry = cy - d[1] * t, rz = cz - d[2] * t, dist = Math.hypot(rx, ry, rz), reach = 1.25 * pointer.power;
      if (dist < reach) {
        const w = (1 - dist / reach) ** 2, front = held[h + 2] > -0.5 ? 1 : -1;
        tz = 0.62 * w * front; tx = (rx / dist) * w * 0.22; ty = (ry / dist) * w * 0.22;
        lx = (ry / dist) * w * 0.9 * front; ly = -(rx / dist) * w * 0.9 * front;
      }
    }
    const k = 210, c = 17; let going = Math.abs(lx - lean[i * 2]) + Math.abs(ly - lean[i * 2 + 1]);
    for (let a = 0; a < 3; a++) {
      const target = a === 0 ? tx : a === 1 ? ty : tz;
      flinch[s + 3 + a] += ((target - flinch[s + a]) * k - flinch[s + 3 + a] * c) * DT;
      flinch[s + a] += flinch[s + 3 + a] * DT; going += Math.abs(target - flinch[s + a]);
    }
    lean[i * 2] += (lx - lean[i * 2]) * 0.16; lean[i * 2 + 1] += (ly - lean[i * 2 + 1]) * 0.16;
    const moving = Math.abs(flinch[s]) + Math.abs(flinch[s + 1]) + Math.abs(flinch[s + 2]) + Math.abs(lean[i * 2]) + Math.abs(lean[i * 2 + 1]) > 4e-4 || Math.abs(flinch[s + 5]) + Math.abs(flinch[s + 4]) > 4e-3;
    const p = i * STRIDE;
    if (moving) {
      if (going > 4e-4 || Math.abs(flinch[s + 5]) + Math.abs(flinch[s + 4]) > 4e-3) busy = true;      // held open by a resting hand is not on its way
      pose[p] = held[h] + flinch[s]; pose[p + 1] = held[h + 1] + flinch[s + 1]; pose[p + 2] = held[h + 2] + flinch[s + 2];
      const a = Math.hypot(lean[i * 2], lean[i * 2 + 1]), q0: Q4 = [held[h + 3], held[h + 4], held[h + 5], held[h + 6]];
      pose.set(a > 1e-4 ? mulQ(spinQ(-lean[i * 2] / a, -lean[i * 2 + 1] / a, 0, a), q0) : q0, p + 4);
    } else pose.set([held[h], held[h + 1], held[h + 2], 1, held[h + 3], held[h + 4], held[h + 5], held[h + 6]], p);
  }

  for (let i = 0; i < N; i++) { const f = flight[i]; if (f) { busy = true; steer(i, f); } }
  world.step();

  for (let i = 0; i < N; i++) {
    const s = state[i]; if (s !== FLY && s !== LOOSE) continue;
    busy = true;
    const b = bodies[i], p = b.translation(), q = b.rotation(), o = i * STRIDE;
    pose[o] = p.x; pose[o + 1] = p.y; pose[o + 2] = p.z; pose[o + 4] = q.x; pose[o + 5] = q.y; pose[o + 6] = q.z; pose[o + 7] = q.w;
    if (s === FLY) continue;
    const flown = now - blown[i];
    if (flown > 0.3 && flown <= 0.3 + DT * 1.5) colliders[i].setCollisionGroups(groups(FALLEN, STATIC | FLYING | FALLEN | FLOOR | HAND));
    const lv = b.linvel(), av = b.angvel(), rush = Math.max(1, Math.hypot(lv.x, lv.z) / 6);
    if (flown > 1 && (rush > 1 || lv.y > 3)) b.setLinvel({ x: lv.x / rush, y: Math.min(3, lv.y), z: lv.z / rush }, true);      // cardboard squeezed out of a crowd does not shoot off like a pip
    const slow = lv.x * lv.x + lv.y * lv.y + lv.z * lv.z < 0.05 && av.x * av.x + av.y * av.y + av.z * av.z < 0.35;
    quiet[i] = slow ? Math.min(250, quiet[i] + 1) : 0;
    const age = now - since[i];
    if (hasHome[i]) {
      if (queue.some((q) => q.i === i)) continue;      // it already has plans
      // It lies there for a moment. Then it goes back. That is the product.
      if ((quiet[i] > 8 && age > 0.75 + (i % 7) * 0.09) || age > (flown < 3 ? 1.2 + (i % 7) * 0.1 : 2.8)) { route[i] = null; takeOff(i, homeLeap(i, { out: 0, in: home[i * 7 + 2] > -0.5 ? -2 : 1.6 })); }
    } else {
      const lost = astray(i);
      if (!lost && quiet[i] > 14 && p.y > 1.4) fall(i, [(rnd() - 0.5) * 5, 0.5, rnd() * 3], 3);      // nothing stays balanced up there
      else if (quiet[i] > (lost ? 6 : 14) || age > (lost ? 1.8 : 5) || p.y < -2) { setState(i, REST); stray(i); }
      const w = i * 3, moved = Math.abs(p.x - woke[w]) + Math.abs(p.y - woke[w + 1]) + Math.abs(p.z - woke[w + 2]);
      if (moved > 0.05 && woke[w + 1] > -50) { undermine(i); woke[w + 1] = -99; }
    }
  }
  if (restless > 0) { restless--; busy = true; }
  return busy;
}

// ------------------------------------------------------------------ talking to the page
function post(m: unknown, t: Transferable[] = []) { (self as unknown as Worker).postMessage(m, t); }

self.onmessage = async ({ data: m }: MessageEvent) => {
  switch (m.type) {
    case 'start': {
      try { (self as unknown as { rapier: WebAssembly.Module }).rapier = m.physics; await R.init(); } catch (e) { return post({ type: 'failed', why: String(e) }); }
      world = new R.World({ x: 0, y: -G, z: 0 });
      world.timestep = DT; world.integrationParameters.numSolverIterations = 3;
      const wall = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
        world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.55).setRestitution(0.1).setCollisionGroups(groups(FLOOR, FALLEN)));
      wall(60, 1, 60, 0, -1, 0); wall(60, 20, 1, 0, 10, -9);
      hand = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -5, 0));
      world.createCollider(R.ColliderDesc.ball(0.42).setCollisionGroups(groups(HAND, FLYING | FALLEN)), hand);
      for (let i = 0; i < N; i++) {
        const b = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -50 - i, 0));
        bodies.push(b);
        colliders.push(world.createCollider(R.ColliderDesc.cuboid(halfSizes[i * 3], halfSizes[i * 3 + 1], halfSizes[i * 3 + 2]).setDensity(140).setFriction(0.5).setRestitution(0.12).setCollisionGroups(groups(STATIC, FALLEN)), b));
      }
      post({ type: 'ready' });
      break;
    }
    case 'poses': pose.set(m.pose); hasHome.fill(0); flight.fill(null); route.fill(null); queue.length = drops.length = 0; for (let i = 0; i < N; i++) { state[i] = HELD; setState(i, REST); } break;
    case 'build': build(m.shape); break;
    case 'put': put(m.place); break;
    case 'drop': for (const i of m.boxes as number[]) {      // stacks topple: the higher a box stood, the further it is thrown, so the heap ends up wide and low
      forget(i); hasHome[i] = 0; const y = pose[i * STRIDE + 1];
      if (state[i] === HELD) drops.push({ at: now + rnd() * (m.within ?? 0.3), i, v: [y * (rnd() * 1.4 - 0.1), 0, y * (rnd() - 0.5) * 2.1] });
    } break;
    case 'pointer': { const was = pointer; pointer = m.pointer; if (pointer.radius) blow(was.on ? was : pointer, pointer, pointer.radius, pointer.v, pointer.force, false); break; }
    case 'tap': blow(m.ray, m.ray, 1.15, [0, 0, 0], m.force, true); break;
    case 'heap': heap = m.heap; for (let i = 0; i < N; i++) if (state[i] === REST) stray(i); break;
    case 'nudge': {      // a small start, as if someone tapped it
      const i = m.box as number;
      if (state[i] === HELD) { flinch[i * 6 + 5] += 1.6; flinch[i * 6 + 4] += 0.7; restless = 60; } else if (state[i] === REST) { fall(i, [0, 1.5, 0], 0.8); woke[i * 3 + 1] = -99; }
      break;
    }
    case 'topple': {     // everything standing comes down, starting from where it was hit
      queue.length = 0; drops.length = 0;
      const west = new Uint8Array(N); for (const i of m.left as number[]) west[i] = 1;
      for (let i = 0; i < N; i++) {
        hasHome[i] = 0; route[i] = null;
        if (state[i] === FLY) { flight[i] = null; const v = bodies[i].linvel(); fall(i, [v.x, v.y, v.z]); continue; }
        if (state[i] !== HELD) continue;
        const o = i * STRIDE, dx = pose[o] - m.at[0], dy = pose[o + 1] - m.at[1], dist = Math.hypot(dx, dy) + 0.01, blast = m.power * Math.exp(-dist / 2.4);
        drops.push({ at: now + dist / 8.5 + rnd() * 0.12, i, v: [(dx / dist) * blast + (rnd() - 0.5) * 0.8 + (m.left.length ? (west[i] ? -0.7 : 1.3) : 0), (dy / dist) * blast * 0.6, (rnd() - 0.5) * 1.6 - blast * 0.45] });
      }
      break;
    }
    case 'step': {
      let busy = false;
      const t0 = performance.now();
      for (let k = 0; k < m.steps; k++) busy = step() || busy;
      const buffer = m.buffer as Float32Array<ArrayBuffer>;
      buffer.set(pose);
      post({ type: 'pose', pose: buffer, time: now, busy, landed, cost: (performance.now() - t0) / m.steps }, [buffer.buffer]);
      break;
    }
  }
};
