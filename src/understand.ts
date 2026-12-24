// The rules parser: customer text -> structured facts. It never decides what to do;
// engine.ts does. Also: masking for the LLM, IST dates, local address parsing, the output guard.
import { LANGS, HINGLISH_MARKERS, ENGLISH_MARKERS, TAMIL_MARKERS, TELUGU_MARKERS, type Lang, type Slot } from './lang.ts'

export type DayExpr = (
  | { kind: 'offset'; days: number }
  | { kind: 'weekday'; day: number } // 0 = Sunday
  | { kind: 'date'; month: number; date: number } // month 1-12
  | { kind: 'nextWeek' } // its Monday
) & { after?: boolean } // "after friday", "kal ke baad": the day after it
export type AddressParts = { line1?: string; landmark?: string; pincode?: string; badPincode?: string }
export type Parsed = {
  optOut: boolean; strongOptOut: boolean; abuse: boolean; discount: boolean
  refuse: boolean; payOnline: boolean; wantIt: boolean; no: boolean
  yes: boolean // a yes word somewhere in the message ("ok wait", "yes but ..."): enough to ask again, never to write
  plain: boolean // nothing in the message but what we read below and polite words (see onlyYes): "thanks", "today please"
  plainNo: boolean // nothing but a no
  plainYes: boolean // plain, with a yes in it: the only thing that lets the engine write what it proposed
  hold: boolean // "wait", "let me think"
  day?: DayExpr; slot?: Slot
  negatedTime?: boolean // "not tomorrow", "kal nahi": a day or slot was ruled out
  choice?: number // the whole message is one digit, an answer to numbered options
  refuseReason?: boolean // "it was damaged", "already bought it": a reason for refusing (the engine uses it only in refused chats)
  human: boolean // asks for a person on our side
  maybeOptOut?: boolean // "don't send" and no word of what, or only the model read a "stop": we ask instead of opting out
  missed?: boolean // "nobody came", "not at home"
  desk?: 'received' | 'exchange' | 'paid' | 'trouble' // "already delivered", "I want an exchange", "already paid", "wrong number": only the desk can help
  anyTime?: boolean // "anytime", "asap": the first free slot
  complaint?: boolean // "useless service": sorry, and the question again
  cash?: boolean // "cash is ready"
  change?: 'day' | 'time' | 'address' | 'any' // what they want changed, without saying to what
  asksAbout?: boolean; sameAddress?: boolean // "who are you?", "which address do you have?"
  note?: boolean // "give it to the guard", "call before coming": a message for the courier, which we cannot pass on
  dontSend?: boolean // "don't send" and nothing more: with the order named it is a refusal, without it a maybeOptOut
  guessed?: boolean // set by merge() in llm.ts: the rules found nothing, so all of this is the model's reading
  address: AddressParts
  masked: string // what the model is allowed to see
  language: Lang | null
}

const all = Object.values(LANGS)
type W = (typeof all)[number]['words']

// One regex source per word, with word boundaries that work for every script.
// " ?" is an optional space and " " one or more. Tamil and Telugu script words are stems: only their start is
// bounded, a trailing virama is dropped ("ஆன்லைன்" matches "ஆன்லைனில்", "ఆఫీస్" matches "ఆఫీసులో"), and so is a
// final "ம்" or "ం" on longer words ("மதியம்" matches "மதியத்துல", "సాయంత్రం" matches "సాయంత్రానికి").
// Latin words, romanised Tamil and Telugu included, are bounded on both sides.
const START = '(?<![\\p{L}\\p{M}\\p{N}])', END = '(?![\\p{L}\\p{M}\\p{N}])'
function word(source: string, suffixes: boolean) {
  let s = source.normalize('NFC').replace(/ \?/g, '\\s*').replace(/ /g, '\\s+')
  const stem = suffixes && /[^\x00-\x7f]/.test(source)
  if (stem) s = s.length > 4 && s.endsWith('ம்') ? s.slice(0, -2) : s.length > 3 && s.endsWith('ం') ? s.slice(0, -1) : s.replace(/[\u0BCD\u0C4D]$/, '')
  return { s, stem }
}
function rx(source: string, suffixes: boolean) {
  const { s, stem } = word(source, suffixes)
  return `${START}(?:${s})${stem ? '' : END}`
}
// The boundaries are the slow part to compile, so neighbouring words share them: (?<!x)(?:(?:a|b)(?!x)|stem).
function union(pick: (w: W) => string[], packs = all) {
  const groups: { stem: boolean; words: string[] }[] = []
  for (const l of packs) for (const w of pick(l.words)) {
    const { s, stem } = word(w, l.suffixes), last = groups.at(-1)
    if (last?.stem === stem) last.words.push(s)
    else groups.push({ stem, words: [s] })
  }
  return groups.length ? new RegExp(`${START}(?:${groups.map((g) => `(?:${g.words.join('|')})${g.stem ? '' : END}`).join('|')})`, 'giu') : /$^/gu
}
const R = {
  noOrPolite: union((w) => [...w.no, ...w.polite]), yes: union((w) => w.yes), no: union((w) => w.no), yesOrPolite: union((w) => [...w.yes, ...w.polite]), hold: union((w) => w.hold),
  timeCue: union((w) => [...w.beforeCue, ...w.byCue, ...w.afterCue, ...w.atCue]), past: union((w) => w.past),
  optOutStrong: union((w) => w.optOutStrong), optOutWeak: union((w) => w.optOutWeak),
  msgNoun: union((w) => w.msgNoun), stopVerb: union((w) => w.stopVerb), notStop: union((w) => w.notStop),
  sendNeg: union((w) => w.sendNeg), dontDeliver: union((w) => [...w.sendNeg, ...w.comeNeg]), dayRef: union((w) => [...w.dayRef, ...w.now]), dontReturn: union((w) => w.dontReturn), returnAsked: union((w) => w.returnAsked),
  missed: union((w) => w.missed), anyDay: union((w) => w.anyDay), received: union((w) => w.received), exchange: union((w) => w.exchange),
  orderNoun: union((w) => w.orderNoun),
  abuse: union((w) => w.abuse), discount: union((w) => w.discount), refuse: union((w) => w.refuse),
  payOnline: union((w) => w.payOnline), wantIt: union((w) => w.wantIt),
  nearBefore: union((w) => w.nearBefore), nearAfter: union((w) => w.nearAfter), selfPlace: union((w) => w.selfPlace),
  pinCue: union((w) => w.pinCue), addressCue: union((w) => w.addressCue), streetWord: union((w) => w.streetWord),
  negPre: union((w) => w.negPre), negPost: union((w) => w.negPost), unsure: union((w) => w.unsure),
  promise: union((w) => w.promise), busyWord: union((w) => w.busyWord), dropOff: union((w) => w.dropOff),
  refuseReason: union((w) => w.refuseReason),
  anyTime: union((w) => w.anyTime), complaint: union((w) => w.complaint), aimed: union((w) => w.aimed), trouble: union((w) => w.trouble), paid: union((w) => w.paid),
  cash: union((w) => w.cash), asksAbout: union((w) => w.asksAbout), change: union((w) => w.change), other: union((w) => w.other), dayWord: union((w) => w.dayWord),
  timeWord: union((w) => w.timeWord), newDay: union((w) => w.newDay), addressOff: union((w) => w.addressOff), moved: union((w) => w.moved), sameAddress: union((w) => w.sameAddress),
  besideWord: union((w) => w.besideWord),
  human: union((w) => w.human), callMe: union((w) => w.callMe), callCue: union((w) => w.callCue), botWord: union((w) => w.botWord),
}
const has = (re: RegExp, s: string) => { re.lastIndex = 0; return re.test(s) }
// Replaces every match (and the rest of a suffixed word) with spaces, keeping positions.
function blankAll(re: RegExp, s: string) {
  return s.replace(re, (m) => ' '.repeat(m.length)).replace(/(?<= )[\p{M}]+/gu, (m) => ' '.repeat(m.length))
}
// Clause breaks: punctuation and "but". Negation and "stop + messages" only count inside one clause.
const CLAUSE = /[,.;!?।\n]|\s(?:but|lekin|magar|लेकिन|मगर|ஆனா|ஆனால்|కానీ|kaani)\s/iu

// "ha" is a yes, but three or more in a row are laughter. Read as "lol", which is no word we know.
const LAUGHTER = /(?<![\p{L}\p{M}])(?:(?:ha+|हा|హా|ஹா)(?![\p{L}\p{M}])[\s,.!]*){3,}/giu

// Digits in Devanagari, Tamil and Telugu script become ASCII, so "२८" and "28" parse the same. Zero-width joiners
// only change how a word is drawn ("మెసేజ్‌లు"), so they are dropped.
export function normalize(text: string) {
  return text.normalize('NFC')
    .replace(/[\u200C\u200D]/g, '')
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u0BE6-\u0BEF]/g, (d) => String(d.charCodeAt(0) - 0x0BE6))
    .replace(/[\u0C66-\u0C6F]/g, (d) => String(d.charCodeAt(0) - 0x0C66))
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

// --- typo tolerance -------------------------------------------------------------------
// Latin tokens one edit away (two for long words) from a lexicon word are replaced by it,
// so "tommorow", "evning" and "wenesday" parse. Lexicon words under 6 letters are left out:
// "Shanti" would become "shani" (Saturday) and "sakta" would become "sasta" (cheap). Known romanised words
// are never changed: "chesta" (Telugu, "I'll do it") must not become "chetta" (rubbish). "mangal" (Tuesday) is left
// out too: "manga", "mangai" and "mangao" are everyday forms of "ordered". The long "mangalvaar" is still matched.
// A typo is never read as an insult, a complaint or something only the desk can solve. The address is never touched (parseRules).
const VOCAB = [...new Set(all.flatMap(({ words: { polite, hold, abuse, complaint, trouble, paid, asksAbout, ...words } }) => Object.values(words).flat(2) as string[])
  .filter((s) => /^[a-z]{6,}$/.test(s) && s !== 'mangal'))]
const EVERYDAY = 'ground round blood drive driver river officers prepared parel mondal peeche shukriya'.split(' ') // one letter away from a word we look for
const KNOWN = new Set([...EVERYDAY, ...HINGLISH_MARKERS, ...TAMIL_MARKERS, ...TELUGU_MARKERS, ...ENGLISH_MARKERS])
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
    if (VOCAB.includes(t) || KNOWN.has(t)) return tok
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
export const SLOT_END: Record<Slot, number> = { morning: 12, afternoon: 16, evening: 20 }
export const SLOTS: Slot[] = ['morning', 'afternoon', 'evening']

export function istToday(now: Date) { return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10) }
export function istHour(now: Date) { return new Date(now.getTime() + IST_MS).getUTCHours() }
export function addDays(date: string, n: number) { return new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10) }
export function weekday(date: string) { return new Date(date).getUTCDay() }
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000)

export function resolveDay({ after, ...e }: DayExpr, now: Date): string {
  if (after) return addDays(resolveDay(e, now), 1)
  const today = istToday(now)
  if (e.kind === 'offset') return addDays(today, e.days)
  if (e.kind === 'nextWeek') return addDays(today, (8 - weekday(today)) % 7 || 7)
  if (e.kind === 'weekday') return addDays(today, (e.day - weekday(today) + 7) % 7)
  // A date without a year is the one closest to today: "2 Jan" in late December is next year,
  // "31 Dec" on 1 January is yesterday (so it is answered as passed, not as too far ahead).
  const year = Number(today.slice(0, 4))
  const iso = (y: number) => `${y}-${String(e.month).padStart(2, '0')}-${String(e.date).padStart(2, '0')}`
  return [year - 1, year, year + 1].map(iso).sort((a, b) => Math.abs(dayDiff(a, today)) - Math.abs(dayDiff(b, today)))[0]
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
// Overlaps go to the longer match ("day after tomorrow" beats "tomorrow"), in text order.
function longest<T>(found: Mention<T>[]) {
  return found.filter((a) => !found.some((b) => b !== a && b.start <= a.start && b.end >= a.end && b.end - b.start > a.end - a.start))
    .sort((a, b) => a.start - b.start)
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
  // Not "4-6" or "10-12": with a dash and both up to 12 they are hours (RANGE_RE).
  [/(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?![\d/.-])/g, (m) => (!m[3] && m[0].includes('-') && Number(m[1]) <= 12 ? undefined : dateOf(m[1], Number(m[2])))],
  // Not "3rd floor", "2nd cross" or "3rd time".
  [new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th|\\s*(?:${DATE_WORD}))(?![\\p{L}\\p{M}]|\\s*(?:floor|cross|main|street|lane|block|phase|stage|sector|avenue|building|gate|time|attempt|manzil)\\b)`, 'giu'), (m) => dateOf(m[1], 0)],
  [union((w) => w.nextWeek), () => ({ kind: 'nextWeek' })],
  // Named days: "christmas" = 25 Dec, "naya saal" = 1 Jan.
  ...[...new Set(all.flatMap((l) => Object.keys(l.words.holidays)))].map((md) => [union((w) => w.holidays[md] ?? []),
    () => ({ kind: 'date', month: Number(md.slice(0, 2)), date: Number(md.slice(3)) })] as [RegExp, () => DayExpr]),
]
// month 0 = "the 28th": this month, or next month if that day has passed (fixed in scanTime).
function dateOf(d: string, month: number): DayExpr | undefined {
  const date = Number(d)
  if (date < 1 || date > 31 || month < 0 || month > 12) return undefined
  return { kind: 'date', month, date }
}

// Slots, from words ("shaam") and clock times ("6 pm", "11 baje", "6 மணிக்கு").
const SLOT_RE: [RegExp, Slot][] = [
  [union((w) => w.morning), 'morning'], [union((w) => w.afternoon), 'afternoon'],
  [union((w) => w.evening), 'evening'], [union((w) => w.tonight), 'evening'],
]
const TIME_RE = /(?<!\d)(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|baje|bje|बजे|o'?clock)(?![\p{L}])/giu
// "6 மணிக்கு", "5 గంటలకు", "7 mani", "7 gantalaki": the ending glued to the hour is read as a cue ("மணிக்குள்" = by).
// Telugu "11 ki" too. Not "2 గంటల్లో" (in two hours).
const TA_TIME_RE = /(?<!\d)(\d{1,2})(?:[:.](\d{2}))?\s*(?:மணி|గంట(?!ల్లో|లో)|(?:mani|gantal?)(?![a-z]*lo\b)|(?:ki|కి|కు)(?![\p{L}\p{M}]))/giu
// A bare number is a time only next to a cue ("after 6", "11 se pehle"); never "2 days" or "12th".
const NOT_HOURS = String.raw`(?![\d:./%-]|\s*(?:days?|din|दिन|hours?|hrs?|ghante|घंटे|mins?|minutes?|rs|₹|st|nd|rd|th|baar)(?![\p{L}])|\s*(?:நாள|மணி ?நேர|రోజు|గంటల్లో))`
const BARE_RE = new RegExp(String.raw`(?<![\d:./-])(\d{1,2})(?:[:.](\d{2}))?` + NOT_HOURS.replace('%-]', '%]'), 'giu')
// "4-6 pm", "10 to 12", "4 se 6 baje", "between 2 and 4": the first hour names the slot.
const RANGE_RE = new RegExp(String.raw`(?<![\d:./-])(?:between\s+)?(\d{1,2})(?:[:.]\d{2})?\s*([ap]\.?m\b\.?|baje|बजे)?\s*(?:[-–—]|to|till|until|se|से|(?<=between\s.*)and|నుండి|నుంచి|nundi|nunchi|முதல்|mudhal)\s*(\d{1,2})(?:[:.]\d{2})?(?!\d)\s*([ap]\.?m\b\.?)?` + NOT_HOURS, 'giu')
const cueFirst = all.filter((l) => l.cueFirst), cueAfter = all.filter((l) => !l.cueFirst)
const atEnd = (re: RegExp) => new RegExp(`(?:${re.source})\\s*$`, 'iu')
const CUE = {
  preBefore: atEnd(union((w) => w.beforeCue, cueFirst)), preBy: atEnd(union((w) => w.byCue, cueFirst)),
  preAfter: atEnd(union((w) => w.afterCue, cueFirst)), preAt: atEnd(union((w) => w.atCue, cueFirst)),
  postBefore: union((w) => w.beforeCue, cueAfter), postBy: union((w) => w.byCue, cueAfter), postAfter: union((w) => w.afterCue, cueAfter),
}
// "Friday ke baad", "நாளைக்கு அப்புறம்": right behind the day. "Kal baad mein" is "tomorrow, later".
const AFTER_DAY = new RegExp(`^[\\p{L}\\p{M}]*\\s*(?:${CUE.postAfter.source})(?!\\s+(?:me|mein|में)(?![\\p{L}\\p{M}]))`, 'iu')
const TILL_DAY = new RegExp(`^[\\p{L}\\p{M}]*\\s*(?:${CUE.postBy.source})`, 'iu')
const pmIfSmall = (h: number) => (h >= 1 && h <= 7 ? h + 12 : h) // nobody books a 5 am delivery
function hourSlot(h: number): Slot | undefined {
  if (h >= 7 && h < 12) return 'morning'
  if (h >= 12 && h < 16) return 'afternoon'
  if (h >= 16 && h <= 21) return 'evening'
}
// "before 2 pm" = the latest slot that is over by then (morning); "before 11" = the slot it falls in.
function slotBefore(h: number): Slot | undefined {
  return [...SLOTS].reverse().find((s) => SLOT_END[s] <= h) ?? hourSlot(h - 0.5)
}
// The rest of a glued word plus the next two words, cut at a clause break.
function wordsAfter(text: string, from: number, to = text.length) {
  return (text.slice(from, to).split(CLAUSE)[0].match(/^[\p{L}\p{M}]*(?:\s+\S+){0,2}/u) ?? [''])[0]
}
function wordsBefore(text: string, from: number, to: number) {
  return text.slice(from, to).split(CLAUSE).at(-1)!.trim().split(/\s+/).slice(-3).join(' ')
}
type Cue = 'before' | 'by' | 'after' | 'at' | undefined
function cue(text: string, m: { start: number; end: number }): Cue {
  const head = text.slice(Math.max(0, m.start - 24), m.start), tail = wordsAfter(text, m.end)
  // "in office till 5", "5 बजे तक ऑफिस में": busy until then means free after it.
  const busy = () => has(R.busyWord, clauseAt(text, m.start))
  if (CUE.preBefore.test(head) || has(CUE.postBefore, tail)) return busy() ? 'after' : 'before'
  if (CUE.preBy.test(head) || has(CUE.postBy, tail)) return busy() ? 'after' : 'by'
  if (CUE.preAfter.test(head) || has(CUE.postAfter, tail)) return 'after'
  if (CUE.preAt.test(head)) return 'at'
}
function clauseAt(text: string, at: number) {
  return text.slice(0, at).split(CLAUSE).at(-1)! + text.slice(at).split(CLAUSE)[0]
}
// "Noon" is a moment, not a slot: "by noon" means before it. "By evening" / "shaam tak" means that slot.
const MOMENT = /^(?:noon|mid ?day)$/iu
function slotMentions(text: string): Mention<Slot>[] {
  const out: Mention<Slot>[] = []
  for (const [re, s] of SLOT_RE) for (const m of mentions(text, re, () => s)) {
    // "before noon" = morning, "दोपहर से पहले" = morning, "shaam tak" = evening, "after morning" = afternoon
    const c = cue(text, m)
    const before = c === 'before' || (c === 'by' && MOMENT.test(text.slice(m.start, m.end)))
    const v = before ? slotBefore(SLOT_START[s]) : c === 'after' && s === 'morning' ? 'afternoon' : s
    if (v) out.push({ ...m, value: v })
  }
  const clock = (m: { start: number; end: number }, h: number) => {
    const c = cue(text, m) // "by 2 pm" and "before 2 pm" = morning; "after 5" and "busy till 5" = evening
    const v = c === 'before' || c === 'by' ? slotBefore(h) : hourSlot(h)
    if (v) out.push({ ...m, value: v })
  }
  for (const m of mentions(text, RANGE_RE, (x) => x)) {
    const from = Number(m.value[1]), to = Number(m.value[3]), half = (m.value[2] ?? m.value[4] ?? '').toLowerCase()
    if (from < 1 || from > 12 || to < 1 || to > 12) continue
    // "4-6 pm" starts at 4 pm, but "10-12 pm" and "11-1 pm" start in the morning.
    const h = half.startsWith('a') ? from % 12 : half.startsWith('p') && (m.value[2] || (from < to && to < 12)) ? (from % 12) + 12 : hour(text, m, from)
    const v = hourSlot(h)
    if (v) out.push({ ...m, value: v })
  }
  for (const m of mentions(text, TIME_RE, (x) => x)) {
    const n = Number(m.value[1]), suffix = m.value[3].toLowerCase()
    clock(m, suffix.startsWith('a') ? n % 12 : suffix.startsWith('p') ? (n % 12) + 12 : hour(text, m, n))
  }
  for (const m of mentions(text, TA_TIME_RE, (x) => x)) clock(m, hour(text, m, Number(m.value[1])))
  for (const m of mentions(text, BARE_RE, (x) => x)) {
    const n = Number(m.value[1])
    if (n >= 1 && n <= 12 && cue(text, m)) clock(m, hour(text, m, n))
  }
  return out
}
// An hour without am/pm: "subah 7 baje" is 7 am and "రాత్రి 8 లోపు" is 8 pm, because a slot word in the same
// clause says which half of the day. Without one, 1-7 is pm (nobody books a 5 am delivery).
function hour(text: string, m: { start: number }, n: number) {
  const clause = clauseAt(text, m.start)
  if (n === 12) return 12
  if (has(SLOT_RE[0][0], clause)) return n
  if (SLOT_RE.slice(1).some(([re]) => has(re, clause))) return n + 12
  return pmIfSmall(n)
}

// Spelled-out hours become digits when an hour word or a time cue sits right next to them: "पाँच बजे तक",
// "paanch ke baad", "till five", "ஐந்து மணி", "ఐదు గంటల". The digit is padded to the word's length so
// positions in the text do not move. "bhej do" and "the one before" stay words: "do", "ek", "one" and "ஒரு"
// count only before an hour word.
const HOUR_WORDS = all.flatMap((l) => l.words.hours.flatMap((ws, i) => ws.map((w) => ({ n: i + 1, re: new RegExp(rx(w, l.suffixes), 'giu') }))))
const HOUR_MARK = /^\s*(?:baje|bje|बजे|o'?clock|[ap]\.?m\b|மணி|గంట|mani|ganta|(?:days?|din)\b|दिन|நாள்|రోజు)/iu // and days: "do din baad"
const POST_CUE = new RegExp(`^\\s*(?:${[CUE.postBefore, CUE.postBy, CUE.postAfter].map((re) => re.source).join('|')})`, 'iu')
const ONLY_BEFORE_HOUR = new Set(['one', 'ek', 'do', 'ஒரு'])
function spellHours(text: string) {
  for (const { n, re } of HOUR_WORDS) {
    text = text.replace(re, (word: string, ...rest) => {
      const at = rest.at(-2) as number, before = text.slice(Math.max(0, at - 24), at), after = text.slice(at + word.length)
      const cued = !ONLY_BEFORE_HOUR.has(word.toLowerCase())
        && ([CUE.preBefore, CUE.preBy, CUE.preAfter, CUE.preAt].some((c) => c.test(before)) || POST_CUE.test(after))
      return HOUR_MARK.test(after) || cued ? String(n).padEnd(word.length) : word
    })
  }
  return text
}

// Days and slots, with negation: "not tomorrow", "kal nahi", "நாளை வேண்டாம்" rule a mention out.
// Mentions next to each other ("kal subah") are one phrase, negated together, unless a correction of only
// one kind follows: in "kal subah nahi, shaam ko" just the slot was ruled out, so the day stays.
// After that the last mention wins, so "not tomorrow, day after" and "kal nahi, parso" pick the correction.
// "Don't send / don't come" rules out the time it stands next to ("kal mat bhejna", "don't send in the morning"), or the
// last one before it when it says nothing else ("kal bahar hoon, mat bhejna"). `refs` ("that day") can only be ruled out.
function scanTime(text: string, now: Date, missed: Mention<null>[] = []) {
  const slots = longest(slotMentions(text))
  // "after friday", "friday ke baad". Not "2 din ke baad" (the count has it already), nor "till 6 in office, repu tarvata" (after 6).
  // And "out of town till sunday": free the day after.
  const isAfter = (m: Mention<DayExpr>) => CUE.preAfter.test(text.slice(0, m.start))
    || ((CUE.preBy.test(text.slice(0, m.start)) || TILL_DAY.test(text.slice(m.end))) && has(R.busyWord, clauseAt(text, m.start)))
    || (AFTER_DAY.test(text.slice(m.end)) && !(m.value.kind === 'offset' && /\d/.test(text[m.start])) && !slots.some((x) => x.end <= m.start))
  const days = longest(DAY_RE.flatMap(([re, f]) => mentions(text, re, f)))
    .map((m) => (isAfter(m) ? { ...m, value: { ...m.value, after: true } } : m))
  const refs = mentions(text, R.dayRef, () => null)
  const both = longest<DayExpr | Slot | null>([...days, ...slots, ...refs])
  const donts = mentions(text, R.dontDeliver, () => null).filter((x) => !has(R.msgNoun, clauseAt(text, x.start)))
  const ruledOut = new Set<Mention<unknown>>()
  const negSpans: [number, number][] = []
  for (let i = 0; i < both.length;) {
    let j = i
    while (j + 1 < both.length && /^[\p{L}\p{M}]*\s*$/u.test(text.slice(both[j].end, both[j + 1].start))) j++ // "நாளைக்கு காலை": rest of the word, then a space
    const start = both[i].start, end = both[j].end
    const prevEnd = i > 0 ? both[i - 1].end : 0, nextStart = j + 1 < both.length ? both[j + 1].start : text.length
    const before = wordsBefore(text, prevEnd, start), after = wordsAfter(text, end, nextStart)
    const dontBefore = donts.find((x) => x.start >= prevEnd && x.end <= start && !CLAUSE.test(text.slice(x.end, start)))
    const dontAfter = donts.find((x) => x.start >= end && x.end <= nextStart && !has(R.wantIt, text.slice(end, x.start))
      && (!CLAUSE.test(text.slice(end, x.start)) || saysOnly(text, x)))
    if (dontBefore) negSpans.push([dontBefore.start, end])
    else if (dontAfter) negSpans.push([start, dontAfter.end])
    // "Kal ghar pe nahi hu", "aaj koi nahi aaya": the day belongs to the missed visit.
    else if (missed.some((x) => x.start >= end && x.end <= nextStart && !CLAUSE.test(text.slice(end, x.start)))) negSpans.push([start, end])
    else if (has(R.negPre, before)) negSpans.push([start - before.length - 1, end])
    else if (has(R.negPost, after)) negSpans.push([start, end + after.length + 1])
    else { i = j + 1; continue }
    const group = both.slice(i, j + 1), later = both.slice(j + 1)
    const isDay = (x: Mention<unknown>) => x.value === null || days.includes(x as Mention<DayExpr>)
    const laterDay = later.some(isDay), laterSlot = later.some((x) => !isDay(x))
    const mixed = group.some(isDay) && group.some((x) => !isDay(x))
    for (const x of group) if (!(mixed && laterSlot !== laterDay && isDay(x) === laterSlot)) ruledOut.add(x)
    i = j + 1
  }
  const inText = new Set<Mention<unknown>>(both) // drops "tomorrow" inside "day after tomorrow"
  const kept = <T,>(found: Mention<T>[]) => found.filter((m) => !ruledOut.has(m) && inText.has(m)).at(-1)?.value
  let day = kept(days)
  if (day?.kind === 'date' && day.month === 0) {
    const [, m, d] = istToday(now).split('-').map(Number)
    day = { ...day, month: day.date >= d ? m : (m % 12) + 1 }
  }
  return { day, slot: kept(slots), negSpans, mentioned: both.length > 0, donts, spans: [...days, ...slots] }
}
// True when a clause says "don't send it" and nothing more: "don't send the same boy" is about something else.
const FILLER = /^(?:it|us|me|so|then|to|toh|abhi|isliye|please|pls|plz|kindly|na|ji|andi|అండి|దయచేసి|अभी|इसलिए|तो|कृपया|தயவுசெய்து|the|my|this|that|any ?more|ye|yeh|ab|mera|मेरा|यह|ये|अब|இந்த|என்|ఈ|నా)$/iu
function saysOnly(text: string, x: { start: number; end: number }) {
  const head = text.slice(0, x.start).split(CLAUSE).at(-1)!
  const tail = text.slice(x.end).replace(/^[\p{L}\p{M}]+/u, '').split(CLAUSE)[0] // a stem's ending first
  return `${head} ${tail}`.split(/\s+/).filter(Boolean).every((w) => FILLER.test(w) || has(R.orderNoun, w))
}

// A clear yes: every word is a yes, a polite word, or something we have read as a fact (the address, the day and slot,
// "cancel it", "bring it"); the engine compares those facts with what it proposed. One word more ("ok wait", "not sure",
// "yes but ...") or a question mark, and it is not clear. Tamil and Telugu also ask by ending a word in "aa" ("சரிதானா").
function onlyYes(text: string, spans: { start: number; end: number }[], yes = R.yesOrPolite) {
  const cut = (re: RegExp, s: string) => s.replace(re, (m) => ' '.repeat(m.length)).replace(/(?<= )(?:(?![\u0BBE\u0C3E])\p{M})+/gu, (m) => ' '.repeat(m.length))
  let t = text
  for (const { start, end } of spans) {
    const ending = /^[\u0B80-\u0C7F]{1,5}(?<![\u0BBE\u0C3E])(?![\p{L}\p{M}])/u.exec(text.slice(end))?.[0].length ?? 0 // "நாளைக்கு"
    t = t.slice(0, start) + ' '.repeat(end + ending - start) + t.slice(end + ending)
  }
  if (spans.length) t = cut(R.timeCue, t)
  // Twice below: an ending like "ங்க" only stands alone once the word in front of it is gone.
  const facts = cut(R.payOnline, cut(R.wantIt, cut(R.refuse, t)))
  const parcel = (w: string) => facts !== t && (FILLER.test(w) || has(R.orderNoun, w)) // "cancel my order", "bring the parcel"
  return cut(yes, cut(yes, cut(R.cash, facts))).split(/\s+/).every((w) => !/[\p{L}\p{N}\p{Extended_Pictographic}?\u0BBE\u0C3E]/u.test(w) || parcel(w.replace(/[.,!]+$/, '')))
}

// --- address --------------------------------------------------------------------------
// "Flat 12B", "Makan no 23", "मकान नंबर 15", "கதவு எண் 12", "No 5": a house word followed by a number.
const HOUSE_NUM = `(?:${all.flatMap((l) => l.words.houseWord).map((s) => s.normalize('NFC').replace(/ \?/g, '\\s*').replace(/ /g, '\\s+')).join('|')})` +
  `(?:\\s*(?:no\\.?|number|nr|नंबर|எண்|నెం\\.?|నంబర్))?\\s*[:#.-]?\\s*\\d`
const HOUSE_RE = new RegExp(`(?<![\\p{L}])${HOUSE_NUM}`, 'iu')
const START_RE = new RegExp(`(?<![\\p{L}])${HOUSE_NUM}|flat|house|h\\.?\\s?no|plot|door|shop|bldg|building|block|tower|apt|apartment|room|wing|#|\\b[a-z]?-?\\d+(?:[a-z]{1,2})?\\b`, 'iu')
const PIN_CUE = all.flatMap((l) => l.words.pinCue).map((s) => s.replace(/ \?/g, '\\s*')).join('|')
// The number: six digits written with spaces ("4 1 1 0 2 1", "411 021"), or 4-8 digits (a short one is a typo we reject).
const PIN_RE = new RegExp(`(?:(?:${PIN_CUE})\\s*(?:no\\.?|number|is|hai|:|-)?\\s*)?(?<![\\d-])(\\d(?:[ -]?\\d){5}|\\d{3}\\s?\\d{2,4}|\\d{4,8})(?![\\d])`, 'giu')
const NUMBER_WORD = /^(?:no\.?|nr|number|नंबर|எண்|నెం|నంబర్)(?![\p{L}])/iu
let TIME_WORDS: RegExp // set below, after the time regexes exist

// Pulls house/street, landmark and pincode out of free text, locally: this never goes to the model.
// `asked` says which part we just asked for, so a bare "SBI ATM" can fill the landmark.
// A landmark ("near the bus stop") only counts in an address context: we asked for the address, or the
// message has a pincode, a house number or the word "address". Otherwise "the bus stop is near my house" is not an address.
export function parseAddress(text: string, city: string, asked?: string): { parts: AddressParts; span?: [number, number] } {
  const parts: AddressParts = {}
  text = text.replace(/(?<!\d)(?:\+?91[ -]?)?[6-9]\d{4} ?\d{5}(?!\d)/g, (m) => ' '.repeat(m.length)) // a phone number is no house number
  let rest = text
  let spanStart = Infinity, spanEnd = -1
  const mark = (s: number, e: number) => { spanStart = Math.min(spanStart, s); spanEnd = Math.max(spanEnd, e) }
  const blankOut = (s: number, e: number) => { rest = rest.slice(0, s) + ' '.repeat(e - s) + rest.slice(e) }

  // Pincode: the last 4-8 digit number, with or without a "pincode" cue. Six digits not starting with 0 is valid.
  const pins = mentions(text, PIN_RE, (m) => m)
  const cued = pins.filter((p) => /\D/.test(p.value[0].replace(p.value[1], '').trim()))
  const pin = (cued.length ? cued : pins).at(-1)
  if (pin) {
    const digits = pin.value[1].replace(/[\s-]/g, '')
    const looksLikePin = cued.includes(pin) || digits.length === 6 || asked === 'pincode' || /(?:^|,)\s*$/.test(text.slice(0, pin.start))
    if (looksLikePin) {
      if (/^[1-9]\d{5}$/.test(digits)) parts.pincode = digits
      else parts.badPincode = digits
      mark(pin.start, pin.end)
      blankOut(pin.start, pin.end)
    }
  }
  const context = Boolean(parts.pincode || parts.badPincode || asked === 'line1' || asked === 'landmark' || asked === 'pincode' || asked === 'address'
    || has(R.addressCue, text) || HOUSE_RE.test(text))

  // Landmark: "near X", "landmark X", "X ke paas", "X के पास", "X அருகில்", "X pakkathula".
  let lm: { start: number; end: number; name: string } | undefined
  R.nearBefore.lastIndex = 0
  const before = context ? R.nearBefore.exec(rest) : null
  if (before) {
    const after = rest.slice(before.index + before[0].length)
    let name = after.split(/[,.।\n]| and | aur | pin| deliver/i)[0]
    const time = timeFrom(name) // "near church tomorrow evening": the time at the end is not part of the name
    if (time > 0) name = name.slice(0, time)
    lm = { start: before.index, end: before.index + before[0].length + name.length, name: has(R.besideWord, before[0]) ? before[0] + name : name }
  } else if (context) {
    R.nearAfter.lastIndex = 0
    const post = R.nearAfter.exec(rest)
    if (post) {
      const head = rest.slice(0, post.index)
      const cut = Math.max(head.lastIndexOf(','), head.lastIndexOf('.'), head.lastIndexOf('।'))
      let end = post.index + post[0].length
      while (end < rest.length && /[\p{L}\p{M}]/u.test(rest[end])) end++ // the rest of a suffixed word ("அருகில்")
      lm = { start: cut + 1, end, name: has(R.besideWord, post[0]) ? rest.slice(cut + 1, end) : head.slice(cut + 1) }
    }
  }
  if (lm) {
    const name = withoutCity(cleanup(lm.name), city)
    // "near my house" names no landmark: leave it, and ask for one later if needed.
    if (name && !has(R.selfPlace, name)) { parts.landmark = name; mark(lm.start, lm.end) }
    blankOut(lm.start, lm.end)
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
      }
      const time = timeFrom(s) // "MG Road tomorrow evening": the street, then the time
      if (time > 0) s = s.slice(0, time)
      if (!started) {
        const m = START_RE.exec(s)
        if (!m || (aboutTime(s) && asked !== 'line1')) continue
        // "Plot no 45", "ప్లాట్ నెం 45": a line that starts at "no"/"నెం" keeps the word before it. So does "Rose house".
        const word = NUMBER_WORD.test(m[0]) || /^(?:house|building|tower|apartment)$/i.test(m[0]) ? /[\p{L}\p{M}.]+\s*$/u.exec(s.slice(0, m.index)) : null
        const from = word && !/^(?:my|our|the|a|new|old|this|mera|naya)\s*$/i.test(word[0]) ? word.index : m.index
        at += from; s = s.slice(from); started = true
      } else if (time === 0 || aboutTime(s) || lastSentenceBreak(s) >= 0) {
        const cut = lastSentenceBreak(s)
        const head = cut > 0 ? cleanup(s.slice(0, cut)) : ''
        if (head && !aboutTime(head)) { line.push(head); mark(at, at + cut) }
        break
      }
      const clean = cleanup(s)
      if (!clean || clean.toLowerCase() === city.toLowerCase()) continue
      line.push(clean)
      mark(at, at + s.length)
      if (time > 0) break
    }
    if (line.length) parts.line1 = line.join(', ')
    // Asked for the house line, a reply with a number, a street word or a few words counts as it ("Rose Villa, Hill Road").
    else if (asked === 'line1' && answers(rest) && (/\d/.test(rest) || has(R.streetWord, rest) || rest.trim().split(/\s+/).length >= 3)) {
      parts.line1 = cleanup(rest); mark(0, text.length)
    }
  }
  if (asked === 'landmark' && !parts.landmark && !parts.line1 && cleanup(rest) && !parts.pincode && answers(rest) && !has(R.selfPlace, rest)) {
    parts.landmark = withoutCity(cleanup(rest), city); mark(0, text.length)
  }
  return { parts, span: spanEnd >= 0 ? [spanStart, spanEnd] : undefined }
}
// "no, flat 6" at confirmation corrects only the house number: a reply that is just a house number
// replaces the first part of the line we had and keeps the street.
const HOUSE_ONLY = new RegExp(`^${HOUSE_NUM}[\\p{L}\\d/-]*$`, 'iu')
export function correctLine1(old: string | undefined, line1: string) {
  const [first, ...rest] = (old ?? '').split(',').map((x) => x.trim())
  return rest.length && HOUSE_ONLY.test(line1) && HOUSE_ONLY.test(first) ? [line1, ...rest].join(', ') : line1
}
// A reply that could be an address part: not a question, "I don't know", a yes/no or a time.
function answers(s: string) {
  return /\p{L}/u.test(s) && !s.includes('?') && !has(R.unsure, s) && !has(R.no, s) && !has(R.yes, s) && !aboutTime(s) && timeFrom(s) !== 0
}
// "Shyam Nagar", "Sun City" and "Budhwar Peth" hold a time word but name a place.
const PLACE = new RegExp(`(?:${R.streetWord.source})|\\b(?:house|villa|residency|nivas|niwas|bhaw?van|bhawan|heights|complex|plaza|city|view|garden|mandir|temple|masjid|church|theatre|market|bazaa?r|peth|sandhai)\\b|बाज\u093C?ार|मार्केट|पेठ|சந்தை|பேட்டை|బజార|మార్కెట్|పేట`, 'iu')
const aboutTime = (s: string) => TIME_WORDS.test(s) && !PLACE.test(s)
// Where the words at the end are only a day and a time (typos too: "tommorow evning"). -1 = nowhere.
function timeFrom(s: string) {
  const words = [...s.matchAll(/\S+/g)], fixed = fixTypos(s).match(/\S+/g) ?? []
  const at = words.findIndex((_, i) => {
    const end = fixed.slice(i).join(' ')
    return TIME_WORDS.test(end) && !/[\p{L}\p{N}]/u.test([new RegExp(TIME_WORDS.source, 'giu'), R.timeCue, R.wantIt, R.yesOrPolite].reduce((t, re) => blankAll(re, t), end))
  })
  return at < 0 ? -1 : words[at].index
}
const withoutCity = (name: string, city: string) => name.replace(new RegExp(`(?<=\\S)[\\s,]+${escapeRe(city)}$`, 'iu'), '') // the city is saved apart
function lastSentenceBreak(s: string) {
  const m = [...s.matchAll(/[.।!?](?=\s|$)/g)].filter((x) => !/(?:no|nr|opp|h|st|rd)$/i.test(s.slice(0, x.index)))
  return m.length ? m.at(-1)!.index : -1
}
function cleanup(s: string) {
  return s.replace(/^[\s\p{M},.:;-]+|[\s,.:;।-]+$/gu, '').replace(/\s+/g, ' ')
    .replace(/^(?:it is|it's|its|is|my address is|address is|new address is|address|hai|है)\s+/i, '').trim()
}
const CUED_HOUR = `(?:${[CUE.preBefore, CUE.preBy, CUE.preAfter, CUE.preAt].map((re) => re.source.replace(/\\s\*\$$/, '')).join('|')})\\s*\\d{1,2}(?!\\d)`
TIME_WORDS = new RegExp([...SLOT_RE, ...DAY_RE.slice(0, 12)].map(([re]) => re.source).concat(TIME_RE.source, TA_TIME_RE.source, CUED_HOUR).join('|'), 'iu')

// --- opt-out --------------------------------------------------------------------------
// Strong: the whole message, or a whole clause ("STOP, kal mat aana"), is "stop" (with "please" etc.), an explicit phrase ("unsubscribe"), a clause
// with a messaging word and a stop word ("मैसेज न करें", "message mat karo", "மெசேஜ் அனுப்பாதீங்க").
// dontSend: "don't send" alone, which can mean the parcel; `aboutParcel` says the message names a day or a reason. "don't stop" and "band mat karo" are removed first, and
// "bus stop" has no messaging word, so neither opts out. Weak ("leave me alone"): opt out unless abusive.
const POLITE = new Set(['please', 'pls', 'plz', 'kindly', 'now', 'sir', 'madam', 'bhai', 'ji', 'yaar', 'just', 'andi', 'అండి'])
function optOutLevel(text: string, aboutParcel: boolean, service: boolean, wants: boolean, wantsOrder: boolean): 'strong' | 'weak' | 'maybe' | 'dontSend' | undefined {
  const t = blankAll(R.notStop, text)
  const isStop = (s: string) => {
    const rest = (s.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []).filter((w) => !POLITE.has(w))
    return rest.length > 0 && rest.every((w) => w === 'stop' || w === 'ஸ்டாப்' || w === 'स्टॉप')
  }
  if (isStop(t)) return 'strong'
  if (isStop(blankAll(R.yes, t))) return 'maybe' // "ok stop": the messages, or what we proposed?
  const strong = has(R.optOutStrong, t) || t.split(CLAUSE).some((c) => has(R.msgNoun, c) && (has(R.stopVerb, c) || has(R.sendNeg, c)))
  if (strong) return wantsOrder ? 'maybe' : 'strong' // "stop messaging and deliver"
  // "STOP, come tomorrow evening" and "cancel it. stop" ask for two things: we ask which.
  if (t.split(CLAUSE).flatMap((c) => c.split(/\s[-–—]+\s/)).some(isStop)) return wants ? 'maybe' : 'strong'
  if (has(R.optOutWeak, t)) return service ? undefined : 'weak' // "stop it at the gate, leave with security tomorrow" is an instruction
  if (!aboutParcel && !service && t.split(CLAUSE).some((c) => has(R.sendNeg, c) && !has(R.orderNoun, c))) return 'dontSend'
}

// --- a request for a person ------------------------------------------------------------
// Two strengths, like the opt-out. Strong: "connect me to an agent". Weak ("call me"): only in a clause that is not
// about the courier's visit, and the caller drops it when the message asks for a delivery ("come tomorrow, call me").
function humanLevel(text: string): 'strong' | 'weak' | undefined {
  if (has(R.human, text)) return 'strong'
  if (text.split(CLAUSE).some((c) => has(R.callMe, c) && !has(R.callCue, c))) return 'weak'
}
// Cuts the request out, so it is never read as a house line or landmark ("mujhe kisi insaan se baat karni hai").
// A part with a number may hold the address too, so there only the request and what follows it goes.
const PART = /(?<=[,.;!?।\n])|(?=\s(?:and|aur|और|also|please|but|lekin|மற்றும்|மேலும்|మరియు|ఇంకా)\s)/iu
function withoutRequest(text: string) {
  return text.split(PART).map((p) => {
    const at = Math.min(...[R.human, R.callMe].map((re) => { re.lastIndex = 0; return re.exec(p)?.index ?? Infinity }))
    if (at === Infinity) return p
    const from = /\d/.test(p.slice(0, at)) ? at : 0
    return p.slice(0, from) + ' '.repeat(p.length - from)
  }).join('')
}

// --- the whole message ----------------------------------------------------------------
export function detectLanguage(text: string): Lang | null {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta'
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te'
  if (/[\u0900-\u097F]/.test(text)) return 'hi'
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  const count = (set: Set<string>) => words.filter((w) => set.has(w)).length
  const h = count(HINGLISH_MARKERS), e = count(ENGLISH_MARKERS), t = count(TAMIL_MARKERS), te = count(TELUGU_MARKERS)
  // Romanised Tamil and Telugu: a tie between them says nothing, so the chat keeps its language.
  // One English word does not make it English: "address marchali".
  if (t > h && t >= e && t > te) return 'ta'
  if (te > h && te >= e && te > t) return 'te'
  if (t && t === te) return null
  if (h > e) return 'hinglish'
  if (e > 0 && e >= h) return 'en'
  return null
}

export type Context = { city: string; brand: string; name: string; asked?: string; question?: string; now: Date } // asked: the address part we want; question: what we asked last (engine.ts, Asked)
const ADDRESS = '\uFFFC' // stands where the address was
export function parseRules(raw: string, ctx: Context): Parsed {
  // Brand and customer name are blanked first: "Bewakoof" is a brand here, not an insult, and "Shyam" is a name, not evening.
  let typed = blank(normalize(raw).replace(LAUGHTER, 'lol '), ctx.brand)
  for (const w of ctx.name.split(/\s+/).filter((x) => x.length >= 3)) typed = blank(typed, w)
  typed = typed.replace(/\bgood (?:morning|afternoon|evening|night)\b/gi, 'hello')
  let text = fixTypos(typed)
  const asksFor = humanLevel(text)
  // "Don't cancel", "I never refused it" and "why was it cancelled?" are no refusal, no "no" and no "don't send".
  const keeps = has(R.dontReturn, text), missed = has(R.missed, text), anyTime = has(R.anyTime, text), anyDay = anyTime || has(R.anyDay, text)
  const about = keeps || missed || anyDay || (ctx.asked !== 'landmark' && has(R.sameAddress, text)) || [R.returnAsked, R.received, R.exchange].some((re) => has(re, text))
  // Nor are they the house line or landmark we asked for.
  // The address is taken as it was typed, without typo fixes, and cut out: nothing in it is read as a day, an insult or a wish.
  let { parts: address, span } = parseAddress(asksFor ? withoutRequest(typed) : typed, ctx.city, about ? undefined : ctx.asked ?? (has(R.addressCue, text) ? 'address' : undefined))
  if (address.line1 && !/[\d,]/.test(address.line1) && has(R.addressOff, address.line1)) { address = {}; span = undefined } // "the flat number is wrong"
  if (span) text = `${fixTypos(typed.slice(0, span[0]))} ${ADDRESS} ${fixTypos(typed.slice(span[1]))}`
  const choice = choiceOf(text, ctx.question)
  if (choice && ctx.question?.startsWith('choice')) text = String(choice) // "2nd" is not a date here
  text = shortAnswer(text, ctx)
  const acts = blankAll(R.returnAsked, blankAll(R.dontReturn, text))
  const time = scanTime(spellHours(blankAll(R.missed, acts)), ctx.now, mentions(acts, R.missed, () => null).concat(mentions(acts, R.past, () => null)))
  // "நாளை வேண்டாம்" (not tomorrow) and "kal nahi" rule out a day; they are not a refusal or a "no".
  let intents = blankAll(R.missed, acts)
  for (const [s, e] of time.negSpans) intents = erase(intents, s, e)
  // Nor is "I can't pay online" or "online nahi": they will pay cash.
  let pays = text
  for (const x of mentions(intents, R.payOnline, () => null)) {
    const before = wordsBefore(intents, 0, x.start), next = /^[\p{L}\p{M}]*\s*\S*/u.exec(intents.slice(x.end))![0]
    if (has(R.negPost, next)) { pays = erase(pays, x.start, x.end); intents = erase(intents, x.start, x.end + next.length) }
    else if (has(R.negPre, before) && !/cash/i.test(before)) pays = erase(pays, x.start, x.end)
  }
  // "I don't want a bot, I want a human" refuses the bot, not the order.
  if (asksFor) intents = intents.split(/(?<=[,.;!?।\n])/).map((c) => (has(R.botWord, c) ? ' '.repeat(c.length) : c)).join('')
  const reason = has(R.busyWord, text)
  const cash = pays !== text || has(R.cash, text), paid = has(R.paid, text)
  const asks = keeps || missed || anyDay || cash || has(R.wantIt, blankAll(R.dontDeliver, acts))
  // "Order mat bhejo" with no day, reason or anything else refuses the order. "Not now" ("abhi") is no refusal.
  const dontSend = !time.mentioned && !reason && !asks && time.donts.some((x) => {
    const clause = clauseAt(acts, x.start)
    return has(R.orderNoun, clause) && !/abhi|अभी/i.test(clause) && saysOnly(acts, x)
  })
  const refuse = dontSend || has(R.refuse, intents)
  const payOnline = !paid && !cash && has(R.payOnline, pays)
  const wantIt = !refuse && asks && (keeps || missed || anyDay || cash || !has(R.unsure, text)) // "kya chahiye?" is a question, not "I want it"
  const refuseReason = !keeps && has(R.refuseReason, text) // "it was late but I never refused it" gives no reason for a return
  const service = Boolean(time.day || time.slot || address.line1 || address.landmark || address.pincode || payOnline || wantIt || has(R.dropOff, text))
  const level = optOutLevel(acts, time.mentioned || reason || refuse || refuseReason, service, service || refuse || Boolean(asksFor),
    !refuse && has(R.wantIt, blankAll(R.dontDeliver, acts)))
  const no = !((keeps || missed) && !refuse) && has(R.no, intents) // "no, don't cancel" is no "no" to the order
  const yes = !no && has(R.yes, blankAll(R.unsure, intents)) // "not sure" is no yes
  const plain = onlyYes(text, time.spans)
  const insult = has(R.abuse, text) || (has(R.complaint, text) && has(R.aimed, text))
  // "Call me asap" asks for a call, not for a visit.
  const visit = Boolean(time.day || time.slot || address.line1 || address.landmark || address.pincode || payOnline || keeps || missed || cash || has(R.dropOff, text)
    || (!refuse && has(R.wantIt, blankAll(R.dontDeliver, acts))))
  const sameAddress = has(R.sameAddress, text), discount = has(R.discount, acts)
  const human = asksFor === 'strong' || (asksFor === 'weak' && !visit)
  return {
    strongOptOut: level === 'strong',
    optOut: level === 'strong' || level === 'weak',
    maybeOptOut: level === 'maybe' || level === 'dontSend',
    abuse: insult,
    complaint: !insult && has(R.complaint, text),
    discount,
    refuse,
    dontSend: dontSend || level === 'dontSend',
    payOnline,
    wantIt,
    refuseReason,
    missed,
    desk: has(R.received, text) ? 'received' : !refuse && has(R.exchange, text) ? 'exchange' : paid ? 'paid' : has(R.trouble, text) ? 'trouble' : undefined,
    human,
    anyTime: anyTime && wantIt && !human && !discount && !time.negSpans.length, // "my refund asap" is not a visit
    cash,
    change: sameAddress ? undefined : changeOf(text, ctx.question),
    asksAbout: has(R.asksAbout, text),
    sameAddress,
    note: !human && (has(R.dropOff, text) || text.split(CLAUSE).some((c) => has(R.callMe, c) && has(R.callCue, c))),
    yes,
    plain,
    plainNo: no && onlyYes(text, [], R.noOrPolite),
    plainYes: yes && !keeps && !missed && !time.negSpans.length && plain,
    hold: has(R.hold, text),
    no,
    day: time.day,
    slot: time.slot,
    negatedTime: time.negSpans.length > 0 || (time.donts.length > 0 && reason && !time.mentioned), // "I'm out, don't send now"
    choice,
    address,
    masked: maskForModel(text, span && [text.indexOf(ADDRESS), text.indexOf(ADDRESS) + 1], ctx.name),
    language: detectLanguage(typed),
  }
}
// An answer to numbered options: "2", "2 please", "option 2", "2nd", and after such a question "two" and "second" too.
const ORDINALS = [/^(?:first|1st|pehl[aei]|pahl[aei])$/i, /^(?:second|2nd|d(?:u|oo)sr[aei])$/i, /^(?:third|3rd|te+sr[aei]|tisr[aei])$/i]
function choiceOf(text: string, question = ''): number | undefined {
  const [w, ...more] = (text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((x) => !/^(?:option|number|no|the|please|pls)$/i.test(x))
  if (!w || more.some((x) => !/^(?:one|wala|wali)$/i.test(x))) return undefined
  if (/^[1-9]$/.test(w)) return Number(w)
  if (!question.startsWith('choice')) return undefined
  const n = ORDINALS.findIndex((re) => re.test(w)) + 1 || HOUR_WORDS.find((h) => new RegExp(`^${h.re.source}$`, 'iu').test(w))?.n
  return n || undefined
}
// A bare number answers what we asked: an hour after "Which slot?" ("5"), else the date ("25", "25 morning"), if that day is near.
function shortAnswer(text: string, { question, asked, now }: Context) {
  const m = /^[^\p{L}\p{M}\d]*(\d{1,2})(?=[^\p{L}\p{M}\d]*$|\s+(\S+))/u.exec(text)
  if (!m || asked || question?.startsWith('choice')) return text
  const n = Number(m[1]), rest = text.slice(m[0].length)
  if (question === 'slot' && !m[2] && n <= 12) return `${n} o'clock`
  const near = [0, 1, 2, 3].some((d) => Number(addDays(istToday(now), d).slice(8)) === n)
  return (n > 12 || near) && (!m[2] || SLOT_RE.some(([re]) => { re.lastIndex = 0; return /^\s*$/.test(rest.slice(0, re.exec(rest)?.index ?? -1)) && has(re, rest) })) ? `${m[0]}th${rest}` : text
}
// What they want changed. After "What would you like to change?" the noun alone says it ("the time").
function changeOf(text: string, question?: string): Parsed['change'] {
  const verb = has(R.change, text), other = has(R.other, text), wants = verb || other || question === 'change'
  if (has(R.moved, text) || (has(R.addressCue, text) && (wants || has(R.addressOff, text)))) return 'address'
  if (has(R.newDay, text) || (wants && has(R.dayWord, text))) return 'day'
  if (wants && has(R.timeWord, text)) return 'time'
  return verb ? 'any' : undefined
}
// For the desk's own words: "behind the temple" already says where, so no "near" goes in front of it.
export const saysWhere = (landmark: string) => has(R.besideWord, landmark)

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }
const erase = (s: string, from: number, to: number) => s.slice(0, Math.max(0, from)) + ' '.repeat(Math.min(to, s.length) - Math.max(0, from)) + s.slice(Math.min(to, s.length))
const blank = (text: string, word: string) =>
  word ? text.replace(new RegExp(`(?<![\\p{L}])${escapeRe(word)}(?![\\p{L}])`, 'giu'), (m) => ' '.repeat(m.length)) : text

// --- privacy and safety ---------------------------------------------------------------
// What the model may see. The parsed address span is cut out, and so is any clause that looks like an
// address (a street word, a house number, a "near X" or an address cue). Then emails, phone numbers in
// digits or spelled out ("nine eight seven six ..."), long numbers, the customer's name and any name
// introduced by "my name is", "मेरा नाम", "என் பெயர்", "my brother ..." are replaced.
const NUMBER_WORDS = new RegExp(`(?:${union((w) => w.numberWords).source})(?:[\\s,.-]+(?:${union((w) => w.numberWords).source})){3,}`, 'giu')
const NAME_INTRO = union((w) => w.nameIntro)
const NAME_STOP = /^(?:hai|h|he|hoon|hu|ji|है|हूँ|हूं|जी|ஆகும்|అండి|గారు|andi|garu|is|and|aur|और|please|pls)$/iu
export function maskForModel(text: string, addressSpan: [number, number] | undefined, name: string) {
  if (addressSpan) text = text.slice(0, addressSpan[0]) + '[ADDRESS]' + text.slice(addressSpan[1])
  text = text.split(/(?<=[,.;!?।\n])/).map((clause) =>
    !clause.includes('[ADDRESS]') && (has(R.streetWord, clause) || HOUSE_RE.test(clause) || has(R.nearBefore, clause) || has(R.nearAfter, clause)
      || has(R.addressCue, clause)) ? clause.replace(/^(\s*).*?(\s*[,.;!?।\n]?)$/su, '$1[ADDRESS]$2') : clause).join('')
  text = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w.]+)?/g, '[EMAIL]') // emails and UPI ids ("kavya@okaxis")
    .replace(/\+?\d[\d\s-]{8,}\d/g, '[PHONE]')
    .replace(NUMBER_WORDS, '[PHONE]')
    .replace(/\d{4,}/g, '[NUMBER]')
  // A name after an introducing phrase: English takes the capitalised words, other languages the next one or two words.
  text = text.replace(new RegExp(`((?:${NAME_INTRO.source})[\\p{L}\\p{M}]*)((?:\\s+[^\\s,.;!?।]+){1,2})`, 'giu'), (all, intro: string, rest: string) => {
    const words = rest.trim().split(/\s+/)
    const latin = /^[A-Za-z]/.test(words[0])
    const keep = latin ? words.findIndex((w) => !/^[A-Z]/.test(w)) : words.findIndex((w) => NAME_STOP.test(w))
    const n = keep === -1 ? words.length : keep
    if (n === 0) return all
    return `${intro} [NAME]${words.slice(n).length ? ' ' + words.slice(n).join(' ') : ''}`
  })
  for (const part of name.split(/\s+/).filter((w) => w.length >= 3)) text = text.replace(new RegExp(escapeRe(part), 'giu'), '[NAME]')
  return text.replace(/\s+/g, ' ').trim()
}

export function hasPromiseWords(text: string) { return has(R.promise, text) }
