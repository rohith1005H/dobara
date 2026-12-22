// The rules parser: customer text -> structured facts. It never decides what to do;
// engine.ts does. Also: masking for the LLM, IST dates, local address parsing, the output guard.
import { LANGS, HINGLISH_MARKERS, ENGLISH_MARKERS, type Lang, type Slot } from './lang.ts'

export type DayExpr =
  | { kind: 'offset'; days: number }
  | { kind: 'weekday'; day: number } // 0 = Sunday
  | { kind: 'date'; month: number; date: number } // month 1-12
export type AddressParts = { line1?: string; landmark?: string; pincode?: string; badPincode?: string }
export type Parsed = {
  optOut: boolean; strongOptOut: boolean; abuse: boolean; discount: boolean
  refuse: boolean; payOnline: boolean; wantIt: boolean; yes: boolean; no: boolean
  day?: DayExpr; slot?: Slot
  address: AddressParts
  masked: string // what the model is allowed to see
  language: Lang | null
}

const all = Object.values(LANGS)
const SEP = '\\s+'

// Word boundaries that work for every script. Tamil attaches suffixes, so its words only need a start boundary.
// A trailing virama is dropped for those, so "ஆன்லைன்" also matches "ஆன்லைனில்".
function rx(sources: string[], suffixes: boolean) {
  return sources.map((s) => suffixes ? s.replace(/\u0BCD$/, '') : s).map((s) => `(?<![\\p{L}\\p{M}\\p{N}])(?:${s.replace(/ /g, SEP)})${suffixes ? '' : '(?![\\p{L}\\p{M}\\p{N}])'}`)
}
function union(pick: (w: (typeof all)[number]['words']) => string[]) {
  const parts = all.flatMap((l) => rx(pick(l.words), l.suffixes))
  return parts.length ? new RegExp(parts.join('|'), 'giu') : /$^/gu
}
const R = {
  yes: union((w) => w.yes), no: union((w) => w.no),
  optOutStrong: union((w) => w.optOutStrong), optOutWeak: union((w) => w.optOutWeak),
  abuse: union((w) => w.abuse), discount: union((w) => w.discount), refuse: union((w) => w.refuse),
  payOnline: union((w) => w.payOnline), wantIt: union((w) => w.wantIt),
  nearBefore: union((w) => w.nearBefore), nearAfter: union((w) => w.nearAfter),
  pinCue: union((w) => w.pinCue), addressCue: union((w) => w.addressCue), promise: union((w) => w.promise),
}
const has = (re: RegExp, s: string) => { re.lastIndex = 0; return re.test(s) }

// Digits in Devanagari and Tamil script become ASCII, so "२८" and "28" parse the same.
export function normalize(text: string) {
  return text.normalize('NFC')
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0BE6-\u0BEF]/g, (d) => String(d.charCodeAt(0) - 0x0BE6))
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

// --- typo tolerance -------------------------------------------------------------------
// Latin tokens one edit away (two for long words) from a lexicon word are replaced by it,
// so "tommorow", "evning" and "wenesday" parse. Lexicon words under 6 letters are left out:
// "Shanti" would become "shani" (Saturday) and "sakta" would become "sasta" (cheap).
const VOCAB = [...new Set(all.flatMap((l) => Object.values(l.words).flat(2) as string[])
  .filter((s) => /^[a-z]{6,}$/.test(s)))]
function distance(a: string, b: string) { // Damerau-Levenshtein (optimal string alignment)
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
export function fixTypos(text: string) {
  return text.replace(/[A-Za-z]{5,}/g, (tok) => {
    const t = tok.toLowerCase()
    if (VOCAB.includes(t)) return tok
    const max = t.length >= 8 ? 2 : 1
    let best: string | undefined, bestD = max + 1
    for (const v of VOCAB) {
      if (Math.abs(v.length - t.length) > max) continue
      const dd = distance(t, v)
      if (dd < bestD) { best = v; bestD = dd }
    }
    return best ?? tok
  })
}

// --- dates (IST) ----------------------------------------------------------------------
const IST_MS = 330 * 60_000
export const SLOT_START: Record<Slot, number> = { morning: 9, afternoon: 12, evening: 16 }
export const SLOTS: Slot[] = ['morning', 'afternoon', 'evening']

export function istToday(now: Date) { return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10) }
export function istHour(now: Date) { return new Date(now.getTime() + IST_MS).getUTCHours() }
export function addDays(date: string, n: number) { return new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10) }
export function weekday(date: string) { return new Date(date).getUTCDay() }
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000)

export function resolveDay(e: DayExpr, now: Date): string {
  const today = istToday(now)
  if (e.kind === 'offset') return addDays(today, e.days)
  if (e.kind === 'weekday') return addDays(today, (e.day - weekday(today) + 7) % 7)
  const year = Number(today.slice(0, 4))
  const iso = (y: number) => `${y}-${String(e.month).padStart(2, '0')}-${String(e.date).padStart(2, '0')}`
  // "2 Jan" said in late December means next year.
  return dayDiff(iso(year), today) < -60 ? iso(year + 1) : iso(year)
}

export type SlotCheck = 'ok' | 'sunday' | 'past_day' | 'too_far' | 'slot_passed'
// Re-attempts: today to +3 days IST, never Sunday, and a slot today only if it has not started yet.
export function checkSlot(date: string, slot: Slot | undefined, now: Date): SlotCheck {
  const diff = dayDiff(date, istToday(now))
  if (diff < 0) return 'past_day'
  if (diff > 3) return 'too_far'
  if (weekday(date) === 0) return 'sunday'
  if (diff === 0 && slot && istHour(now) >= SLOT_START[slot]) return 'slot_passed'
  if (diff === 0 && !slot && istHour(now) >= SLOT_START.evening) return 'slot_passed'
  return 'ok'
}
export function validDays(now: Date) {
  const today = istToday(now)
  return [0, 1, 2, 3].map((n) => addDays(today, n)).filter((d) => checkSlot(d, undefined, now) === 'ok')
}
export function validSlots(date: string, now: Date) { return SLOTS.filter((s) => checkSlot(date, s, now) === 'ok') }

// The closest bookable (date, slot) to what was asked: same slot first, then fewest days away, later day on a tie.
export function nearestValid(date: string, slot: Slot, now: Date) {
  const options = validDays(now).flatMap((d) => validSlots(d, now).map((s) => ({ date: d, slot: s })))
  options.sort((a, b) => Number(a.slot !== slot) - Number(b.slot !== slot)
    || Math.abs(dayDiff(a.date, date)) - Math.abs(dayDiff(b.date, date)) || dayDiff(b.date, a.date))
  return options[0]
}

// --- day and slot mentions ------------------------------------------------------------
type Mention<T> = { start: number; end: number; value: T }
function mentions<T>(text: string, re: RegExp, value: (m: RegExpExecArray) => T | undefined): Mention<T>[] {
  const out: Mention<T>[] = []
  re.lastIndex = 0
  for (let m; (m = re.exec(text));) {
    const v = value(m)
    if (v !== undefined) out.push({ start: m.index, end: m.index + m[0].length, value: v })
    if (m[0].length === 0) re.lastIndex++
  }
  return out
}
// Overlaps go to the longer match ("day after tomorrow" beats "tomorrow"); then the last mention wins,
// so "not tomorrow, day after" and "kal nahi, parso" pick the correction.
function lastMention<T>(found: Mention<T>[]) {
  const kept = found.filter((a) => !found.some((b) => b !== a && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start))
  return kept.sort((a, b) => a.start - b.start).at(-1)?.value
}
const monthIndex = (word: string) => MONTHS.findIndex((re) => re.test(word)) + 1
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new RegExp(`^(?:${all.flatMap((l) => l.words.months[i]).join('|') || '$^'})`, 'iu'))
const MONTH_ALT = all.flatMap((l) => l.words.months.flat()).join('|')
const DATE_WORD = all.flatMap((l) => l.words.dateWord).join('|')
const DAY_RE: [RegExp, (m: RegExpExecArray) => DayExpr | undefined][] = [
  [union((w) => w.today), () => ({ kind: 'offset', days: 0 })],
  [union((w) => w.tonight), () => ({ kind: 'offset', days: 0 })],
  [union((w) => w.tomorrow), () => ({ kind: 'offset', days: 1 })],
  [union((w) => w.dayAfter), () => ({ kind: 'offset', days: 2 })],
  [union((w) => w.inDays), (m) => { const n = Number(m.slice(1).find(Boolean)); return n <= 9 ? { kind: 'offset', days: n } : undefined }],
  ...[0, 1, 2, 3, 4, 5, 6].map((d) => [union((w) => w.weekdays[d]), () => ({ kind: 'weekday', day: d })] as [RegExp, () => DayExpr]),
  [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH_ALT})`, 'giu'), (m) => dateOf(m[1], monthIndex(m[2]))],
  [new RegExp(`(?<![\\p{L}])(${MONTH_ALT})\\.?\\s*(\\d{1,2})(?!\\d)`, 'giu'), (m) => dateOf(m[2], monthIndex(m[1]))],
  [/(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?![\d/.-])/g, (m) => dateOf(m[1], Number(m[2]))],
  [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th|\\s*(?:${DATE_WORD}))(?![\\p{L}])`, 'giu'), (m) => dateOf(m[1], 0)],
]
// month 0 = "the 28th": this month, or next month if that day has passed (fixed in parseDay).
function dateOf(d: string, month: number): DayExpr | undefined {
  const date = Number(d)
  if (date < 1 || date > 31 || month < 0 || month > 12) return undefined
  return { kind: 'date', month, date }
}
function parseDay(text: string, now: Date): DayExpr | undefined {
  const e = lastMention(DAY_RE.flatMap(([re, f]) => mentions(text, re, f)))
  if (e?.kind === 'date' && e.month === 0) {
    const [, m, d] = istToday(now).split('-').map(Number)
    return { kind: 'date', month: e.date >= d ? m : (m % 12) + 1, date: e.date }
  }
  return e
}

const SLOT_RE: [RegExp, Slot][] = [
  [union((w) => w.morning), 'morning'], [union((w) => w.afternoon), 'afternoon'],
  [union((w) => w.evening), 'evening'], [union((w) => w.tonight), 'evening'],
]
const TIME_RE = /(?<!\d)(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|baje|बजे|மணி)(?![\p{L}])/giu
// "after 6", "by 11", "6 ke baad": a bare hour is only a time next to one of these words.
const TIME_BARE_RE = /(?:\b(?:after|before|by|around|at|till|until)\s+(\d{1,2})(?:[:.](\d{2}))?(?![\d:.\p{L}]))|(?:(?<![\d.])(\d{1,2})\s+(?:ke\s+baad|ke\s+pehle|के\s+बाद))/giu
const pmIfSmall = (h: number) => (h >= 1 && h <= 7 ? h + 12 : h) // nobody books a 5 am delivery
function hourSlot(h: number): Slot | undefined {
  if (h >= 7 && h < 12) return 'morning'
  if (h >= 12 && h < 16) return 'afternoon'
  if (h >= 16 && h <= 21) return 'evening'
}
function parseSlot(text: string): Slot | undefined {
  const found = SLOT_RE.flatMap(([re, s]) => mentions(text, re, () => s))
  found.push(...mentions(text, TIME_RE, (m) => {
    let h = Number(m[1]) % 12
    const suffix = m[3].toLowerCase()
    if (suffix.startsWith('p')) h += 12
    else if (!suffix.startsWith('a')) h = pmIfSmall(h) // "5 baje" means 5 pm
    return hourSlot(h)
  }))
  found.push(...mentions(text, TIME_BARE_RE, (m) => hourSlot(pmIfSmall(Number(m[1] ?? m[3]) % 12 || 12))))
  return lastMention(found)
}

// --- address --------------------------------------------------------------------------
const START_RE = /(?:flat|house|h\.?\s?no|plot|door|shop|bldg|building|block|tower|apt|apartment|room|wing|#|\b[a-z]?-?\d+(?:[a-z]{1,2})?\b)/i
const TIME_WORDS = new RegExp([...SLOT_RE, ...DAY_RE.slice(0, 12)].map(([re]) => re.source).concat(TIME_RE.source, TIME_BARE_RE.source).join('|'), 'iu')
const PIN_RE = new RegExp(`(?:(?:${all.flatMap((l) => l.words.pinCue).join('|')})\\s*(?:no\\.?|number|is|hai|:|-)?\\s*)?(?<![\\d-])(\\d{3}\\s?\\d{2,4}|\\d{4,8})(?![\\d])`, 'giu')

// Pulls house/street, landmark and pincode out of free text, locally: this never goes to the model.
// `asked` says which part we just asked for, so a bare "SBI ATM" can fill the landmark.
export function parseAddress(text: string, city: string, asked?: string): { parts: AddressParts; span?: [number, number] } {
  const parts: AddressParts = {}
  let rest = text
  let spanStart = Infinity, spanEnd = -1
  const mark = (s: number, e: number) => { spanStart = Math.min(spanStart, s); spanEnd = Math.max(spanEnd, e) }

  // Pincode: the last 4-8 digit number, with or without a "pincode" cue. Six digits not starting with 0 is valid.
  const pins = mentions(text, PIN_RE, (m) => m)
  const cued = pins.filter((p) => /\D/.test(p.value[0].replace(p.value[1], '').trim()))
  const pin = (cued.length ? cued : pins).at(-1)
  if (pin) {
    const digits = pin.value[1].replace(/\s/g, '')
    const looksLikePin = cued.includes(pin) || digits.length === 6 || asked === 'pincode' || /(?:^|,)\s*$/.test(text.slice(0, pin.start))
    if (looksLikePin) {
      if (/^[1-9]\d{5}$/.test(digits)) parts.pincode = digits
      else parts.badPincode = digits
      mark(pin.start, pin.end)
      rest = rest.slice(0, pin.start) + ' '.repeat(pin.end - pin.start) + rest.slice(pin.end)
    }
  }

  // Landmark: "near X", "landmark X", "X ke paas", "X के पास", "X அருகில்".
  let lm: { start: number; end: number; name: string } | undefined
  R.nearBefore.lastIndex = 0
  const before = R.nearBefore.exec(rest)
  if (before) {
    const after = rest.slice(before.index + before[0].length)
    const name = after.split(/[,.।\n]| and | aur | pin| deliver/i)[0]
    lm = { start: before.index, end: before.index + before[0].length + name.length, name }
  } else {
    R.nearAfter.lastIndex = 0
    const post = R.nearAfter.exec(rest)
    if (post) {
      const head = rest.slice(0, post.index)
      const cut = Math.max(head.lastIndexOf(','), head.lastIndexOf('.'), head.lastIndexOf('।'))
      let end = post.index + post[0].length
      while (end < rest.length && /[\p{L}\p{M}]/u.test(rest[end])) end++ // the rest of a suffixed word ("அருகில்")
      lm = { start: cut + 1, end, name: head.slice(cut + 1) }
    }
  }
  if (lm) {
    const name = cleanup(lm.name)
    if (name) { parts.landmark = name; mark(lm.start, lm.end) }
    rest = rest.slice(0, lm.start) + ' '.repeat(lm.end - lm.start) + rest.slice(lm.end)
  }

  // House/street: comma-separated pieces from the first house-like token, skipping the city and stopping at time words.
  // `asked` is 'address' while an ADDRESS_ISSUE chat has no address yet: then a bare "Flat 3, MG Road" counts.
  const addressy = parts.pincode || parts.badPincode || parts.landmark || has(R.addressCue, text) || asked === 'line1' || asked === 'address'
  if (addressy) {
    let offset = 0
    const pieces: { s: string; at: number }[] = []
    for (const raw of rest.split(',')) { pieces.push({ s: raw, at: offset }); offset += raw.length + 1 }
    const line: string[] = []
    let started = false
    for (const p of pieces) {
      let s = p.s, at = p.at
      if (!started) {
        // Drop the lead-in: "The address is wrong. It is Flat 302" -> "Flat 302".
        const cut = Math.max(s.lastIndexOf(':'), lastSentenceBreak(s))
        if (cut >= 0) { at += cut + 1; s = s.slice(cut + 1) }
        const m = START_RE.exec(s)
        if (!m || (TIME_WORDS.test(s) && asked !== 'line1')) continue
        at += m.index; s = s.slice(m.index); started = true
      } else if (TIME_WORDS.test(s) || lastSentenceBreak(s) >= 0) {
        const cut = lastSentenceBreak(s)
        if (cut > 0 && !TIME_WORDS.test(s.slice(0, cut))) line.push(s.slice(0, cut))
        break
      }
      const clean = cleanup(s)
      if (!clean || clean.toLowerCase() === city.toLowerCase()) continue
      line.push(clean)
      mark(at, at + s.length)
    }
    if (line.length) parts.line1 = line.join(', ')
    else if (asked === 'line1' && /\p{L}/u.test(rest) && !TIME_WORDS.test(rest)) { parts.line1 = cleanup(rest); mark(0, text.length) }
  }
  if (asked === 'landmark' && !parts.landmark && !parts.line1 && cleanup(rest) && !parts.pincode) {
    parts.landmark = cleanup(rest); mark(0, text.length)
  }
  return { parts, span: spanEnd >= 0 ? [spanStart, spanEnd] : undefined }
}
function lastSentenceBreak(s: string) {
  const m = [...s.matchAll(/[.।!?](?=\s|$)/g)].filter((x) => !/(?:no|nr|opp|h|st|rd)$/i.test(s.slice(0, x.index)))
  return m.length ? m.at(-1)!.index : -1
}
function cleanup(s: string) {
  return s.replace(/^[\s\p{M},.:;-]+|[\s,.:;।-]+$/gu, '').replace(/\s+/g, ' ')
    .replace(/^(?:it is|it's|its|is|my address is|address is|new address is|address|hai|है)\s+/i, '').trim()
}

// --- the whole message ----------------------------------------------------------------
export function detectLanguage(text: string): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta'
  if (/[\u0900-\u097F]/.test(text)) return 'hi'
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  const h = words.filter((w) => HINGLISH_MARKERS.has(w)).length
  const e = words.filter((w) => ENGLISH_MARKERS.has(w)).length
  if (h > e) return 'hinglish'
  if (e > 0 && e >= h) return 'en'
  return null
}

export type Context = { city: string; brand: string; name: string; asked?: string; now: Date }
export function parseRules(raw: string, ctx: Context): Parsed {
  // Brand and customer name are blanked first: "Bewakoof" is a brand here, not an insult, and "Shyam" is a name, not evening.
  let text = blank(normalize(raw), ctx.brand)
  for (const w of ctx.name.split(/\s+/).filter((x) => x.length >= 3)) text = blank(text, w)
  text = fixTypos(text)
  const { parts: address, span } = parseAddress(text, ctx.city, ctx.asked)
  // Dates and slots are read outside the address, so "Sector 21" or "12/4 MG Road" is not a date.
  const outside = span ? text.slice(0, span[0]) + ' '.repeat(span[1] - span[0]) + text.slice(span[1]) : text
  const strongOptOut = has(R.optOutStrong, text)
  const abuse = has(R.abuse, text)
  const refuse = has(R.refuse, text)
  const no = has(R.no, text)
  return {
    strongOptOut,
    optOut: strongOptOut || has(R.optOutWeak, text),
    abuse,
    discount: has(R.discount, text),
    refuse,
    payOnline: has(R.payOnline, text),
    wantIt: !refuse && has(R.wantIt, text),
    yes: !no && has(R.yes, text),
    no,
    day: parseDay(outside, ctx.now),
    slot: parseSlot(outside),
    address,
    masked: maskForModel(text, span, ctx.name),
    language: detectLanguage(text),
  }
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const blank = (text: string, word: string) =>
  word ? text.replace(new RegExp(`(?<![\\p{L}])${escapeRe(word)}(?![\\p{L}])`, 'giu'), (m) => ' '.repeat(m.length)) : text

// --- privacy and safety ---------------------------------------------------------------
// What the model may see: the address is cut out (it is parsed locally), then phones, emails,
// any long number (pincode, phone) and the customer's name are replaced.
export function maskForModel(text: string, addressSpan: [number, number] | undefined, name: string) {
  if (addressSpan) text = text.slice(0, addressSpan[0]) + '[ADDRESS]' + text.slice(addressSpan[1])
  text = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[PHONE]')
    .replace(/\d{4,}/g, '[NUMBER]')
  for (const part of name.split(/\s+/).filter((w) => w.length >= 3)) text = text.replace(new RegExp(escapeRe(part), 'giu'), '[NAME]')
  return text.replace(/\s+/g, ' ').trim()
}

export function hasPromiseWords(text: string) { return has(R.promise, text) }
