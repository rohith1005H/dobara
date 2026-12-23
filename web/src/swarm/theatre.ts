// The heavy half: three.js, the physics worker, and the clock that drives them. Only host.ts loads this file, and only when it is needed.
import { facts, note, type Parts } from './begin.ts';
import { readLandslide } from './landslide.ts';
import { prepare, Show, upright } from './show.ts';
import { Sim } from './sim.ts';
import { Stage } from './stage.ts';

export type { Show };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sets everything up without showing it. Throws when this machine cannot do it; `fail` is for trouble later on. */
export async function build(canvas: HTMLCanvasElement, calm: boolean, fail: (why: string) => void, worker: Worker, parts: Parts) {
  // The graphics chip, the physics and the recording get ready at the same time; none needs the other.
  const others = Promise.all([parts.recording.then(readLandslide), parts.physics.then(async (m) => { const sim = new Sim(worker, m); await sim.ready; note('physics ready'); return sim; })]);
  others.catch(() => {});      // looked at below
  await parts.letters;
  const stage = new Stage(canvas, upright()); canvas.addEventListener('webglcontextlost', () => fail('the graphics chip was taken away'));
  if (location.pathname === '/login') prepare();                            // while the shaders are being built. The desk does not need the word
  await stage.ready; note('shaders ready');
  const [slide, sim] = await others, show = new Show(stage, slide, sim);
  if (!canvas.isConnected) throw new Error('no longer wanted');      // it took too long, the recording is playing
  let scale = 1;                                                            // drawn pixels per CSS pixel
  const fit = () => { facts.scale = scale; show.resize(innerWidth, innerHeight, scale); };
  show.sim.onFailed = fail; fit();

  // How fast is this machine? Draw as sharply as it can in about 10 of the 16.7 ms a frame has.
  const full = Math.min(2, devicePixelRatio), measure = () => { const c = show.cost(), why = stage.trouble(); facts.costs.push(c); facts.buffers = why || 'fine'; if (why) throw new Error(why); return c; };
  let cost = measure();
  // Too slow for that? Coarser shadows first, then fewer pixels. Below 20 pictures a second the recording looks better.
  if (cost > 25) { stage.lighten(); facts.light = true; await wait(0); cost = measure(); }
  scale = Math.min(Math.max(full, 1.5), Math.max(0.6, Math.sqrt(10.5 / cost)));
  if (cost > 30) { scale = 0.5; fit(); await wait(0); cost = measure(); if (cost > 50) throw new Error(`too slow: ${Math.round(cost)} ms a frame`); scale = Math.min(0.6, 0.5 * Math.sqrt(Math.max(1, 25 / cost))); }
  if (Math.abs(scale / full - 1) < 0.25) scale = full;                      // close enough: use the screen's own pixels, which look sharpest
  note('measured');
  fit(); addEventListener('resize', fit);
  show.calm = show.sim.calm = calm;

  // If the machine cannot keep up after all, draw fewer pixels.
  let frames = 0, sum = 0, stuck = 0, tried: { scale: number; gap: number } | null = null, watching = true;
  const watch = (gap: number) => {
    if (gap > 250) { frames = sum = 0; if (++stuck > 3) fail('stuck'); return; }      // once: the tab was in the background. Again and again: this will never be a film
    stuck = 0; sum += gap; if (++frames < 60 && sum < 1500) return;
    const average = sum / frames; frames = sum = 0;
    if (average > 80) fail(`too slow after all: ${Math.round(average)} ms a frame`);
    else if (tried && average > tried.gap * 0.9) { scale = tried.scale; watching = false; fit(); }      // it did not help, so something else is slow. Put it back and stop
    else if (average > 21 && !stage.light) { stage.lighten(); facts.light = true; }
    else if (average > 21 && scale > 0.55) { tried = { scale, gap: average }; scale *= 0.8; fit(); }
    else tried = null;
  };

  let last = Promise.resolve(), playing = 0;      // counts up with every start and stop, so an old loop knows that it is over
  return {
    show,
    stop() { playing++; show.wake(); },
    /** Runs the clock and calls `after` once per picture. The clock sleeps while nothing changes; the show wakes it. */
    play(after: () => void) {
      const mine = ++playing; show.wake();
      if (calm) return void (last = last.then(() => pictures(show, after, () => mine === playing)));      // one after the other: they share the physics
      let before = 0, awake = false;
      const loop = (now: number) => {
        if (mine !== playing) return;
        const gap = Math.max(0, now - before); before = now;      // the first frame can carry a time from before we started
        show.frame(Math.min(0.05, gap / 1000)); after(); if (watching) watch(gap); if (gap < 250) { facts.frames++; facts.spent += gap; }
        awake = !show.still; if (awake) requestAnimationFrame(loop);
      };
      show.wake = () => { if (awake || mine !== playing) return; awake = true; before = performance.now(); requestAnimationFrame(loop); };
      show.wake();
    },
  };
}

/**
 * For people who asked for less motion: the same show as a series of still pictures. When something starts to move, the picture
 * fades out, time runs on unseen, and the finished picture fades in.
 */
async function pictures(show: Show, after: () => void, on: () => boolean) {
  const page = document.documentElement.classList; let shown = -1, woken = () => {};
  show.wake = () => woken();
  while (on()) {
    if (show.changes === shown) { show.frame(0); after(); await (show.stage.settled ? new Promise<void>((r) => (woken = r)) : new Promise(requestAnimationFrame)); continue; }
    page.add('turning'); await wait(200);
    for (let k = 0; on() && show.restless && k < 80; k++) await show.exactFrame(0.1, true);
    for (let k = 0; on() && k < 20; k++) await show.exactFrame(1 / 60);
    if (!on()) break;
    shown = show.changes; after(); page.remove('turning'); await wait(250);
  }
  page.remove('turning');
}
