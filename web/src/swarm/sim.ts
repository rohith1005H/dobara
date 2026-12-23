// The page's side of the physics: asks the worker for steps, and blends between the last two answers so motion is smooth at any frame rate.
import { N, STRIDE } from './data.ts';
import type { Place, Shape } from './sim.worker.ts';

const DT = 1 / 60;

export class Sim {
  readonly pose = new Float32Array(N * STRIDE);   // what to draw now
  /** Is anything moving? */
  get busy() { return this.moving; }
  set busy(yes) { this.moving = yes; if (yes) this.onBusy(); }
  onBusy = () => {};
  private moving = false;
  calm = false;                                   // for people who asked for less motion: boxes do not flinch when pointed at
  landed = 0;
  cost = 0;                                       // milliseconds per physics step, for the speed read-out
  time = 0;
  onFailed: (why: string) => void = () => {};     // the worker is gone: nothing will move any more
  private older = { time: 0, pose: new Float32Array(N * STRIDE) };
  private newer = { time: 0, pose: new Float32Array(N * STRIDE) };
  private spare = new Float32Array(N * STRIDE);
  private waiting = false;
  private debt = 0;
  private shown = -1;
  private answered: (() => void) | null = null;
  readonly ready: Promise<void>;

  constructor(private worker: Worker, physics: WebAssembly.Module) {
    this.ready = new Promise((done, fail) => {
      const failed = (why: string) => { fail(new Error(why)); this.onFailed(why); }, late = setTimeout(() => failed('physics worker: no answer'), 15000);
      this.worker.onmessage = ({ data: m }) => {
        if (m.type === 'ready') { clearTimeout(late); return done(); }
        if (m.type === 'failed') return failed(m.why);
        this.spare = this.older.pose;
        this.older = this.newer; this.newer = { time: m.time, pose: m.pose };
        this.busy = m.busy; this.landed = m.landed; this.cost += (m.cost - this.cost) * 0.1;
        this.waiting = false; this.answered?.();
      };
      this.worker.onerror = (e) => failed(`physics worker: ${e.message}`);
    });
    this.worker.postMessage({ type: 'start', physics });
  }

  setPoses(pose: Float32Array) {
    this.worker.postMessage({ type: 'poses', pose });
    this.pose.set(pose); this.older.pose.set(pose); this.newer.pose.set(pose);
  }
  build(shape: Shape) { this.busy = true; this.worker.postMessage({ type: 'build', shape }); }
  put(place: Place) { this.busy = true; this.worker.postMessage({ type: 'put', place }); }
  /** Where loose boxes belong: left, right, back, front. Null: anywhere. */
  heap(heap: number[] | null) { this.busy = true; this.worker.postMessage({ type: 'heap', heap }); }
  nudge(box: number) { if (this.calm) return; this.busy = true; this.worker.postMessage({ type: 'nudge', box }); }
  drop(boxes: number[], within = 0.3) { this.busy = true; this.worker.postMessage({ type: 'drop', boxes, within }); }
  topple(at: number[], power: number, left: number[] = []) { this.busy = true; this.worker.postMessage({ type: 'topple', at, power, left }); }
  pointer(pointer: { on: boolean; o: number[]; d: number[]; v: number[]; power: number; radius: number; force: number }) { this.busy = true; this.worker.postMessage({ type: 'pointer', pointer }); }

  tap(ray: { o: number[]; d: number[] }, force: number) { this.busy = true; this.worker.postMessage({ type: 'tap', ray, force }); }

  /** Nothing moves and the last answer has been shown. */
  get still() { return !this.busy && !this.waiting && this.time === this.newer.time; }

  private ask(steps: number) { this.waiting = true; this.worker.postMessage({ type: 'step', steps, buffer: this.spare }, [this.spare.buffer]); }

  /** Real time. Returns true if the picture changed. */
  update(dt: number) {
    this.debt = Math.min(this.debt + dt, 0.1);
    if (this.busy && !this.waiting && this.debt >= DT) {
      const steps = Math.min(2, Math.floor(this.debt / DT));
      this.debt -= steps * DT;
      this.ask(steps);
    }
    const { older: a, newer: b } = this;
    this.time = Math.min(b.time, Math.max(this.time + dt, a.time, b.time - 2.5 * DT));
    if (this.time === this.shown) return false;
    this.shown = this.time;
    this.blend(b.time > a.time ? (this.time - a.time) / (b.time - a.time) : 1);
    return true;
  }

  /** Exact time, for recording: takes the steps and waits for them. */
  async advance(steps: number) {
    if (!this.busy) return false;
    const answer = new Promise<void>((r) => (this.answered = r));
    this.ask(steps); await answer; this.answered = null;
    this.pose.set(this.newer.pose); this.time = this.shown = this.newer.time;
    return true;
  }

  private blend(u: number) {
    const a = this.older.pose, b = this.newer.pose, p = this.pose;
    for (let o = 0; o < p.length; o += STRIDE) {
      p[o] = a[o] + (b[o] - a[o]) * u; p[o + 1] = a[o + 1] + (b[o + 1] - a[o + 1]) * u; p[o + 2] = a[o + 2] + (b[o + 2] - a[o + 2]) * u; p[o + 3] = b[o + 3];
      const s = a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6] + a[o + 7] * b[o + 7] < 0 ? -u : u;
      const x = a[o + 4] * (1 - u) + b[o + 4] * s, y = a[o + 5] * (1 - u) + b[o + 5] * s, z = a[o + 6] * (1 - u) + b[o + 6] * s, w = a[o + 7] * (1 - u) + b[o + 7] * s;
      const n = 1 / Math.sqrt(x * x + y * y + z * z + w * w || 1);
      p[o + 4] = x * n; p[o + 5] = y * n; p[o + 6] = z * n; p[o + 7] = w * n;
    }
  }
}
