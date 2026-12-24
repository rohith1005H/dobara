// The light half of the swarm, loaded with every page. It owns the picture behind the sign-in form and the console, fetches the heavy
// half (theatre.ts) the first time one of them is opened, and says when to fall back to the flat version. Without it both still work.
import { useEffect, useSyncExternalStore } from 'react'
import type { Show } from './theatre.ts'
import { asked, facts, note, parts } from './begin.ts'
import { chip, PHONE } from './chip.ts'

export type Person = { id: string; name: string; why: string }
type Room = 'door' | 'desk' | null
type View = {
  mode: 'loading' | 'boxes' | 'flat'
  /** The opening is playing, or the word is turning into the desk. Both can be skipped. */
  playing: boolean
  /** Which of the four languages the word is in. */
  word: number
}

let view: View = { mode: 'loading', playing: false, word: 0 }
const listeners = new Set<() => void>()
const tell = (change: Partial<View>) => { view = { ...view, ...change }; listeners.forEach((l) => l()) }
export const useSwarm = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => view, () => view)

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const SEEN = 'dobara.opening-seen'
const saw = () => { try { return sessionStorage.getItem(SEEN) !== null } catch { return false } }
const seen = () => !asked && saw()
/** The word stands there from the start: this tab has seen the opening. A new visit plays it again. */
export const standing = seen()
const remember = () => { try { sessionStorage.setItem(SEEN, '1') } catch { /* no storage: it plays again after a reload */ } }

let theatre: Awaited<ReturnType<typeof import('./theatre.ts')['build']>> | null = null
let canvas: HTMLCanvasElement | null = null, worker: Worker | null = null, started = false
let wanted: Room = null, room: Room = null      // where the page is, and where the boxes are
let count: { n: number; joins: boolean } | null = null, people: Person[] = []
const frames = new Set<() => void>()

/** The page is at the sign-in form, at the console, or (null) somewhere without boxes. */
export function useRoom(next: Room) {
  useEffect(() => {
    wanted = next; queueMicrotask(arrive)
    return () => { wanted = null; queueMicrotask(arrive) }
  }, [next])
}

function arrive() {
  if (wanted && !started) { started = true; void start() }
  if (!theatre || !canvas) return
  restage()
  canvas.hidden = !wanted
  if (!wanted) { theatre.stop(); stopIdle(); if (view.playing) tell({ playing: false }); return }
  const { show } = theatre, from = room; room = wanted
  if (from === room) { theatre.play(after); if (room === 'door') idle(); return }
  if (room === 'desk') {
    const see = from === 'door' && !canvas.classList.contains('dark')
    stopIdle(); show.enter(see); send()
    if (see && !calm) { const mine = Symbol(); turn = mine; tell({ playing: true }); setTimeout(() => turn === mine && done(), 1200) }      // by the clock on the wall, so a slow machine does not make anybody wait
  } else if (from === 'desk') { count = null; people = []; show.leave(); tell({ word: 0 }); idle() }
  else if (calm || seen()) { show.standing(); idle() }
  else { tell({ playing: true }); show.opening(opened) }
  theatre.play(after)
}
let turn: symbol | null = null
const done = () => { turn = null; tell({ playing: false }) }
const opened = () => { note('opening over'); remember(); done(); idle() }
const after = () => {
  note('first picture')
  const sim = theatre?.show.sim      // a word that stands there from the start takes the physics a moment; until then the last test picture would show
  if (room !== 'door' || view.playing || !sim?.busy || sim.time > 0.04) canvas!.classList.remove('dark')
  frames.forEach((f) => f())
}

/** Straight to the end of whatever is playing. */
export function skip() {
  if (!view.playing || !theatre) return
  if (room === 'desk') { theatre.show.hurry(); done() } else theatre.show.skipOpening(opened)
}

if (import.meta.env.DEV) Object.assign(window, { swarm: () => theatre?.show })      // to look inside while developing

async function start() {
  if (asked) { const skipped = saw(); await import('./why.ts').then((w) => w.watch(() => ({ ...view, room, skipped, canvas })), () => {}) }
  try {
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))      // the page shows first: the first use of WebGL can hold it up for half a second
    chip((name) => { facts.chip = name; note('chip known') })
    worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
    const loading = parts()
    // A still picture is not a show: when the 3D takes too long, the recording plays instead. The recording is the bigger download, so on a slow line
    // waiting is still quicker; the first limit is for a line that has died, the second for a phone that cannot cope.
    const late = (seconds: number, what: string) => setTimeout(() => theatre || flat(`${what} took more than ${seconds} s`), seconds * 1000)
    late(25, 'loading'); Promise.all(Object.values(loading)).then(() => late(5, 'getting ready'), () => {})
    canvas = document.createElement('canvas')
    canvas.width = innerWidth; canvas.height = innerHeight      // its size from the start: a change waits for everything the graphics chip still has to do
    canvas.className = 'swarm dark'; canvas.setAttribute('aria-hidden', 'true')
    document.body.prepend(canvas)
    const built = await (await loading.theatre).build(canvas, calm, flat, worker, loading)
    if (gaveUp()) return
    theatre = built
    tell({ mode: 'boxes' }); arrive()
    for (const e of ['resize', 'focusout']) addEventListener(e, restage)
  } catch (e) { flat(e) }
}
/** Turning a phone changes the whole staging, so the page starts again. Never while somebody types or has written something: then it waits until
 *  they have left the field empty, or for the next page. */
function restage() {
  if (!theatre || !wanted || theatre.show.tall === matchMedia(PHONE).matches) return
  const writing = document.activeElement?.matches('input, textarea') || [...document.querySelectorAll<HTMLInputElement>('[type=password], textarea')].some((e) => e.value)
  if (!writing) location.reload()
}
const gaveUp = () => view.mode === 'flat'
function flat(why: unknown) {
  if (gaveUp()) return
  console.warn('Dobara without 3D:', why); facts.reason ||= String(why); note('gave up on 3D')
  theatre?.stop(); theatre = null; canvas?.remove(); worker?.terminate(); stopIdle()
  document.documentElement.classList.remove('turning')
  tell({ mode: 'flat', playing: false, word: 0 })
}

// ---- the word takes turns in four languages while nobody touches anything
let quiet = 0
const stopIdle = () => clearTimeout(quiet)
/** Once through all four and back to the first. Then it rests until somebody moves: a page left open must not drain a battery. */
function idle(turns = 0) {
  stopIdle(); if (calm || (turns >= 4 && theatre?.show.word === 0)) return
  quiet = window.setTimeout(async () => {
    if (!theatre || room !== 'door') return
    if (document.hidden) return document.addEventListener('visibilitychange', () => idle(turns), { once: true })
    const { show } = theatre, next = show.words[(show.word + 1) % 4]
    await document.fonts.load('800 40px "Anek Again"', next)
    if (!theatre || wanted !== 'door' || view.playing) return
    show.nextWord(); show.at(0.4, () => tell({ word: show.word })); idle(turns + 1)
  }, 6500)
}
const free = (e: Event) => !(e.target as HTMLElement).closest?.('form, a, button, input, select, summary, label, [popover], .reader, .list-pane')
addEventListener('pointermove', (e) => {
  if (!theatre || wanted !== 'door' || view.playing) return
  theatre.show.touch(e.clientX, e.clientY, free(e), e.pointerType !== 'mouse'); idle()
})
addEventListener('pointerdown', (e) => {
  if (!theatre || wanted !== 'door' || view.playing || !e.isPrimary || !free(e)) return
  theatre.show.tap(e.clientX, e.clientY); theatre.show.touch(e.clientX, e.clientY, true, e.pointerType !== 'mouse'); idle()
})
// A finger that lifts is gone; a cursor stays where it is.
for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (e) => { if (e.pointerType !== 'mouse' && wanted === 'door') theatre?.show.touch(0, 0, false) })
// At the desk only a finished tap counts, never the start of a scroll.
addEventListener('click', (e) => { if (theatre && wanted === 'desk' && !view.playing && free(e)) theatre.show.tap(e.clientX, e.clientY) })
document.addEventListener('pointerleave', () => { if (wanted === 'door') theatre?.show.touch(0, 0, false) })

// ---- what the console tells the boxes
function send() { if (theatre && room === 'desk') { if (count) theatre.show.number(count.n, count.joins); theatre.show.people(people); if (count) count.joins = false } }
/** The number to stand there. `joins`: it went up because somebody was rescued just now. */
export function showNumber(n: number, joins: boolean) { count = { n, joins }; send() }
export function showPeople(list: Person[]) { people = list; send() }
export function scrolled(y: number) { if (theatre) { theatre.show.scrolled = y / innerHeight; theatre.show.stage.refresh() } }
/** Calls back after every drawn picture; `where` tells where somebody's label is on the screen. */
export function onFrame(f: (where: Show['label']) => void) {
  const call = () => theatre && f((id) => theatre!.show.label(id))
  frames.add(call); return () => { frames.delete(call) }
}
