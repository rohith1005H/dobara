// Types and fetch helper for the App API in docs/SPEC.md.
import { useEffect, useRef, useState, type RefObject } from 'react'
import { navigate } from './router.tsx'

export type Status = 'awaiting_customer' | 'active' | 'needs_human' | 'human' | 'resolved' | 'closed' | 'opted_out'
export type Outcome = 'reattempt' | 'address_update' | 'prepaid' | 'rto' | 'refused_abuse' | 'no_reply' | 'opted_out'
export type Action = 'reattempt' | 'address_update' | 'prepaid' | 'rto'
export type Actor = 'system' | 'agent' | 'customer' | 'human' | 'tms'

export type ConversationSummary = {
  id: string
  awb: string
  brand: string
  customerName: string
  city: string
  reasonCode: string
  language: Lang
  status: Status
  outcome: Outcome | null
  lastMessage: string | null
  lastMessageAt: string | null
  createdAt: string
  resolvedAt: string | null
  /** Only while it needs a person: since when, and why (a key of WAITS in events.ts). */
  waitingSince?: string
  waitingWhy?: string
}

export type TimelineEvent = {
  id: string
  type: string
  at: string
  actor: Actor
  text?: string
  data?: Record<string, unknown>
}

export type ConversationDetail = ConversationSummary & {
  customerPhoneMasked: string
  address: { line1: string; landmark?: string; city: string; pincode: string }
  codAmount: number
  paymentMode: string
  items: { name: string; qty: number }[]
  chatUrl: string
  booked: { date: string; slot: string } | null
  timeline: TimelineEvent[]
}

export type Metrics = {
  ndrs: number
  contacted: number
  replied: number
  resolved: number
  rescued: number
  rescuedPct: number
  medianResolveMinutes: number | null
  needsHuman: number
  optedOut: number
  llmCostInr: number
  costPerRescueInr: number | null
  byReason: { reason: string; contacted: number; rescued: number }[]
  byOutcome: { outcome: string; count: number }[]
  /** Who read the customers' messages: the rules, a free model (per reader), or the rules after the model failed. Optional for older servers. */
  readers?: { rules: number; model: { reader: string; messages: number }[]; modelFailedRulesUsed: number }
}

export type Brand = { brand: string; tone: 'formal' | 'friendly'; languages: Lang[]; allowedActions: Action[] }

export type ChatMessage = { id: string; from: 'agent' | 'customer' | 'human'; text: string; at: string }
export type Slot = 'morning' | 'afternoon' | 'evening'
export type Chat = {
  brand: string
  customerFirstName: string
  language: Lang
  status: Status
  /** What the bot's last message asks for (see openQuestion in src/server.ts), with the day or the times it can offer. */
  asks: { what: string; day?: string; slots?: Slot[] } | null
  waitsForTeam: boolean
  messages: ChatMessage[]
}

// Labels shared by several screens.
export const REASONS: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Nobody reachable',
  ADDRESS_ISSUE: 'Address problem',
  FUTURE_DELIVERY_REQUESTED: 'Wants a later day',
  COD_NOT_READY: 'Cash not ready',
  CUSTOMER_REFUSED: 'Refused',
}
// The one list of chat languages. A new one needs a line here, its words in CHAT_UI, and a font in fonts.css.
export const LANGS = { en: 'English', hinglish: 'Hinglish', hi: 'हिन्दी', ta: 'தமிழ்', te: 'తెలుగు' } as const
export type Lang = keyof typeof LANGS
// Words on the customer chat screen around the messages, chosen by the language the bot writes in.
// `tomorrow`, `slots`, `payOnline`, `answers` and `change` make the quick replies; they send plain text, exactly as if typed.
// The non-English wording needs a native speaker's review.
export const CHAT_UI = {
  en: {
    locale: 'en-IN', sub: 'Delivery update',
    placeholder: 'Type a message', send: 'Send', today: 'Today', yesterday: 'Yesterday',
    optedOut: 'Messages stopped',
    optedOutSub: 'You will not get more messages from us about this order.',
    offline: 'No internet. Your message will wait here.',
    badLink: 'This link has expired', badLinkSub: 'Open the newest link we sent you, or reply to that message.', notLoaded: 'The chat didn’t load', notLoadedSub: 'Check your internet and try again.', again: 'Try again',
    notSent: 'Not sent. Tap to try again.', team: 'Support team', typing: 'Typing…',
    waiting: 'Waiting for the support team', tooLong: 'Too long. 1,000 characters at most.',
    tomorrow: 'Tomorrow', slots: { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }, payOnline: 'Pay online', answers: ['Yes', 'No'], change: ['The day', 'The time', 'The address'],
    stop: 'Stop messages', stopAsk: 'Stop all messages about this order?', stopYes: 'Yes, stop them', cancel: 'Keep them',
  },
  hinglish: {
    locale: 'en-IN', sub: 'Delivery update',
    placeholder: 'Message likhein', send: 'Bhejein', today: 'Aaj', yesterday: 'Kal',
    optedOut: 'Messages band',
    optedOutSub: 'Is order ke baare mein hum aapko ab message nahi karenge.',
    offline: 'Internet nahi hai. Aapka message yahin rukega.',
    badLink: 'Yeh link purana hai', badLinkSub: 'Humne jo naya link bheja hai, use kholein.', notLoaded: 'Chat nahi khuli', notLoadedSub: 'Internet check karke dobara koshish karein.', again: 'Dobara koshish karein',
    notSent: 'Nahi gaya. Dobara bhejne ke liye tap karein.', team: 'Support team', typing: 'Likh rahe hain…',
    waiting: 'Support team ke jawab ka intezaar hai', tooLong: 'Bahut lamba hai. Zyada se zyada 1,000 akshar.',
    tomorrow: 'kal', slots: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' }, payOnline: 'online payment', answers: ['haan', 'nahi'], change: ['din', 'time', 'pata'],
    stop: 'Messages band karein', stopAsk: 'Is order ke sabhi messages band karein?', stopYes: 'Haan, band karein', cancel: 'Rehne dein',
  },
  hi: {
    locale: 'hi-IN', sub: 'डिलीवरी अपडेट',
    placeholder: 'संदेश लिखें', send: 'भेजें', today: 'आज', yesterday: 'कल',
    optedOut: 'संदेश बंद',
    optedOutSub: 'इस ऑर्डर के बारे में हम आपको अब संदेश नहीं भेजेंगे।',
    offline: 'इंटरनेट नहीं है। आपका संदेश यहीं रहेगा।',
    badLink: 'यह लिंक पुराना है', badLinkSub: 'हमने जो नया लिंक भेजा है, उसे खोलें।', notLoaded: 'चैट नहीं खुली', notLoadedSub: 'इंटरनेट देखकर फिर कोशिश करें।', again: 'फिर कोशिश करें',
    notSent: 'नहीं भेजा गया। फिर से भेजने के लिए टैप करें।', team: 'सहायता टीम', typing: 'लिख रहे हैं…',
    waiting: 'सहायता टीम के जवाब का इंतज़ार है', tooLong: 'बहुत लंबा है। ज़्यादा से ज़्यादा 1,000 अक्षर।',
    tomorrow: 'कल', slots: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' }, payOnline: 'ऑनलाइन भुगतान', answers: ['हाँ', 'नहीं'], change: ['दिन', 'समय', 'पता'],
    stop: 'संदेश बंद करें', stopAsk: 'इस ऑर्डर के सभी संदेश बंद करें?', stopYes: 'हाँ, बंद करें', cancel: 'रहने दें',
  },
  ta: {
    locale: 'ta-IN', sub: 'டெலிவரி தகவல்',
    placeholder: 'செய்தியை எழுதவும்', send: 'அனுப்பு', today: 'இன்று', yesterday: 'நேற்று',
    optedOut: 'செய்திகள் நிறுத்தப்பட்டன',
    optedOutSub: 'இந்த ஆர்டர் பற்றி இனி உங்களுக்கு செய்தி அனுப்ப மாட்டோம்.',
    offline: 'இணையம் இல்லை. உங்கள் செய்தி இங்கேயே இருக்கும்.',
    badLink: 'இந்த இணைப்பு பழையது', badLinkSub: 'நாங்கள் அனுப்பிய புதிய இணைப்பைத் திறக்கவும்.', notLoaded: 'உரையாடல் திறக்கவில்லை', notLoadedSub: 'இணையத்தைச் சரிபார்த்து மீண்டும் முயலவும்.', again: 'மீண்டும் முயல்க',
    notSent: 'அனுப்பப்படவில்லை. மீண்டும் முயல தட்டவும்.', team: 'உதவிக் குழு', typing: 'எழுதுகிறது…',
    waiting: 'உதவிக் குழுவின் பதிலுக்காகக் காத்திருக்கிறது', tooLong: 'மிக நீளமாக உள்ளது. அதிகபட்சம் 1,000 எழுத்துகள்.',
    tomorrow: 'நாளை', slots: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' }, payOnline: 'ஆன்லைனில் செலுத்துகிறேன்', answers: ['ஆம்', 'இல்லை'], change: ['நாள்', 'நேரம்', 'முகவரி'],
    stop: 'செய்திகளை நிறுத்து', stopAsk: 'இந்த ஆர்டர் பற்றிய எல்லா செய்திகளையும் நிறுத்தவா?', stopYes: 'ஆம், நிறுத்து', cancel: 'வேண்டாம்',
  },
  te: {
    locale: 'te-IN', sub: 'డెలివరీ సమాచారం',
    placeholder: 'సందేశం రాయండి', send: 'పంపు', today: 'ఈరోజు', yesterday: 'నిన్న',
    optedOut: 'సందేశాలు ఆపేశాం',
    optedOutSub: 'ఈ ఆర్డర్ గురించి ఇకపై మీకు సందేశాలు పంపము.',
    offline: 'ఇంటర్నెట్ లేదు. మీ సందేశం ఇక్కడే ఉంటుంది.',
    badLink: 'ఈ లింక్ పాతది', badLinkSub: 'మేము పంపిన కొత్త లింక్ తెరవండి.', notLoaded: 'చాట్ తెరుచుకోలేదు', notLoadedSub: 'ఇంటర్నెట్ చూసి ఇంకోసారి ప్రయత్నించండి.', again: 'ఇంకోసారి ప్రయత్నించండి',
    notSent: 'పంపలేదు. ఇంకోసారి పంపడానికి నొక్కండి.', team: 'సహాయ బృందం', typing: 'రాస్తున్నారు…',
    waiting: 'సహాయ బృందం జవాబు కోసం చూస్తున్నాం', tooLong: 'చాలా పొడవుగా ఉంది. గరిష్ఠంగా 1,000 అక్షరాలు.',
    tomorrow: 'రేపు', slots: { morning: 'ఉదయం', afternoon: 'మధ్యాహ్నం', evening: 'సాయంత్రం' }, payOnline: 'ఆన్‌లైన్‌లో చెల్లిస్తాను', answers: ['అవును', 'కాదు'], change: ['రోజు', 'టైమ్', 'అడ్రస్'],
    stop: 'సందేశాలు ఆపండి', stopAsk: 'ఈ ఆర్డర్ గురించి అన్ని సందేశాలు ఆపాలా?', stopYes: 'అవును, ఆపండి', cancel: 'వద్దు',
  },
} satisfies Record<Lang, Record<string, string | string[] | Record<Slot, string>>>

export const STATUSES: Record<Status, string> = {
  needs_human: 'Needs a person',
  human: 'Desk has it',
  active: 'Bot is chatting',
  awaiting_customer: 'Waiting for a reply',
  resolved: 'Sorted',
  closed: 'Closed',
  opted_out: 'Opted out',
}
export const OUTCOMES: Record<Outcome, string> = {
  reattempt: 'New slot booked',
  address_update: 'Address fixed',
  prepaid: 'Switched to online payment',
  rto: 'Going back to the seller',
  refused_abuse: 'Closed after abuse',
  no_reply: 'No reply',
  opted_out: 'Asked us to stop',
}
export const ACTIONS: Record<Action, string> = {
  reattempt: 'Book a new slot',
  address_update: 'Fix the address',
  prepaid: 'Switch to online payment',
  rto: 'Send it back to the seller',
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/** To the sign-in page, and back here afterwards. No reload: the boxes are already on their way. */
export const signIn = () => navigate('/login?next=' + encodeURIComponent(location.pathname + location.search), true)

// Every request goes through here. Errors come back as {error:{code,message}}.
// A 401 on a desk screen sends the user to the login page.
export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method: init?.method ?? 'GET',
      headers: init?.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Can’t reach the server. Check your connection and try again.')
  }
  if (res.status === 401 && !path.startsWith('/chat/') && path !== '/login' && location.pathname !== '/login') signIn()
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ApiError(res.status, body?.error?.code ?? 'HTTP_' + res.status, body?.error?.message ?? `Request failed (${res.status})`)
  }
  return body as T
}

const IST = 'Asia/Kolkata'
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false })

// Rupees with Indian digit grouping: ₹1,49,999. `paise` keeps two decimals.
export const rupees = (n: number, paise = false) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: paise ? 2 : 0 })

// "4 min", "2 h", "3 d": how long ago, for the conversation list. The space inside never breaks.
export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return ''
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'now'
  if (m < 60) return m + '\u00a0min'
  if (m < 60 * 24) return Math.round(m / 60) + '\u00a0h'
  return Math.round(m / 1440) + '\u00a0d'
}

// The script a text is written in, so the browser picks the right font and line breaking.
export const scriptLang = (text: string) =>
  /[\u0B80-\u0BFF]/.test(text) ? 'ta' : /[\u0C00-\u0C7F]/.test(text) ? 'te' : /[\u0900-\u097F]/.test(text) ? 'hi' : undefined

const DRAFT = 'dobara-draft:'
/** Text somebody is still writing. The tab keeps it, so a reload, another parcel or a new sign-in does not lose it. */
export function useDraft(name: string) {
  const [text, setText] = useState(() => { try { return sessionStorage.getItem(DRAFT + name) ?? '' } catch { return '' } })
  const change = (next: string) => {
    setText(next)
    try {
      if (next) sessionStorage.setItem(DRAFT + name, next)
      else sessionStorage.removeItem(DRAFT + name)
    } catch { /* no storage: it lives only on the screen */ }
  }
  return [text, change] as const
}
export const forgetDrafts = () => {
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(DRAFT)) sessionStorage.removeItem(k) } catch { /* nothing kept */ }
}

/** Keeps a list of messages at its end when one arrives, or when its box or a font changes, unless somebody scrolled up to read.
 *  Returns a function that ends the reading: for whoever sends something. */
export function useStayAtEnd(list: RefObject<HTMLElement | null>, count: number) {
  const reading = useRef(false)
  const toEnd = () => { const el = list.current; if (el && !reading.current) el.scrollTop = el.scrollHeight }
  useEffect(toEnd, [count])
  useEffect(() => {
    const el = list.current
    if (!el) return
    let before = 0, size = ''
    const sizeNow = () => el.clientWidth + ' x ' + el.clientHeight
    const moved = () => {
      if (sizeNow() !== size) return      // the phone was turned or its keyboard opened: nobody scrolled
      const left = el.scrollHeight - el.clientHeight - el.scrollTop
      reading.current = left > 60 && (reading.current || el.scrollTop < before)
      before = el.scrollTop
    }
    const box = new ResizeObserver(() => { size = sizeNow(); toEnd() })
    box.observe(el)
    el.addEventListener('scroll', moved)
    document.fonts.addEventListener('loadingdone', toEnd)
    return () => {
      box.disconnect()
      el.removeEventListener('scroll', moved)
      document.fonts.removeEventListener('loadingdone', toEnd)
    }
  }, [count > 0])
  return () => { reading.current = false }
}

// Loads `path` and reloads it whenever `version` changes. Keeps the old data on
// screen while a reload is in flight, but never shows data from a different path.
export function useFetch<T>(path: string | null, version = 0) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError; loading: boolean }>({ path, loading: true })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    setState((s) => (s.path === path ? { ...s, loading: true } : { path, loading: true }))
    api<T>(path).then(
      (data) => live && setState({ path, data, loading: false }),
      (error: ApiError) => live && setState((s) => ({ ...s, path, error, loading: false })),
    )
    return () => {
      live = false
    }
  }, [path, version, retry])
  const same = state.path === path
  return {
    data: same ? state.data : undefined,
    error: same ? state.error : undefined,
    loading: !same || state.loading,
    reload: () => setRetry((n) => n + 1),
  }
}
