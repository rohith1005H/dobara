// The show: what the 2,000 boxes do, where the camera stands and where the sunlight ends. There is no HTML and no customer data in here.
import { PHONE } from './chip.ts';
import { N, STRIDE, halfSizes, sizeList, sizeOf } from './data.ts';
import type { Landslide } from './landslide.ts';
import { CELL, FAMILY, justified, textMask, type Mask } from './pack.ts';
import { ADDRESS, FLAG } from './shaders.ts';
import { Sim } from './sim.ts';
import type { Place, Shape } from './sim.worker.ts';
import { Stage } from './stage.ts';

/** Where the camera stands: x, y, z, heading in degrees, lens shift, field of view, and how far the sunlight reaches to the right. */
type View = [number, number, number, number, number, number, number];
type Scene = 'count' | 'flood' | 'chase' | 'hero' | 'desk';
/** Everything that differs between a wide window and a phone held upright. */
interface Layout {
  aspect: number;                          // on anything narrower than this the lens opens, so the same width still fits
  views: Record<Scene, View>;
  words: [text: string, size: number, x: number, y: number, z?: number][];      // "again" four times: type size in cells and where it stands, in metres
  heap: number[];                          // where the heap lies: left, right, back, front
  last: { near: number[]; path: number[][] };     // the last box of the opening: which gap it is for and how it gets there
  shade: number;                           // the floor nearer than this z lies in shadow when we are at the desk: the list is read there
}
const WIDE: Layout = {
  aspect: 1.6,
  views: {
    count: [0, 1.0, 1.0, 0, 0.42, 52, 34],
    flood: [0, 1.0, 14.2, 0, 0.36, 52, 34],
    chase: [-6.9, 0.60, 4.1, 17, 0.42, 46, 9.5],
    hero: [-9.2, 1.06, 8.5, 38, 0.135, 58, 7.0],
    desk: [-4.4, 0.78, 12.6, 9, 0.28, 40, 9.7],
  },
  words: [['DOBARA', 124, 0, 0], ['दोबारा', 118, 0, 0], ['மீண்டும்', 86, 0, 0], ['ఇంకోసారి', 96, 0, 0]],
  heap: [0.9, 12, -5.5, 2.4],
  last: { near: [-5.55, 1.6], path: [[-3.4, 4.4], [-5.0, 2.1]] },
  shade: 1e3,
};
const TALL: Layout = {
  aspect: 0.462,
  views: {
    count: [0, 1.0, 1.0, 0, 0.30, 60, 34],
    flood: [0, 1.0, 14.2, 0, 0.58, 60, 34],
    chase: [-1.9, 0.55, 8.2, 12, 0.52, 60, 14],
    hero: [-4.45, 1.07, 16.9, 15, 0.21, 50, 5.6],
    desk: [-4.7, 2.3, 16.5, 0, 0, 0, 11.6],       // shift and lens are worked out in hangDesk()
  },
  words: [['DO\nBA\nRA', 100, 0, 0], ['दो\nबारा', 100, 0, 0], ['மீண்\nடும்', 100, 0, 1.7], ['ఇంకో\nసారి', 120, 0.75, 2.7, -2.8]],      // stacked, every line equally wide: the size is that width. Finer letters need more boxes, so they stand further back
  heap: [-14.5, 5.0, 3.4, 7.2],
  last: { near: [-0.3, 1.5], path: [[1.0, 5.6], [0.1, 2.2]] },
  shade: 13.25,
};

const everyone = [...Array(N).keys()];
/** The five largest boxes. They turn white and come to the front when somebody needs a person. */
const FRONT = everyone.filter((i) => sizeOf[i] === sizeList.length - 1).slice(0, 5);
const crowd = everyone.filter((i) => !FRONT.includes(i));
/** Seven equal shares of the crowd, one for each digit a number can have. */
const SHARES = [...Array(7).keys()].map((k) => crowd.filter((_, j) => j % 7 === k));
const FONT = `800 SIZE "Anek Again", ${FAMILY}`, HIT = [-3.9, 2.5, 0.1];      // where the word is struck when it comes down
const yawed = (deg: number, tip = 0) => {      // a rotation: first tip the lid forward, then turn around the vertical
  const a = (tip * Math.PI) / 360, b = (-deg * Math.PI) / 360, sx = Math.sin(a), cx = Math.cos(a), sy = Math.sin(b), cy = Math.cos(b);
  return [sx * cy, cx * sy, -sx * sy, cx * cy];
};

/** A phone held upright has its own staging. */
export const upright = () => matchMedia(PHONE).matches;

const shapes = new Map<string, Mask>();
function shapeOf(text: string, size: number, block = false) {
  const key = `${text}|${size}`;
  if (!shapes.has(key)) shapes.set(key, block ? justified(text.split('\n'), FONT, size) : textMask(text, FONT, 'condensed', size));
  return shapes.get(key)!;
}
/** Works out the shape of the first word ahead of time. In the middle of the opening it would stop the pictures. */
export function prepare() { const [text, size] = (upright() ? TALL : WIDE).words[0]; shapeOf(text, size, upright()); }

export class Show {
  time = 0;
  word = 0;
  /** For people who asked for less motion: everything is in its place at once. */
  calm = false;

  private sliding = false;
  private slideStart = 0;
  private haste = 1;                        // how many times faster than recorded the landslide plays
  private pose = new Float32Array(N * STRIDE);
  readonly tall = upright();
  private layout = this.tall ? TALL : WIDE;
  private views = this.layout.views;
  private view: View = [...this.views.count];
  private scene: Scene = 'count';
  /** How far the page is scrolled, in screen heights. The lens slides along, so boxes and text move as one. */
  scrolled = 0;
  private speed: View = [0, 0, 0, 0, 0, 0, 0];
  private move: { from: View; speed: View; to: View; start: number; seconds: number } | null = null;
  private shake = { size: 0, start: 0 };
  private cues: { at: number; run: () => void }[] = [];
  private size = { w: 1, h: 1 };
  private hand = { on: false, x: 0, y: 0, at: 0 };

  constructor(readonly stage: Stage, private slide: Landslide, readonly sim: Sim) { stage.onMoved = sim.onBusy = () => this.wake(); }

  // ---------------------------------------------------------------- speed
  /** Draws the heaviest moment of the opening a few times and returns how many milliseconds one frame costs this graphics chip. */
  cost() {
    const gl = this.stage.renderer.getContext(), pixel = new Uint8Array(4), finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const run = (n: number) => { const t = performance.now(); for (let k = 0; k < n; k++) { this.stage.refresh(); this.stage.render(); } finish(); return (performance.now() - t) / n; };
    this.cut('flood'); this.slide.sample(3.2, this.pose); this.stage.setPoses(this.pose, true);
    run(1);                                   // the first one also builds the shaders
    const until = performance.now() + 350; let best = run(1);
    if (best < 25) return run(5);
    // A phone's chip has to wake up first, and the page may still be busy: what counts is the best it can do.
    for (let k = 0; k < 6 && performance.now() < until; k++) best = Math.min(best, run(1));
    return best;
  }
  /** Is anything on its way? */
  /** Counts every change of plan, so that somebody showing still pictures knows when to make a new one. */
  changes = 0;
  get restless() { return this.cues.length > 0 || this.move !== null || this.sliding || this.sim.busy; }

  /** Nothing changes any more and the picture is finished: the clock may sleep. Whoever changes something calls `wake`. */
  get still() { return !this.restless && !this.shake.size && this.sim.still && this.stage.settled; }
  wake = () => {};

  // ---------------------------------------------------------------- time
  at(seconds: number, run: () => void) { this.cues.push({ at: this.time + seconds, run }); this.wake(); }

  /** Moves everything on by `dt` seconds and draws if anything changed. */
  frame(dt: number) { this.advanceClock(dt); this.draw(this.sliding ? this.playSlide() : this.sim.update(dt)); }
  /** The same, but waits for the physics, and need not draw. */
  async exactFrame(dt: number, unseen = false) { this.advanceClock(dt); this.draw(this.sliding ? this.playSlide() : await this.sim.advance(Math.max(1, Math.round(dt * 60))), unseen); }

  private advanceClock(dt: number) {
    this.time += dt; if (this.sliding) this.slideStart -= dt * (this.haste - 1);
    for (let k = 0; k < this.cues.length; k++) if (this.cues[k].at <= this.time) { const [c] = this.cues.splice(k--, 1); c.run(); }
  }
  private playSlide() { this.slide.sample(this.time - this.slideStart, this.pose); return true; }
  private draw(changed: boolean, unseen = false) {
    this.moveCamera();
    if (changed) this.stage.setPoses(this.sliding ? this.pose : this.sim.pose);
    if (!unseen && (changed || this.move || this.shake.size || !this.stage.settled)) this.stage.render();
  }

  // ---------------------------------------------------------------- camera
  resize(w: number, h: number, scale: number) {
    this.size = { w, h }; this.stage.resize(w, h, scale); if (this.tall) this.hangDesk();
    if (!this.move) this.view = [...this.views[this.scene]];
    this.placeCamera();
    this.seats.forEach((id, s) => { if (id && this.rank[s] >= 0) this.sim.put(this.placeOf(FRONT[s], this.rank[s], false)); });
  }
  /** On a phone the desk is a page that scrolls, so its picture scales with the width and hangs from the top edge. */
  private hangDesk() {
    const a = this.size.w / this.size.h, v = this.views.desk;
    v[4] = 2 * 0.536 * a - 1; v[5] = (Math.atan(1 / (3.75 * Math.max(a, this.layout.aspect))) * 360) / Math.PI;
  }
  /** Travels to a view. Starts from the current speed, so changing your mind halfway never jerks. */
  private go(to: Scene, seconds: number) { if (this.calm) return this.cut(to); this.scene = to; this.move = { from: [...this.view], speed: [...this.speed], to: this.views[to], start: this.time, seconds }; this.wake(); }
  private cut(to: Scene) { this.scene = to; this.view = [...this.views[to]]; this.speed = [0, 0, 0, 0, 0, 0, 0]; this.move = null; this.placeCamera(); this.stage.refresh(); this.changes++; }
  private jolt(size: number) { this.shake = { size, start: this.time }; }

  private moveCamera() {
    const m = this.move;
    if (m) {
      // The smoothest possible path between two points, given where we start and how fast we are already going.
      const u = Math.min(1, (this.time - m.start) / m.seconds), a = u ** 3, b = u ** 4, c = u ** 5;
      for (let k = 0; k < 7; k++) {
        const d = m.to[k] - m.from[k], v = m.speed[k] * m.seconds;
        this.view[k] = m.from[k] + v * u + (10 * d - 6 * v) * a + (-15 * d + 8 * v) * b + (6 * d - 3 * v) * c;
        this.speed[k] = u < 1 ? (v + 3 * (10 * d - 6 * v) * u * u + 4 * (-15 * d + 8 * v) * a + 5 * (6 * d - 3 * v) * b) / m.seconds : 0;
      }
      if (u >= 1) this.move = null;
    }
    this.placeCamera();
  }
  private placeCamera() {
    const [x, y, z, yaw, shift, fov, light] = this.view, { camera, look } = this.stage, t = this.time - this.shake.start;
    const s = this.shake.size * Math.exp(-t * 5.5);
    if (s < 4e-4) this.shake.size = 0;
    camera.fov = (Math.atan(1 / this.zoom(fov)) * 360) / Math.PI;
    camera.position.set(x, y + s * Math.sin(t * 38), z + s * 0.6 * Math.sin(t * 29));
    camera.rotation.set(0, (-yaw * Math.PI) / 180, s * 0.10 * Math.sin(t * 33));
    look.shift = shift - this.scrolled * 2; look.gate.set(-40, light, -0.35, 0.4);
    look.shade = this.scene === 'desk' ? this.layout.shade : 1e3;
  }

  /** 1 / tan(half the lens angle). On narrow screens the lens opens until the same width fits. */
  private zoom(fov: number) { return 1 / (Math.tan((fov * Math.PI) / 360) * Math.max(1, this.layout.aspect / (this.size.w / this.size.h))); }
  /** The spot on the floor that a view shows at `across` (-1 left edge, 1 right edge), `away` metres from the lens. */
  private spot([ex, , ez, yaw, , fov]: View, across: number, away: number): [number, number] {
    const a = (yaw * Math.PI) / 180, side = (across * away * (this.size.w / this.size.h)) / this.zoom(fov);
    return [ex + Math.sin(a) * away + Math.cos(a) * side, ez - Math.cos(a) * away + Math.sin(a) * side];
  }
  /** A point in the room, in CSS pixels. */
  private project(x: number, y: number, z: number): [number, number] {
    const c = this.stage.camera, a = -c.rotation.y, dx = x - c.position.x, dy = y - c.position.y, dz = z - c.position.z;
    const depth = Math.sin(a) * dx - Math.cos(a) * dz, side = Math.cos(a) * dx + Math.sin(a) * dz, p = 1 / Math.tan((c.fov * Math.PI) / 360);
    return [((side * p * this.size.h) / this.size.w / depth * 0.5 + 0.5) * this.size.w, (0.5 - ((dy * p) / depth - this.stage.look.shift) * 0.5) * this.size.h];
  }
  /** The ray from the lens through a point on the screen. */
  private ray(px: number, py: number) {
    const c = this.stage.camera, a = -c.rotation.y, p = 1 / Math.tan((c.fov * Math.PI) / 360), nx = (px / this.size.w) * 2 - 1, ny = 1 - (py / this.size.h) * 2;
    const side = (nx * this.size.w) / this.size.h / p, up = (ny + this.stage.look.shift) / p, d = [Math.sin(a) + Math.cos(a) * side, up, -Math.cos(a) + Math.sin(a) * side], n = Math.hypot(...d);
    return { o: c.position.toArray(), d: d.map((v) => v / n) };
  }

  // ---------------------------------------------------------------- the word
  private spell(which: number, extra: Partial<Shape> = {}) {
    const [text, size, x, y, z = 0] = this.layout.words[which], mask = shapeOf(text, size, this.tall);
    this.word = which; this.changes++;
    this.sim.build({ masks: [{ mask, x: (-mask.width * CELL) / 2 + x, y, z, depth: 18 }], boxes: everyone, style: 'rise', spare: 'stay', left: [...SHARES[0], ...SHARES[1]], ...extra, ...(this.calm ? { style: 'now' } : {}) });
  }
  get words() { return this.layout.words.map(([text]) => text); }
  /** The next word in the row: "again" in English letters, Hindi, Tamil and Telugu. */
  nextWord() { this.spell((this.word + 1) % this.layout.words.length, { style: 'swap', spare: 'fall' }); }

  /** The recording has played out or is cut short: from here on the physics decides. */
  private land() { if (!this.sliding) return; this.slide.sample(this.slide.seconds, this.pose); this.sliding = this.stage.falling = false; this.haste = 1; this.sim.setPoses(this.pose); }

  /** Two thousand boxes pour in and get up as the word. `done` when it can be read. */
  opening(done: () => void) {
    this.cut('count');
    this.sliding = this.stage.falling = true; this.slideStart = this.time; this.haste = 1.5;
    this.slide.sample(0, this.pose); this.stage.setPoses(this.pose, true);
    this.at(0.15, () => this.go('flood', 1.4));
    this.at(1.6, () => { this.jolt(0.045); this.stage.falling = false; });
    this.at(2.45, () => {      // the smallest box has just landed in front of us, late. Now they rise.
      this.sliding = false; this.haste = 1; this.sim.setPoses(this.pose);
      this.spell(0, { pace: 0.62, last: { box: this.slide.straggler, at: 0.4, ...this.layout.last, misses: true } });
    });
    this.at(2.7, () => this.go('chase', 1.5));
    this.at(4.0, () => this.go('hero', 1.7));
    this.at(5.5, done);
  }
  /** The word stands there already. */
  standing() {
    this.cues.length = 0; this.slide.sample(this.slide.seconds, this.pose); this.sliding = this.stage.falling = false; this.sim.setPoses(this.pose);
    this.spell(0, { style: 'now' }); this.cut('hero');
  }
  /** Straight to the end of the opening. */
  skipOpening(done: () => void) { this.cues.length = 0; this.land(); this.spell(0, { pace: 0.4 }); this.go('hero', 1.2); this.at(1.2, done); }

  // ---------------------------------------------------------------- the hand
  /** The pointer, in CSS pixels. Letters open around it. A finger ploughs through them; a cursor does so only when it is quick, and just rests otherwise. */
  touch(px: number, py: number, on: boolean, finger = false) {
    if (this.sim.calm) return;
    const { o, d } = this.ray(px, py), t = -o[2] / d[2], x = o[0] + d[0] * t, y = o[1] + d[1] * t, at = performance.now() / 1000, dt = Math.max(0.008, at - this.hand.at);      // by the clock on the wall: the show's own may be asleep
    const near = on && t > 0 && Math.abs(x) < 11 && y > -0.6 && y < 12;
    const v = this.hand.on && near ? [(x - this.hand.x) / dt, (y - this.hand.y) / dt, 0] : [0, 0, 0];
    const speed = Math.hypot(v[0], v[1]), cap = Math.min(1, 25 / (speed || 1)), radius = finger ? (speed > 0.3 ? 0.65 : 0) : speed > 2.5 ? Math.min(0.6, 0.2 + speed * 0.03) : 0;
    if (near || this.hand.on) this.sim.pointer({ on: near, o, d, v: v.map((k) => k * cap), power: finger ? 1.4 : 1, radius, force: this.force });
    this.hand = { on: near, x, y, at };
  }
  /** A tap or click: knocks a hole into what stands there. The boxes find their way back. */
  tap(px: number, py: number) { if (!this.sim.calm) this.sim.tap(this.ray(px, py), this.force); }
  /** The further away we stand, the harder the boxes fly, so it looks the same. */
  private get force() { return Math.min(1, this.stage.camera.position.z / 15); }

  // ---------------------------------------------------------------- the desk
  private cleared = false;                  // the word is down: the floor is free for a number
  private count = -1;                       // the number that stands there now, -1 is none
  private wanted = -1;                      // the number that should
  private joins = false;
  private busyUntil = 0;
  private digits: number[][] = [];          // which boxes make which digit
  private seats: string[] = ['', '', '', '', ''];      // who sits on which of the five large boxes, by id
  private rank = [-1, -1, -1, -1, -1];      // and which place in the row that box stands in
  private front: { id: string; name: string; why: string }[] = [];

  /** From the word, or from nothing, to the desk. `seen`: with the word coming down. */
  enter(seen: boolean) {
    this.cues.length = 0; this.touch(0, 0, false);
    if (!seen || this.calm) { this.land(); this.sim.setPoses(this.floor()); this.cut('desk'); return this.clear(); }
    if (this.sliding) {      // still pouring in: the rest falls much faster, and the number gets up straight from the heap
      const left = Math.max(0, this.slide.seconds - this.time + this.slideStart) / 6; this.haste = 6;
      this.at(left, () => { this.land(); this.clear(); }); this.go('desk', left + 1.1);
      return;
    }
    this.sim.topple(HIT, 7.5, [...SHARES[0], ...SHARES[1]]); this.jolt(0.07);
    this.go('desk', 1.6); this.at(0.5, () => this.clear());
  }
  /** Everybody on the floor, the way the landslide left them. */
  private floor() { this.slide.sample(this.slide.seconds, this.pose); return this.pose; }
  /** No time for the journey: the camera is there at once, and the boxes finish on their own. */
  hurry() { this.cues.length = 0; this.land(); this.cut('desk'); this.clear(); }
  private clear() { this.cleared = true; this.sim.heap(this.layout.heap); this.pump(); this.seat(); }
  /** Signed out: the number and the white boxes go, the word comes back. */
  leave() {
    this.cues.length = 0; this.cleared = false; this.count = this.wanted = -1; this.busyUntil = 0; this.digits = [];
    this.land(); this.front = []; this.seats.fill(''); this.rank.fill(-1); for (const i of FRONT) this.stage.plain(i);
    this.sim.heap(null); this.spell(0, { pace: 0.5, spare: 'fall' }); this.go('hero', 1.4);
  }

  /** The number on the floor. `joins`: somebody was just rescued, so a box gets up from the heap and walks into the last digit. */
  number(n: number, joins: boolean) { this.wanted = n; this.joins ||= joins; this.pump(); }
  /** One change at a time. Whatever arrives meanwhile is taken together afterwards. */
  private pump() {
    if (!this.cleared || this.wanted === this.count || this.time < this.busyUntil) return;
    const before = this.count < 0 ? '' : String(this.count), text = String(this.wanted), joins = this.joins && before !== '' && this.wanted > this.count;
    this.count = this.wanted; this.joins = false; this.changes++;
    // Digits that stay the same stay standing. From the first one that differs, everything is built again.
    let from = 0; if (before.length === text.length) while (text[from] === before[from]) from++;
    const gone = this.digits.splice(text.length).flat(), taken = new Set(this.digits.flat());
    while (this.digits.length < text.length) this.digits.push(SHARES[this.digits.length].filter((i) => !taken.has(i)));
    const size = Math.min(112, Math.floor(336 / text.length)), masks: Shape['masks'] = []; let x = -8.75, middle = x;
    for (let k = 0; k < text.length; k++) {
      const mask = shapeOf(text[k], size); middle = x + (mask.width * CELL) / 2;
      if (k >= from) masks.push({ mask, x, y: 0, z: 0, depth: 64, solid: true, boxes: this.digits[k] });
      x += (mask.width + 5) * CELL;
    }
    if (!this.tall) this.layout.heap[0] = x + 0.6;      // the heap begins where the number ends
    let last: Shape['last'];
    if (joins) {
      const i = this.nextInHeap(new Set([...taken, ...this.digits.flat()])), p = this.sim.pose[i * STRIDE], start = Math.max(middle + 1.4, Math.min(p, middle + 5));
      this.digits[text.length - 1].push(i); this.sim.nudge(i);
      last = { box: i, at: 0, near: [middle, 2.0], hop: this.tall ? [middle + 0.5, 2.0] : [start, 4.4], path: this.tall ? [] : [[middle + 0.9, 4.2]] };
    }
    if (gone.length) this.sim.drop(gone);
    this.sim.build({
      masks, boxes: this.digits.slice(from).flat(), spare: 'fall', last,
      ...(this.calm ? { style: 'now' } : before ? { style: 'swap', pace: 0.75, delay: joins ? 0.7 : 0 } : { style: 'rise', pace: 0.26 }),
    } as Shape);
    this.sim.heap(this.layout.heap);
    this.busyUntil = this.time + (before ? 2.6 : 1.6); this.at(this.busyUntil - this.time + 0.01, () => this.pump());
  }
  /** A good one to rescue next: near the front of the heap and big enough to follow with the eye. */
  private nextInHeap(taken: Set<number>) {
    const p = this.sim.pose, [x0, x1, , z1] = this.layout.heap, middle = this.tall ? (x0 + x1) / 2 : x0 + 1.3, free = crowd.filter((i) => !taken.has(i));
    const score = (i: number) => p[i * STRIDE + 2] - Math.abs(p[i * STRIDE] - middle) * 0.5 + p[i * STRIDE + 1] * 0.8;
    const good = free.filter((i) => sizeOf[i] >= 5 && p[i * STRIDE] > x0 - 1 && p[i * STRIDE] < Math.min(7, x1 + 1) && p[i * STRIDE + 2] < z1 + 1);
    return (good.length ? good : free).reduce((a, b) => (score(b) > score(a) ? b : a));
  }

  /** Who needs a person, five at most. Whoever is already there keeps their box; the row closes up when somebody leaves. */
  people(list: { id: string; name: string; why: string }[]) { this.front = list.slice(0, 5); if (this.cleared) this.seat(); }
  private seat() {
    const ids = this.front.map((p) => p.id);
    this.seats.forEach((id, s) => { if (id && !ids.includes(id)) this.seats[s] = ''; });
    for (const id of ids) if (!this.seats.includes(id)) this.seats[this.seats.indexOf('')] = id;
    const who = this.seats.map((id) => this.front.find((p) => p.id === id) ?? { name: '', why: '' });
    void this.stage.labels(who);
    FRONT.forEach((box, s) => {
      const k = ids.indexOf(this.seats[s]), was = this.rank[s];
      if (k === was) return;
      this.rank[s] = k; this.changes++;
      if (k < 0) { this.stage.plain(box); return this.sim.drop([box]); }
      this.stage.flag(box, FLAG.white); this.stage.address(box, s);
      this.sim.put(this.placeOf(box, k, was < 0));
    });
  }
  /** They stand in a row at the front, lids towards us, always in the same part of the picture. On phones they are piled up. */
  private placeOf(box: number, k: number, fresh: boolean): Place {
    const view = this.views.desk, aspect = this.size.w / this.size.h, up = this.tall && k > 2 ? 1 : 0;
    const share = this.tall ? 0.290 : 0.142, away = (0.54 * this.zoom(view[5])) / (2 * share * Math.min(1.78, aspect));      // each box takes this share of the screen's width
    const across = this.tall ? (up ? [-0.33, 0.33][k - 3] : [-0.65, 0, 0.65][k]) : -0.545 + k * 0.334;
    const [x, z] = this.spot(view, across, away + [0, 0.08, -0.03, 0.06, 0.02][k] * (this.tall ? 0.4 : 1));
    return { box, at: [x, halfSizes[box * 3 + 2] * (1 + 2 * up) + 0.001 + up * 0.002, z], turn: yawed(view[3] + [-5, 3, -2, 5, 2][k], 90), wait: fresh ? 0.1 + up * 0.25 + k * 0.09 : 0, time: this.calm ? 0.02 : fresh ? 0.95 : 0.6, flips: fresh && !this.calm ? 1 : 0 };
  }

  // ---------------------------------------------------------------- where things are, for the HTML
  /** The label on the box of this person: four corners in CSS pixels from the top left, or null when it cannot be seen. */
  label(id: string) {
    const s = this.seats.indexOf(id); if (s < 0) return null;
    const i = FRONT[s], cam = this.stage.camera, a = -cam.rotation.y, p = this.sim.pose, o = i * STRIDE, h = i * 3;
    if (Math.sin(a) * (p[o] - cam.position.x) - Math.cos(a) * (p[o + 2] - cam.position.z) < 0.4) return null;
    const lx = halfSizes[h] * ADDRESS[0], y = halfSizes[h + 1], lz = halfSizes[h + 2] * ADDRESS[1], [qx, qy, qz, qw] = p.subarray(o + 4, o + 8);
    const c = [[-lx, -lz], [lx, -lz], [lx, lz], [-lx, lz]].map(([x, z]) => {
      const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      return this.project(p[o] + x + qw * tx + qy * tz - qz * ty, p[o + 1] + y + qw * ty + qz * tx - qx * tz, p[o + 2] + z + qw * tz + qx * ty - qy * tx);
    });
    return (c[1][0] - c[0][0]) * (c[3][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[3][0] - c[0][0]) > 0 ? c : null;      // turned away: we would see it from behind
  }
}
