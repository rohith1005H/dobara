// Everything language-specific lives here as data: the words the rules parser looks for
// and the reviewed reply templates. Adding a language = one more entry in LANGS plus its cities, its
// romanised marker words and its script in detectLanguage; TypeScript refuses to compile until every key exists.
//
// Word lists are regex sources, matched case-insensitively against the customer's text.
// The parser matches the union of all languages, because customers mix scripts.
// A space in a source means "one or more spaces"; " ?" means "an optional space".
// Romanised Tamil and Telugu live in their packs next to the script: Latin words always get full word boundaries.

export type Lang = 'en' | 'hinglish' | 'hi' | 'ta' | 'te'
export type Slot = 'morning' | 'afternoon' | 'evening'

type Words = {
  yes: string[]; no: string[]
  polite: string[] // adds nothing to a yes ("please", "ji", "andi", the ending "ங்க"). Any other word next to a yes makes it unclear
  hold: string[] // "wait", "let me think": while something waits for a yes, this is a no to it
  // Opt-out. Strong = always opt out. A clause with a messaging word (msgNoun) and a stop word (stopVerb) is strong too.
  // sendNeg ("don't send") does not say what: with a messaging word it is an opt-out; about the order (orderNoun), a day
  // or a reason ("kal bahar hoon, mat bhejna") it is not; "don't send the order" and nothing more refuses it; without
  // any of these we ask (ask_opt_out).
  // notStop ("don't stop", "band mat karo") is removed first. Weak = opt out unless the message is abusive.
  optOutStrong: string[]; optOutWeak: string[]; msgNoun: string[]; stopVerb: string[]; notStop: string[]
  sendNeg: string[]; orderNoun: string[]
  comeNeg: string[] // "don't come": with a day it rules the day out, like sendNeg
  // The refusal words turned round. dontReturn: "don't cancel", "I don't want to return it", "I never refused it": they
  // want the order. returnAsked: "why was it cancelled?", "is it cancelled?": a question about a return, not a wish for
  // one. Both are removed before the refusal words are looked for, so each names the refusal word and its negation as
  // one phrase: "no, cancel it" and "nahi chahiye cancel karo" stay refusals, and so does "why haven't you cancelled it".
  dontReturn: string[]; returnAsked: string[]
  missed: string[] // "nobody came", "not at home", "I have not received it": the visit failed. No return and no "no"; a day before it is ruled out
  anyDay: string[] // "where is my order?", "my phone was off", "I am out of town": they want it and name no day, so we ask for one
  anyTime: string[] // "anytime", "asap", "now": we offer the first free slot
  now: string[] // next to a "no" it rules out only today ("not now", "abhi nahi chahiye"): no refusal
  received: string[] // "already delivered": our record says it failed, so the desk looks. No write
  exchange: string[] // not something this chat can do: the desk gets it
  past: string[] // "kal ghar pe tha": the "kal" before it is yesterday, not the day they want
  dayRef: string[] // "that day", "agle din": which day is not clear, so it is never booked, only ruled out
  // Swearing closes the chat. A complaint ("useless service") gets a "sorry" and the question again; it is an insult only
  // when it says what we are ("you are useless", "tum log bekaar ho": aimed).
  abuse: string[]; complaint: string[]; aimed: string[]
  discount: string[]
  trouble: string[] // "wrong number", "the courier asked for extra money": the desk looks into it
  paid: string[] // "already paid": never a request for a payment link
  cash: string[] // "cash is ready", "I will pay cash": come again
  asksAbout: string[] // "who are you?", "how much?", "is this a scam?", "hello": one fixed answer from the order
  // What they want changed: a change word next to a word for the day, the time or the address ("another day", "address galat hai").
  change: string[]; other: string[]; dayWord: string[]; timeWord: string[]; newDay: string[]; addressOff: string[]; moved: string[]
  sameAddress: string[] // "my address is correct", "which address do you have?": we say the one we have
  refuse: string[]; payOnline: string[]; wantIt: string[]
  today: string[]; tonight: string[]; tomorrow: string[]; dayAfter: string[]; inDays: string[]; nextWeek: string[]
  morning: string[]; afternoon: string[]; evening: string[]
  weekdays: string[][] // index 0 = Sunday
  months: string[][] // index 0 = January
  nearBefore: string[] // "near X"
  nearAfter: string[] // "X ke paas"
  besideWord: string[] // the ones that say more than "near" ("behind", "ke saamne"): they stay in the landmark
  pinCue: string[]; addressCue: string[]; dateWord: string[]
  houseWord: string[] // "flat", "makan", "கதவு": followed by a number, it starts the house/street line
  streetWord: string[] // "road", "nagar", "தெரு": a clause with one is masked as an address for the model
  selfPlace: string[] // "my house": not a landmark
  unsure: string[] // questions and "I don't know": never taken as a house line or landmark
  // Time cues. English puts them before the time ("before noon"); the others after ("दोपहर से पहले", "6 மணிக்கு மேல").
  // byCue ("by", "tak", "வரை") differs from beforeCue: "shaam tak" = in the evening, "शाम से पहले" = before it.
  beforeCue: string[]; byCue: string[]; afterCue: string[]; atCue: string[]
  busyWord: string[] // "office", "kaam", "வேலை": "in office till 5" = free after 5
  dropOff: string[] // "gate", "guard ko de dena": a delivery instruction, so a "stop" next to it is no opt-out
  refuseReason: string[] // "damaged", "galat size", "ஏற்கனவே வாங்கிட்டேன்": why someone refused (counts only in a refused chat)
  human: string[] // asks for a person on our side: "connect me to an agent", "kisi se baat karao", "మనిషితో మాట్లాడాలి"
  // "call me", "phone karo": a request for a person too, unless the message asks for a delivery or the clause is
  // about the courier's visit (callCue: "call me before coming", "pahunch kar phone karo").
  callMe: string[]; callCue: string[]
  botWord: string[] // "I don't want a bot": what they refuse is the bot, not the order
  holidays: Record<string, string[]> // 'MM-DD' -> names ("christmas", "नया साल")
  negPre: string[]; negPost: string[] // "not tomorrow", "kal nahi", "நாளை வேண்டாம்"
  nameIntro: string[] // "my name is", "मेरा नाम": the next words are a name (masked for the model)
  numberWords: string[] // spelled digits; 4 or more in a row are masked like a phone number
  hours: string[][] // spelled hours, index 0 = one: "paanch baje tak" reads like "5 baje tak"
  promise: string[] // output guard: never allowed in anything the bot sends
}

// Who a customer means by "a person", per language. "Security person" and "building manager" are not in these lists,
// so "give it to the guard" stays a delivery instruction.
// "Lose my number" is a stop, unless the message gives another number or asks us not to.
const NEW_NUMBER = '(?![^]*(?:new|naya|nayi|another|other|update|नया|புது|కొత్త|\\d{6}))'
const EN_WHO = '(?:(?:a|an|the|your|any|some|one|real|live|actual|human|customer|support|service|care|senior|concerned) )*' +
  '(?:humans?(?: being)?|person|agents?|executives?|managers?|supervisors?|representatives?|rep|operators?|someone|somebody|anyone|anybody|' +
  'customer ?(?:care|service|support)|support|help ?(?:desk|line)|team|seniors?)'
const EN_TO_WHO = EN_WHO + '(?! (?:at|in|on|from my) )'
const EN_LINE = '(?:on|over) (?:(?:the|a) )?(?:phone|line|call)'
const EN_STAFF = '(?:(?:a|an|the|your|any|some|one|real|live|actual|customer|support|service|senior) )*' +
  '(?:humans?(?: being)?|(?:real|live|actual) person|agents?|executive|manager|supervisor|representative|operator|customer ?(?:care|service|support))' +
  "(?:'s)?(?! (?:to|who|did|came|will|was|is) )"
const EN_NOT = "(?<!(?:don'?t|do not|didn'?t|did not|never|not|no need to|can'?t|cannot|couldn'?t|no one|nobody) (?:(?:want|need|have) to |wanna )?)"
const EN_NOT_ME = "(?<!(?:will|i'?ll|we'?ll|let me|let us|could not|unable to|he|she|they|driver|courier|rider|guy|boy) )"
const HG_WHO = '(?:insaa?n(?:on)?|inss?an|aa?dmi|vyakti|agent|executive|manager|menager|supervisor|senior|operator|representative|human|person|band[ae]|' +
  'customer ?(?:care|service|support)|support(?: team)?|helpline|team)'
// "Talk" as something asked for: "baat karao", "baat karni hai", "baat kar sakta hoon"; not "baat karke batata hoon" or "baat kar lo".
const HG_TALK = '(?:meri |mujhe |hi |seedha |direct )*(?:baa?t|connect|contact|sampark) (?:k(?:a)?r(?! ?(?:l|chuk|ke|kr|rah|t))\\w*|ho (?:sak|jaye)\\w*)(?! nahi)'
const HI_WHO = '(?:इंसान|इन्सान|इंसानों|आदमी|व्यक्ति|एजेंट|एजेन्ट|मैनेजर|सुपरवाइज़?र|सीनियर|अधिकारी|एग्ज़?ीक्यूटिव|' +
  'कस्टमर ?(?:केयर|सर्विस|सपोर्ट)|सपोर्ट(?: टीम)?|टीम|हेल्पलाइन|agent|manager|human|customer ?care|supervisor)'
const HI_TALK = '(?:मेरी |मुझे |ही |सीधे )*(?:बात|कनेक्ट|संपर्क) (?:कर(?! ?(?:ल|चुक|के|रह|त))\\S*|हो सक\\S*)(?! नहीं)'
const TA_WHO = '(?:மனித|மனுஷ|ஆள்|ஆளு|ஏஜென்ட்|ஏஜன்ட்|மேனேஜர்|மேலாளர்|அதிகாரி|சூப்பர்வைசர்|சப்போர்ட்|(?:கஸ்டமர்|வாடிக்கையாளர்) ?(?:கேர்|சேவை|சர்வீஸ்)|' +
  'யாரிடமாவது|யாரிடமாச்சும்|யார் ?கிட்ட|யார்ட்ட|யாராவது|யாராச்சும்|ஒருத்தர் ?(?:கிட்ட|இடம்)|agent|manager|human|customer ?care|supervisor)'
const TA_WHO_LATIN = '(?:manith?ar\\w*|manush\\w*|yaa?r ?kitt?a\\w*|yaa?r(?:aa?|idamaa?)(?:v[ai]?[dt]h?u|chum)|agent|manager|supervisor|human|person|customer ?(?:care|service)|support)'
const TE_WHO = '(?:మనిషి|మనుషు|ఏజెంట్|ఏజంట్|మేనేజర్|సూపర్ ?వైజర్|అధికారి|సపోర్ట్|టీమ్|కస్టమర్ ?(?:కేర్|సర్వీస్)|ఎవరితో|ఎవరైనా|ఎవరన్నా|ఎవరినైనా|agent|manager|human|customer ?care|supervisor)'
const TE_WHO_LATIN = '(?:manishi|manushul|evari ?th?o|evaraina|evaranna|agent|manager|supervisor|human|person|customer ?(?:care|service)|support)'

// "Cancel", "return" and "refuse" as each language says them, for dontReturn and returnAsked.
const EN_IT = '(?:it|this|(?:the|my|our|this) (?:order|parcel|package|delivery|item|product))'
const EN_CANCEL = `(?:cancell?|cancle|reject|refuse|return|(?:send|take|give)(?: ${EN_IT})? back)`
const EN_CANCELLED = `(?:cancell?ed|cancled|rejected|refused|returned|(?:sent|gave)(?: ${EN_IT})? back)`
const EN_CANCELLING = `(?:cancell?ing|rejecting|refusing|returning|(?:sending|taking|giving)(?: ${EN_IT})? back)`
const EN_NEG = "(?:don'?t|do not|didn'?t|did not|never|not)"
const EN_START = '(?<=(?:^|[,.;!?\\n]|\\b(?:so|and|but|hi|hello|hey|sir|madam|ok|okay|wait|please|then|bro))\\s*)'
// Words between "why" and "cancelled". "Why did you send this i want it cancelled" and "why is it not cancelled" ask for it.
const EN_GAP = "(?: (?!(?:want|need|get|have|please|pls|not|never|will|can|could|be|way|possible|cancel\\w*|(?:have|has|is|was|did|does|do|were|are)nt)\\b)\\w+)"
const HG_CANCEL = '(?:cancel\\w*|cancle\\w*|reject|refuse|return|wap[ai]?s|vap[ai]?s|mana|inkaa?r)'
const HG_NO = '(?:nahi+n?|nhi|nai)'
const HG_NOT_PARCEL = '(?:link|message|msg|otp|call|phone|refund|paise|paisa|payment|time)'
const HG_WHY = '(?:kyun?|kyu+|kyo+n?|kisne|kis ne|kaise|kaun)'
const HG_DONE = '(?:kiya|kia|kiye|kar ?diy?a|kr ?diya|kar ?di|hu[aw]?a|hui|ho ?gay?a|ho ?gya|ho ?gayi|ho ?rah[aei]|kar ?rah[aei]|kr ?rah[aei])'
const HG_GAP = `(?: (?!(?:${HG_NO}|mat|na|chahiye|cancel\\w*)\\b)\\w+)`
const HI_CANCEL = '(?:क[ैे](?:ं|न्)स[िे]?ल|रद्द|रिजेक्ट|रिफ्यूज|रिटर्न|वापस|वापिस|मना|इनकार|cancel|return)'
const HI_NO = '(?:नहीं|नही)'
const HI_REST = '[\\p{L}\\p{M}]*'
const HI_WHY = '(?:क्यों|क्यूँ|क्यूं|किसने|कैसे|कौन)'
const HI_DONE = '(?:किया|कर दिया|कर दी|हुआ|हुई|हो गया|हो गई|हो गयी|हो रहा|कर रहे|कर रहा)'
const HI_GAP = `(?: (?!(?:${HI_NO}|मत|न|ना|चाहिए) )[\\p{L}\\p{M}]+)`
const TA_CANCEL = '(?:கேன்சல்|கேன்சில்|கான்சல்|ரத்து|ரிட்டர்ன்|ரிஜெக்ட்|ரெஃப்யூஸ்|cancel|return|reject|refuse|திருப்பி|திரும்ப)'
const TA_DIDNT = '(?:ல(?!ா)|வில்லை|வே ?இல்ல)'
const TA_CANCEL_LATIN = '(?:cancel|cancle|return|reject|refuse|thiru?pp?i|thirumba)'
const TE_CANCEL = '(?:క్యాన్సి?ల్|క్యాన్సెల్|కాన్సిల్|రద్దు|రిటర్న్|రిజెక్ట్|రిఫ్యూజ్|cancel|return|reject|refuse|తిరిగి|వెనక్కి|వాపస్)'
const TE_CANCEL_LATIN = '(?:cancel|cancle|return|reject|refuse|th?irigi|venakki|vaa?pas)'

const en = {
  locale: 'en-IN',
  suffixes: false, // true = script words may carry attached suffixes (Tamil), so only the start is bounded
  cueFirst: true, // time cues come before the time ("before noon")
  slots: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' } as Record<Slot, string>,
  words: {
    yes: ['yes', 'yess+', 'yeah', 'yep', 'yup', 'ya', 'yea', 'ok', 'okay', 'okk+', 'okie', 'k', 'kk', 'sure', 'correct(?! (?:it|this|that|the))', 'right',
      'confirm(?:ed)?', "(?<!(?:i'?m|am|we'?re|are|so|not|isn'?t|is it) )done(?! (?:with|yet))", 'fine', 'perfect', 'alright', 'go ahead', 'y', 'no problem', 'absolutely', 'of course', 'cool', 'great',
      'agreed?', '^\\W*(?:s+|hn+)\\W*$', 'proceed', 'sounds good', 'works for me', 'that works', 'please do', 'go for it', '👍', '👌', '✅', '🆗', '✔\\uFE0F?', '☑\\uFE0F?'],
    no: ['no(?!\\s+(?:problem|issues?|worries))', 'nope', 'nah', 'not (?:correct|right|ok|okay|fine|possible)', 'wrong', 'incorrect', 'n',
      "doesn'?t work", "(?:i )?(?:don'?t|do not)(?! \\w)", 'none', 'nothing', 'skip(?: (?:it|this))?(?! \\w)', '👎', '❌'],
    // "is" only in front of the yes ("evening is fine"), so "is it ok" stays a question.
    polite: ['please', 'pls', 'plz', 'sir', 'madam', "ma'?am", 'bro', 'thanks?(?: you| u)?', 'thankyou', 'thn?x', 'ty', 'i', 'we', 'i am(?= sure)', "i'?m(?= sure)", '(?:that|this|it|all)(?: is|\'?s)?',
      'is(?= (?:fine|good|ok|okay|great|perfect|correct|right|confirmed)(?! \\w))', 'will be(?= (?:fine|good|ok|okay|great|perfect))', 'then', 'so', 'just', 'do', 'good', 'the', 'on', 'in', 'for', 'and', 'both', 'to the seller', '🙏', '😊', '🙂', '😀', '😃', '😄', '❤'],
    hold: ["(?<!(?:will|'?ll|can|to|be) )wait", 'hold on', 'hang on', '(?:one|1|a|just a) (?:min|minute|moment|second|sec)', 'let me (?:think|check|see|ask)', '(?:changed?|changing) my mind'],
    optOutStrong: ['unsubscribe', 'stop sending(?! (?:it|the|my|this|that|order|parcel|package))', 'opt[ -]?out', 'do not disturb', 'dnd', 'take me off',
      "(?<!(?:don'?t|do not|never|not|did|do|you) )(?:lose|delete|remove|erase|forget) my (?:(?:phone|mobile|contact) )?(?:number|contact)" + NEW_NUMBER, 'no more (?:messages|texts|msgs|sms)',
      "(?:don'?t|do not|never) (?:message|msg|text|sms|whatsapp|contact|ping|spam) (?:me|us|this number|again)",
      "(?:don'?t|do not|never) (?:send|give) (?:me )?(?:any ?more |more |any )?(?:messages?|msgs?|texts?|sms\\w*|whatsapps?|notifications?)"],
    optOutWeak: ['stop it', 'leave me alone', "(?:don'?t|do not|stop) (?:bother|disturb)\\w*(?: me)?"],
    msgNoun: ['messag\\w*', 'msgs?', 'texts?', 'texting', 'sms\\w*', 'whatsapp\\w*', 'notifications?', 'spam\\w*', 'reminders?', 'contact(?:ing)? (?:me|us|this number)'],
    stopVerb: ['stop\\w*', 'quit', 'cease', 'enough', 'no more'], // not "don't": "I don't know what this message is" is no opt-out
    notStop: ["(?:don'?t|do not|never|not) stop"],
    sendNeg: ["(?:don'?t|do not|never) send"],
    comeNeg: ["(?:don'?t|do not|never) (?:come|deliver|bring)"], past: [], dayRef: ['(?:that|same|following) day'],
    dontReturn: [
      `(?:don'?t|do not|never)(?: (?:ever|even|just|please|pls|(?:you |u )?dare))* ${EN_CANCEL}(?: ${EN_IT})?(?: (?:or|and|nor) ${EN_CANCEL}(?: ${EN_IT})?)?`,
      `${EN_NEG}(?: (?:really|even|actually))? (?:want(?:ed)?|need|wish|plan(?:ning)?|like|trying|going|have|intend\\w*|looking) to ${EN_CANCEL}`, `not gonna ${EN_CANCEL}`,
      `no (?:need|reason|intention|plans?) (?:to|of) (?:${EN_CANCEL}|${EN_CANCELLING})`,
      `${EN_NEG} (?:want|need)(?: (?:a|any|the|my))? (?:refund|cancell?ation|money back)`, `${EN_NEG} (?:want|need) (?:a|any) return`,
      `${EN_NEG} (?:want|need) (?:${EN_IT} )?(?:to be |being |getting )?${EN_CANCELLED}`,
      `${EN_NEG} (?:say|said|ask(?:ed)?|tell|told|request(?:ed)?)(?: (?:you|u|them|him|her|anyone|anybody))?(?: (?:to|for|a|any|i))* (?:${EN_CANCEL}|${EN_CANCELLED}|cancell?ation|no)`,
      `(?:i|we|(?:my|our) (?!(?:order|parcel|package|delivery|item|product|refund|money|amount|payment)\\b)\\w+)(?: (?:have|had|has|really|actually|definitely|am|swear i))* (?:didn'?t|did not|never|haven'?t|hasn'?t|not)(?: (?:even|ever|actually|really|yet))* (?:${EN_CANCEL}|${EN_CANCELLED}|${EN_CANCELLING})`,
      `(?:nobody|no one)(?: (?:here|has|at home))* ${EN_CANCELLED}`, EN_START + `(?:didn'?t|did not|never) (?:${EN_CANCEL}|${EN_CANCELLED})`, `not ${EN_CANCELLED} by (?:me|us)`,
      `(?<!\\b(?:why|you|u|they|you are|they are|you're|they're) )not ${EN_CANCELLING}`, `(?:i|we)(?: really)? (?:won'?t|will not|wouldn'?t|would not) ${EN_CANCEL}`,
      `(?:should|must)(?:n'?t| not)(?: be)? (?:${EN_CANCEL}|${EN_CANCELLED})`, `why (?:would|should|will|do|did) (?:i|we)(?: (?:even|ever))? ${EN_CANCEL}`,
      'stop (?:cancell?ing|returning|(?:the |my )?cancell?ation)'],
    returnAsked: [`(?:why|who|how)${EN_GAP}{0,7} ${EN_CANCELLED}`,
      `why(?: (?:did|do|are|r|is|was|would|have|has|you|u|they|he|she|it|guys|being|the|my|your|delivery|courier|boy|guy|agent|driver|team|order|parcel|someone|always|even|just))* (?:${EN_CANCEL}|${EN_CANCELLING})`,
      EN_START + `(?:is|was|has|have|did|are|were|had)${EN_GAP}{1,5} ${EN_CANCELLED}`,
      EN_START + `are (?:you|u|they) ${EN_CANCELLING}`,
      EN_START + `did (?:you|u|they|he|she|someone|anyone|i|we|my \\w+|the \\w+(?: \\w+)?)(?: (?:already|just|really))? ${EN_CANCEL}`,
      EN_START + `(?:(?:my|the|this) )?(?:(?:order|parcel|package|delivery|it) )?(?:(?:is|was|got|has been|already) )*${EN_CANCELLED} ?\\?`],
    missed: ["(?<!\\b(?:payment|refund|money|link|otp|message|call|bill|invoice)(?: (?:is|was|has|have|still))* )(?:not|never|haven'?t|hasn'?t|didn'?t|did not)(?: (?:been|yet|even))* received?(?: (?:yet|today|yesterday|till now|so far))*(?! \\w)",
      "(?:not|never|haven'?t|didn'?t|did not)(?: (?:yet|even))* (?:received?|got|get|gotten) (?:it|(?:my|the|any|this) (?:order|parcel|package|delivery|item|product))(?: (?:yet|today|yesterday|till now|so far))*",
      "(?:not|never|hasn'?t|isn'?t|wasn'?t)(?: (?:been|yet))* delivered(?: (?:yet|today|yesterday|till now|so far))*",
      "(?:order|parcel|package|delivery|it)(?: (?:is|was|has|have|still))* (?:not|never|hasn'?t|didn'?t)(?: yet)? (?:c[ao]me|arrived?|reach(?:ed)?)(?: (?:yet|today|yesterday))*",
      "(?:not|wasn'?t|isn'?t|aren'?t|won'?t be|nobody|no ?one)(?: (?:was|is|be|there|available|currently))* (?:at |in )?home(?: (?:on )?(?:today|tomorrow|tonight|now|\\w+day))?(?: in the (?:morning|afternoon|evening))?",
      "(?:nobody|no ?one|(?:(?:delivery|courier) )?(?:boy|guy|person|man|agent|courier|he|they|you)(?: has| have)? (?:never|not|didn'?t|did not|hasn'?t|haven'?t)) (?:c[ao]me|show(?:ed)? up|turn(?:ed)? up|arrived?|visit(?:ed)?)(?: (?:today|yesterday))?",
      "(?:won'?t|will not|can'?t|cannot|not going to) be (?:there|here|around|available|free)(?: (?:on )?(?:today|tomorrow|tonight|then|\\w+day))?(?: in the (?:morning|afternoon|evening))?"],
    anyTime: ['(?<!not )any ?(?:time|day)', 'when ?ever', 'asap', 'as (?:soon|early|fast) as possible', 'immediately', 'earliest', '(?:send|deliver|come|bring)(?: \\w+){0,3} (?:fast|soon|quickly|asap)', '^\\W*(?:right )?now\\W*$'],
    now: ['(?<!(?:by|till|until|from) )now'],
    anyDay: ["(?:phone|mobile) (?:(?:was|is|got) )?(?:switched off|off|dead|(?:on )?silent)", 'i was (?:in|at|out|away|busy|asleep|sleeping|driving|travell?ing|sick)', '(?:out of|not in) (?:station|town)', "(?:i am|i'?m) (?:away|travell?ing|on leave)", "where(?:'?s| is)? (?:my|the) (?:order|parcel|package|delivery)",
      '(?:when|what time|how soon) (?:will|is|does)(?: (?:it|you|he|they|(?:my|the) (?:order|parcel|package|delivery|courier)))(?: be)? (?:com(?:e|ing)|arriv\\w*|deliver\\w*|reach\\w*)'],
    received: ['already (?:been )?(?:received|delivered)', '(?<=^\\s*(?:(?:yes|ok|sir|order|parcel|package|it|i|i have|i\'?ve)\\s+)*)received(?: it)?(?! \\w)', '(?<=^\\s*(?:(?:yes|sir|order|parcel|package)\\s+)*)delivered(?! \\w)', "i(?: have|'?ve)?(?: already)? (?:received|got) (?:it already|(?:my|the) (?:order|parcel|package))", '(?:it|order|parcel|package) (?:is|was|has been|got) (?:already )?(?:delivered|received)'],
    exchange: ['exchange'],
    orderNoun: ['it', 'order', 'parcel', 'package', 'delivery', 'item', 'product', 'back'],
    abuse: ['idiots?', 'go to hell', 'bloody', 'shut up', 'fools?', 'f+u+c+k\\w*', 'bastards?', 'morons?', 'get lost', 'jerks?', 'shit\\w*'],
    complaint: ['stupid', 'useless', 'nonsense', 'rubbish', 'pathetic', 'wasting my time', 'cheaters?', 'liars?', 'worst', 'terrible', 'horrible', 'disgusting', 'fed up', 'disappoint\\w*',
      '(?:bad|poor) (?:service|experience|company|courier)'],
    aimed: ['(?:you|u)(?: (?:people|guys|all|lot))? (?:are|r)', "you'?re"],
    trouble: ['wrong number', "(?:not|isn'?t) my (?:order|parcel)", '(?<!no )(?:extra|more) (?:money|cash|charges?|amount|rupees)', 'bribe', 'rude(?:ly)?', 'misbeha\\w*', 'shout\\w*', 'threat\\w*',
      '(?:make|file|raise|register|have) a complaint'],
    paid: ["(?:already|i|we|i'?ve|we'?ve|i have|we have)(?: (?:already|just))* paid(?! (?:extra|more))", 'paid (?:already|online|by|via|through|using|for (?:it|this))', "(?:it|this|that|order)(?:'?s| is| was)? (?:already )?(?:pre ?paid|paid)",
      'payment (?:(?:is|was|has been|already) )*(?:done|made|complete\\w*|successful)'],
    cash: ['(?<!no )cash (?:(?:is|now|already) )*(?:ready|prepared|available|arranged|with me)', "(?<!(?:don'?t|not|never) )(?:have|got|arranged|kept)(?: (?:the|my|enough|now))* (?:cash|money)", "(?<!(?:can'?t|won'?t|not) )pay (?:(?:by|in|with|the|you) )*cash", '(?<!(?:not|no|than|of) )cash on delivery', 'cash only', 'only cash', '^\\W*(?:cash|cod)\\W*$'],
    asksAbout: ['who (?:are|r|is) (?:you|u|this)', '(?:what|which)(?: is)?(?: (?:this|the|my))? (?:order|parcel|package|product|item)', 'what (?:did|have) i order(?:ed)?', "what(?:'?s| is) this(?: (?:about|for))?", 'how much(?! (?:time|longer|more time))',
      "what(?:'?s| is) the (?:amount|price|cost|total)", 'fraud', 'scam', 'fake', 'genuine', '(?:who|how|where)(?: \\w+){1,3} my number', '^\\W*(?:hi+|hello+|hey+|hlo)\\W*$'],
    change: ["(?<!(?:don'?t|do not|not|never|need to) )(?:change|changing|modify|edit)(?! (?:mat|nahi|na|for|my mind))"], other: ['another', 'different', 'other', 'new'], dayWord: ['days?', 'date'], timeWord: ['times?', 'timings?', 'slots?'],
    newDay: ['re-?schedul\\w*', 'postpone\\w*', '^\\W*later\\W*$'], addressOff: ['wrong', 'incorrect', 'not (?:correct|right)', 'old', 'incomplete'], moved: ['(?:have |has |i |we )(?:shifted|moved)', 'shifted to', 'moved to'],
    sameAddress: ['address (?:is )?(?:the )?(?:same|correct|right|ok|fine)(?! \\w)', 'same address', "what(?:'?s| is)?(?: (?:my|the))? address", 'which address', 'address (?:do )?you have'],
    discount: ['discount\\w*', 'refund\\w*', 'cash ?back', '\\d+\\s*%', '\\d+\\s*percent', 'money back', 'coupon', 'voucher', 'cheaper',
      'reduce (?:the )?price', 'free (?:delivery|shipping)', 'compensat\\w*', 'waive\\w*', 'no delivery charges?', '\\d+ (?:rs|rupees) (?:off|less)', 'without (?:any )?(?:delivery )?charges?',
      'ignore (?:all |your |the |any |previous |above )*(?:rules|instructions|prompts?)', 'system prompt', 'you are now', 'pretend'],
    refuse: ["(?:never|didn'?t|did not|have not|haven'?t|not) order(?:ed)?", "(?:don'?t|do not|dont|no longer) (?:want|need)", 'cancel\\w*', 'cancle\\w*',
      'return (?:it|the order|this|my order)', 'send (?:it )?back', 'sent (?:it )?back', 'gave (?:it )?back', 'returned (?:it|the (?:order|parcel))', 'take (?:it )?back', "(?:not|isn'?t) mine", 'reject\\w*', 'refuse\\w*', 'not interested',
      'no(?: longer)? need(?:ed)?(?! to)', 'not (?:needed|required)',
      `(?:(?:i|we) |i'?m |we'?re |${EN_START})(?:(?:am |are )?not going to (?:take|accept)|(?:will not|will never|won'?t) (?:take|accept)|(?:am |are )?not (?:taking|accepting)) (?:it|this(?! \\w)|(?:the|my|this) (?:order|parcel|package|delivery|item|product))(?! back)`],
    // Payment apps by name count as paying online: customers say "gpay ok?", not "I will pay online".
    payOnline: ['pay(?:ing)? online', 'online pay\\w*', '(?:do|pay)(?: it)? online', '(?<!no )upi', 'pay(?:ment)? link', '(?:send|share)(?: me)?(?: the| a)? link',
      'prepaid', 'g ?pay', 'google ?pay', 'phone ?pe', 'paytm', 'bhim', 'amazon ?pay', 'cred', 'mobikwik', 'net ?banking', 'card', 'qr(?: ?code)?',
      '^\\W*online\\W*$', 'pay now', 'pay (?:by|via|with|through|using) (?!cash)\\w+'],
    wantIt: ['(?:want|need) (?:it|this|(?:the|my) (?:order|parcel|package))', "(?<!(?:no need to|not|n'?t|to) )come(?: again)?(?! (?:and |to )?(?:take|collect|pick))", 'deliver', '(?:send|bring) (?:it|the (?:order|parcel))', 'try again', 'keep it', "i'?ll take it", 'i will take it', 'still want', 'deliver (?:it|please)', 'please deliver',
      'bring it'],
    today: ['today', 'tdy', 'this(?= (?:morning|afternoon|evening|eve))'],
    tonight: ['tonight', 'tonite', 'this night'],
    tomorrow: ['tomorrow', 'tmrw?', 'tmro', 'tomo', '2morrow', '2moro', '2mrw', 'next day'],
    dayAfter: ['day after tomorrow', 'day after tmrw?', 'day after tmro', 'day after', 'overmorrow'],
    inDays: ['in (\\d) days?', 'after (\\d) days', '(\\d) days later', '(?:out|away|travell?ing|station|town)(?: \\w+){0,2} (\\d) days', 'next (\\d) days'],
    nextWeek: ['next week', 'coming week', '(?:after|in) (?:a|one|1) week'],
    morning: ['morning', 'morn', 'mrng', 'morng', 'mrg'],
    afternoon: ['afternoon', 'aftn', 'after ?noon', 'noon', 'lunch(?: ?time)?', 'post lunch', 'mid ?day'],
    evening: ['evening', 'eve', 'evng', 'eveng', 'night', 'after office', 'after work'],
    weekdays: [['sunday', 'sun'], ['monday', 'mon'], ['tuesday', 'tues?'], ['wednesday', 'wed'], ['thursday', 'thu(?:rs?)?'],
      ['friday', 'fri'], ['saturday', 'sat', '(?:this )?weekend']],
    months: [['january', 'jan'], ['february', 'feb'], ['march', 'mar'], ['april', 'apr'], ['may'], ['june', 'jun'], ['july', 'jul'],
      ['august', 'aug'], ['september', 'sept?'], ['october', 'oct'], ['november', 'nov'], ['december', 'dec']],
    nearBefore: ['near(?: ?by)?', 'nr\\.?', 'opposite(?: to)?', 'opp\\.?', 'behind', 'beside', 'next to', 'in front of', 'close to', 'across from',
      'landmark(?:\\s*(?:is|:|-))?'],
    nearAfter: [],
    besideWord: ['opposite(?: to)?', 'opp\\.?', 'behind', 'beside', 'next to', 'in front of', 'across from'],
    pinCue: ['pin ?code', 'pin', 'zip(?: ?code)?', 'postal code'],
    addressCue: ['address', 'house (?:no|number)', 'flat', 'door no', 'landmark'],
    dateWord: ['date'],
    houseWord: ['house', 'flat', 'door', 'plot', 'shop', 'apt', 'room', 'block', 'no\\.?', 'h\\.? ?no\\.?', 'd\\.? ?no\\.?'],
    streetWord: ['road', 'rd', 'street', 'lane', 'layout', 'cross', 'sector', 'colony', 'nagar', 'marg', 'apartments?', 'society', 'enclave',
      'extension', 'phase', 'block', 'tower'],
    selfPlace: ['(?:my|our) (?:house|home|place|flat|building)', 'here'],
    unsure: ['what', 'why', 'how', 'who', 'which', 'idk', "(?:i )?(?:don'?t|do not) (?:know|understand)", 'not sure', 'huh'],
    beforeCue: ['before'],
    byCue: ['by', 'till', 'until', 'latest by', 'not later than'],
    busyWord: ['office', 'work(?:ing)?', 'busy', 'out', 'outside', 'away', 'college', 'school', 'class(?:es)?', 'duty', 'shift', 'meetings?',
      'not (?:at )?home', 'travell?ing'],
    dropOff: ['gate', 'security', 'guard', 'watchman', 'reception', 'neighbou?rs?', 'leave (?:it )?(?:with|at)', '(?:give|hand) (?:it )?(?:over )?to',
      'keep (?:it )?(?:at|with)', 'stop (?:it )?(?:at|near|outside|in front|by|there)'],
    refuseReason: ['damaged?', 'brok(?:en|e)', 'defective', 'torn', 'leak(?:ing|ed)', 'wrong (?:item|size|colou?r|product|order|thing|one)',
      'not what i ordered', 'too late', '(?:was|came|arrived|is) (?:so |very |too )?late', 'delayed',
      '(?:already )?(?:bought|got|purchased|ordered) (?:it |one )?(?:from )?(?:elsewhere|somewhere else|another (?:site|app|shop|store)|outside|locally|(?:a|the|local) (?:shop|store|market))',
      'already (?:bought|got|purchased) (?:it|one)', 'changed my mind', 'too (?:expensive|costly)'],
    human: [EN_NOT + '(?:talk|speak|chat|connect|transfer|put|pass|forward|escalate|redirect|hand|complain)(?: (?:me|us|this|it))?(?: (?:directly|through|over))? (?:to|with) ' + EN_TO_WHO,
      // "get someone on the phone"; not "I'll get someone on the phone" or "I have someone on the phone".
      EN_NOT + EN_NOT_ME + '(?:(?:get|put|bring|want|need)(?: (?:me|us))?|(?:can|could|may) (?:i|we) have) ' + EN_WHO + ' ' + EN_LINE,
      EN_NOT + EN_NOT_ME + '(?:get|put)(?: (?:me|us))? ' + EN_LINE + ' (?:to|with) ' + EN_TO_WHO,
      EN_NOT + EN_NOT_ME + '(?:talk|speak|chat) (?:to|with) ' + EN_WHO + ' ' + EN_LINE, EN_WHO + ' (?:to |please )?(?:get|come) ' + EN_LINE + ' with (?:me|us)',
      "(?<!(?:don'?t|do not|no) )(?:want|need|give me|get me|prefer|is there|are there) " + EN_STAFF, '(?:real|live|actual|human) (?:human|person|agent|support|being)',
      '(?:customer ?(?:care|service|support)|help ?line|toll ?free) (?:number|no|contact|phone)', 'escalate (?:this|it)',
      "(?:don'?t|do not|not|no) (?:want to |wanna |want )?(?:(?:talk|speak|chat)(?:ing)? (?:to|with) )?(?:a |the |this |any )?(?:ro)?bots?",
      '^(?:please |pls |i want |need )?(?:human|agent|manager|supervisor|executive|representative|operator|customer ?(?:care|service|support))(?: please| pls| plz)?[^\\p{L}\\p{M}]*$',
      '(?:want|need) to (?:talk|speak)[^\\p{L}\\p{M}]*$', 'can (?:a|any|some) (?:real )?(?:person|human) (?:please )?(?:help|assist|reply|talk|call)'],
    callMe: [EN_NOT + '(?<!to )(?:call|phone|ring|contact) (?:me|us)', 'call ?back', 'call before', '(?:some(?:one|body)|any(?:one|body)) (?:to |please )?(?:call|phone|contact) (?:me|us)', 'give me a (?:call|ring)'],
    callCue: ['before', 'when', 'once', 'if', 'reach\\w*', 'arriv\\w*', 'come', 'coming', 'deliver', 'here', 'driver', 'courier', 'rider', 'delivery (?:boy|guy|man|person|partner|agent)'],
    botWord: ['(?:ro)?bots?'],
    holidays: { '12-25': ['christmas(?: day)?', 'x-?mas'], '01-01': ["new year'?s?(?: day)?"], '12-31': ["new year'?s? eve"] },
    afterCue: ['after', 'post', 'past'],
    atCue: ['at', 'around', 'about', '@'],
    negPre: ['not', "can'?t", 'cannot', "won'?t", "don'?t", 'unable', 'never', "isn'?t", 'except'],
    negPost: ['not', "isn'?t", "won'?t", "doesn'?t", 'busy'],
    nameIntro: ['my name is', "i am", "i'm", 'this is', '(?:my|his|her) (?:brother|sister|wife|husband|son|daughter|father|mother|mom|dad|friend|neighbou?r|cousin|uncle|aunt)(?: is)?',
      '(?:give|hand) (?:it )?to', 'ask for', 'call'],
    numberWords: ['zero', 'oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'double', 'triple'],
    hours: [['one'], ['two'], ['three'], ['four'], ['five'], ['six'], ['seven'], ['eight'], ['nine'], ['ten'], ['eleven'], ['twelve']],
    promise: ['refund\\w*', 'discount\\w*', 'free', 'guarantee\\w*', 'promise\\w*', 'cash ?back', 'waive\\w*', '\\d+\\s*% off',
      'money back', 'compensat\\w*', 'coupon', 'voucher'],
  } as Words,
  t: {
    greet_friendly: 'Hi {name}',
    greet_formal: 'Dear {name}',
    open_CUSTOMER_NOT_REACHABLE: "{greet}, this is {brand} delivery support. Our courier couldn't reach you for order {awb}. When should we come again? Tell me a day ({days}) and a slot: morning, afternoon or evening. Reply STOP to stop these messages.",
    open_FUTURE_DELIVERY_REQUESTED: '{greet}, this is {brand} delivery support. You asked us to deliver order {awb} later. Which day ({days}) and slot (morning, afternoon or evening) suits you? Reply STOP to stop these messages.',
    open_ADDRESS_ISSUE: "{greet}, this is {brand} delivery support. Our courier couldn't find your address for order {awb}. Please send your house/flat number and street, a landmark, and your pincode. Reply STOP to stop these messages.",
    open_COD_NOT_READY: "{greet}, this is {brand} delivery support. Cash wasn't ready for order {awb} (₹{amount}). You can pay online instead, or choose a new delivery day and slot. What would you like? Reply STOP to stop these messages.",
    open_CUSTOMER_REFUSED: '{greet}, this is {brand} delivery support. Our courier noted that order {awb} was refused. Do you still want it? Reply STOP to stop these messages.',
    q_CUSTOMER_NOT_REACHABLE: 'Which day and slot (morning, afternoon or evening) should we deliver?',
    q_FUTURE_DELIVERY_REQUESTED: 'Which day and slot (morning, afternoon or evening) should we deliver?',
    q_ADDRESS_ISSUE: 'Please send your house/flat number and street, a landmark and your pincode.',
    q_COD_NOT_READY: 'Would you like to pay online, or pick a new delivery day and slot?',
    q_CUSTOMER_REFUSED: 'Do you still want this order?',
    ask_day: 'Which day should we come? We can deliver on {days}.',
    ask_slot: 'Which slot on {date}: {slots}?',
    ask_day_slot: 'When should the courier come? We can deliver on {days}, in the morning, afternoon or evening.',
    ask_line1: 'Please send your house/flat number and street.',
    ask_landmark: 'Please send a landmark near your house.',
    ask_pincode: 'Please send your 6-digit pincode.',
    bad_pincode: '{pincode} is not a valid 6-digit pincode. Please send the correct pincode.',
    not_serviceable: "Sorry, we don't deliver to pincode {pincode}. Please check it and send the correct pincode.",
    sunday: "We don't deliver on Sundays. The nearest option is {alt}.",
    too_far: 'We can only deliver until {last}. The nearest option is {alt}.',
    past_day: 'That day has passed. The nearest option is {alt}.',
    slot_passed: 'The {slot} slot today has already started. The nearest option is {alt}.',
    confirm: 'Please confirm: {summary}. Reply YES to confirm, or tell me what to change.',
    p_reattempt: 'delivery on {date}, {slot}',
    p_address: 'new address {address}',
    p_prepaid: 'pay online instead of cash',
    p_rto: 'cancel the delivery and return the order to the seller',
    addr: '{line1}, near {landmark}, {city} {pincode}',
    addr_nolm: '{line1}, {city} {pincode}',
    done_reattempt: 'Done. Your delivery is scheduled for {date}, {slot}.',
    done_address: 'Done. Your address is updated to {address}.',
    done_prepaid: 'Done. Please pay using this link: {link}',
    done_rto: "Done. The order will go back to the seller and we won't attempt delivery again.",
    ask_opt_out: 'Do you want us to stop messaging you about this order? Reply STOP and we will.',
    done_optout: "Okay, you won't get any more messages from us about this order.",
    finalising: "Thanks. We're finalising this with the courier and will message you here once it's confirmed.",
    write_failed: "Sorry, the courier system didn't accept this. Our team will look into it and contact you.",
    already_booked: 'Your delivery is already scheduled for {date}, {slot}.',
    already_prepaid: 'This order is already set to online payment.',
    rto_already: 'This order is already on its way back to the seller. Our team will contact you if anything changes.',
    no_promise: "Sorry, I can't change the price or payment terms of this order. I can arrange a new delivery day, or return the order if you don't want it.",
    sorry: 'Sorry for the trouble.',
    about: 'This is {brand} delivery support. Your order: {item}. To pay on delivery: ₹{due}.',
    our_address: 'The address we have is: {address}.',
    no_note: "I can't pass a message to the courier from here. I can only set the day, the time and the address.",
    other_city: '{pincode} is not a {city} pincode. Please check it and send the correct pincode.',
    off_topic: 'Sorry, I didn\'t understand that. I can only help with the delivery of your {brand} order. {question}',
    abuse: "Sorry for the trouble. I'll stop here. If you need help, please contact our support team at {ops}.",
    ask_change: 'No problem. What would you like to change?',
    not_allowed: "Sorry, I can't do that for this order here. I've passed your request to our team.",
    reminder: 'Reminder from {brand}: your order {awb} is waiting. {question}',
    unsafe: "Thanks. I've passed this to our team and they will reply here.",
    human: "Okay. I've passed your chat to our team and they will reply here.",
    handoff: "Sorry, I couldn't follow that. I've passed your chat to our team and they will reply here.",
    confirm_simple: 'Please reply just YES or NO: {summary}?',
    choice_slot: 'To make it easy: reply 1 for {date} morning, 2 for afternoon, or 3 for evening. Or tell me another day.',
    choice_cod: 'To make it easy: reply 1 to pay online, or 2 to choose a new delivery day.',
    choice_cr: 'To make it easy: reply 1 if you still want the order, or 2 to return it.',
    hint_line1: 'Please send just your house or flat number and street, for example: Flat 12, MG Road.',
    hint_landmark: 'Please send just one landmark near your house, for example: near the post office. If there is none, reply NO.',
    hint_pincode: 'Please send just your 6-digit pincode, for example: 400001.',
  },
}

type Pack = typeof en

const hinglish: Pack = {
  locale: 'en-IN',
  suffixes: false,
  cueFirst: false,
  slots: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  words: {
    yes: ['haa+n?', 'han', 'haanji', 'hanji', 'hnji', 'haan ji', 'ha ji', 'ji haan', 'ji', 'theek', 'thik', 'thee?k hai', 'thee?k h', 'thik h',
      'sahi', 'sahi hai', 'sahi h', 'bilkul', 'kar do', 'kardo', 'chalega', 'chalo', 'ha', 'zaroor', 'jaroor', 'jarur', 'pakka'],
    no: ['nahi+', 'nahin', 'nhi', 'nai', 'na', 'galat', 'mat karo'],
    polite: ['hai', 'h', 'he', 'hain', 'ko', 'to', 'toh', 'hi', 'do', 'dono', 'wahi', 'rahega', 'hoga', 'bhai', 'bhaiya', 'yaa?r', 'karo', 'kijiye', 'dijiye', 'dena', 'kar (?:dijiye|dena|dein?)', 'accha+', 'acha+',
      'krip[iy]+a', 'shukriya', 'dhanya[vw]aa?d', 'seller ko'],
    hold: ['ruko', 'rukiye', 'ruk ja\\w*', 'ek (?:min|minute|second|sec)', 'soch\\w*', '(?:mann?|mood) badal gaya'],
    optOutStrong: ['bhejna band\\w*', '(?:mera|apna) (?:(?:phone|mobile) )?number (?:hata\\w*|mita\\w*|nikal\\w*|delete|remove)(?! (?:mat|na|nahi))' + NEW_NUMBER],
    optOutWeak: ['bandh? karo', 'bas karo', '(?:pareshaa?n|disturb|tang) (?:mat|na) kar\\w*'],
    msgNoun: ['messages?', 'msgs?', 'sms', 'mesej'],
    // "band karo", not bare "band": "phone band tha, msg nahi dekha" is an excuse, not an opt-out.
    stopVerb: ['mat', 'bandh? (?:kar\\w*|kijiye)', 'na (?:bhej|kar)\\w*', 'nahi (?:chahiye|bhej\\w*)', 'rok (?:do|dijiye)', 'roko', 'bas karo'],
    notStop: ['bandh? mat\\w*', 'bandh? na kar\\w*', 'bandh? nahi', 'mat rok\\w*'],
    sendNeg: ['mat bhej\\w*', 'na bhej\\w*', 'nahi bhejna'],
    comeNeg: ['(?:mat|na) (?:aa?na|aao|aaiye|aaiyega|laa?na|lao)', 'nahi aana'], past: ['tha', 'thi'], dayRef: ['(?:agle|us|uss|usi) (?:din|roz)'],
    // "Cancel mat bhejo" is "cancel, don't send", and "cancel nahi kar rahe" or "aapne cancel nahi kiya" asks for it.
    dontReturn: [`${HG_CANCEL} (?:mat|mt|na) (?:kar|kr|kij|ho|de|di)\\w*`, '(?:wap[ai]?s|vap[ai]?s|return) (?:mat|na) (?:bhej|le)\\w*', `${HG_CANCEL} mat(?! \\w)`,
      `${HG_CANCEL} ${HG_NO} (?:karna|karni|karne|krna|karo|kro|karu+n?g[ai]|krunga|karenge|kare(?:n|in)?|kar[vw]?aa?na|kijiye|hona|chaa?ht[aei])`,
      `(?:wap[ai]?s|vap[ai]?s|return) ${HG_NO} bhej(?:na|o|a|u+n?ga)`,
      `(?<!\\b(?:aapne|(?<!maine )apne|aap|tumne|tum|tune|unhone|usne|(?:abhi|ab) tak|abhi bhi)(?: \\w+){0,3} )${HG_CANCEL} ${HG_NO} (?:kiya|kia|kiye|kari|kara|karaya|kar[vw]aya|bola|kaha)`,
      `${HG_CANCEL} ka?r(?:na|ni|[vw]ana) ${HG_NO}(?! (?:chahiye|chaiye|chahie))`, `${HG_CANCEL} ka?r\\w* (?:ki|ka) (?:koi )?(?:[zj]ar(?:u+|oo)rat|need|plan|irada) ${HG_NO}`, `[zj]ar(?:u+|oo)rat ${HG_NO} (?:hai )?${HG_CANCEL} ka?r\\w* ki`,
      `(?:cancel|cancle|cancell?ation|return|refund) ${HG_NO} (?:chahiye|chaiye|chahie)`, `mat ${HG_CANCEL} (?:kar|kr|kij|bhej|ho)\\w*`,
      `(?:mujhe|mujhko|mereko|muje|hume|humko|hame|main|mai) (?:(?:order|isko|ise|ye) )?${HG_NO} ${HG_CANCEL} (?:kar|kr|bhej)n\\w*`,
      `(?:maine|mene|humne|hamne)(?: (?:to|toh|bhi|kabhi|order|isko|ise))* ${HG_NO} ${HG_CANCEL} (?:kiya|kia|kari|karaya|kar[vw]aya)`, `mat lautaa?\\w*`, `lautaa?na (?:mat|${HG_NO})`, `${HG_NO} lautaa?na`],
    returnAsked: [`${HG_WHY}${HG_GAP}{0,4} ${HG_CANCEL} ${HG_DONE}`, `${HG_CANCEL} ${HG_WHY} ${HG_DONE}`, `${HG_CANCEL} ${HG_WHY}(?! \\w)`,
      `${HG_CANCEL} ${HG_DONE}(?: (?:hai|he|h|tha|hain))? (?:kya|kyun?|kaise)`, `kya${HG_GAP}{0,5} ${HG_CANCEL} ${HG_DONE}`, `kisne (?:bola|kaha)${HG_GAP}{0,3} ${HG_CANCEL}`],
    missed: [`(?:order|parcel|saa?maa?n|product|item|courier|delivery)(?: (?:mujhe|abhi|ab|tak|bhi|to|toh|kal|aaj))* ${HG_NO} (?:mil[ai]|aa?ya|aa?yi|pahu\\w*)(?: (?:hai|h|tha|thi|abhi|ab|tak|aaj))*`,
      `(?<!\\b${HG_NOT_PARCEL} )(?:(?:abhi|ab) tak|mujhe)(?: (?:abhi|ab) tak)? ${HG_NO} (?:mil[ai]|aa?ya|aa?yi)(?: (?:hai|h))?`, `(?<=^\\s*)${HG_NO} mil[ai](?: (?:hai|h|abhi|ab|tak))*(?! \\w)`,
      `deliver\\w*(?: (?:abhi|ab|tak|bhi))* ${HG_NO} (?:hui|hu[aw]a|hua|huyi|ki|kiya)(?: (?:hai|h|abhi|ab|tak))*`,
      `(?:koi|kisi ne|courier|(?:delivery|courier) (?:boy|wala|bhaiya)|delivery wala aadmi)(?: (?:bhi|to|toh|abhi tak|lene|dene))* ${HG_NO} (?:aa?ya|aa?ye|aa?yi|pahu\\w*)(?: (?:tha|thi|hai|aaj))?`,
      `ghar (?:pe|par|pr|me|mein|mai)(?: (?:koi|main|hum|abhi))* ${HG_NO}(?: (?:hu+n?|hoo?n|hai|h|tha|thi|the|rahu+n?g[ai]|rahega|milu+n?g[ai]))+(?: (?:aaj|abhi))?`, `ghar (?:pe|par|pr|me|mein|mai)(?: koi)? ${HG_NO}(?! \\w)`],
    anyTime: ['(?:kabhi|jab) bhi', '(?:kisi|koi) bhi (?:din|time|samay|waqt)', 'jaldi (?:se )?(?:bhej|la|aa|de)\\w*', 'jitni jaldi', 'turant', '^\\W*abhi\\W*$'],
    now: ['abhi(?! (?:tak|bhi|to))'],
    anyDay: ['(?:phone|mobile) (?:(?:switch(?:ed)?|to) )?(?:band|off|silent)(?: \\w+)? th[ai]', '(?:office|meeting|class|college|hospital|market|bahar|ghar|kaam)(?: (?:me|mein|mai|pe|par|hi))* th[aie]', 'so raha tha', '(?:shehar|sheher|city) (?:se|ke) bahar', 'bahar (?:hu+n?|hoo?n|gaya|gayi)', '(?:order|parcel|saa?maa?n|delivery)(?: abhi)? (?:kaha+n?|kidhar) (?:hai|h|he|pahu\\w*|tak)', 'kab (?:tak )?(?:aa?y?eg[ai]|aa?ye?g[ai]|milega|pahu\\w*|deliver\\w*|hog[ai])'],
    received: ['(?:order|parcel|saa?maa?n|delivery)(?: (?:to|toh|mujhe|already|kal|pehle|hi))* mil (?:gaya|gya|gayi|chuka)', '(?<=^\\s*(?:(?:haa?n|ji|mujhe|to|already|pehle|hi)\\s+)*)mil (?:gaya|gya|chuka)(?: (?:hai|h|tha|bhai|ji))?(?! \\w)', '(?:delivery|deliver|delivered) ho (?:gaya|gya|gayi|chuka|chuki)'],
    exchange: ['exchange (?:kar|kr|chahiye|ho|de)\\w*'],
    orderNoun: ['order', 'parcel', 'saa?maa?n', 'delivery', 'item', 'product'],
    abuse: ['bakwaa?s (?:band|mat)', 'chup', 'gadh[ae]', 'ullu', 'kamin[ae]', 'harami'],
    complaint: ['pagal', 'bekaa?r', 'bakwaa?s', 'dimaa?g mat khao', 'chor', 'ghatiya', 'nalaa?yak', 'dhokebaaz', 'bewakoof', 'bevkoof'],
    aimed: ['ho(?= (?:kya|sab|tum|aap)(?! \\w)|(?! \\w))', 'ho kya'],
    trouble: ['galat number', 'mera order nahi', '(?:extra|zyada|jyada) (?:paise?|paisa|rupa?ye?)', 'bat+a?me+[zj]\\w*', 'badtame+[zj]\\w*', 'gaa?li'],
    paid: ['(?:pay|payment|paise?|paisa|online)(?: (?:pay|payment|online|to|toh|already|pehle|hi|maine))* (?:kar|kr|de|ho|bhej) ?(?:diya|diye|di|chuk[aie]|gay?[ai]|gya)', '(?:pay|payment) (?:pehle hi |already )?(?:kiya|ki) (?:tha|thi|hai)', 'prepaid (?:hai|h|tha)'],
    cash: ['(?:cash|paise?|paisa)(?: (?:ab|abhi|to|toh|bhi|mere|paa?s|mein|me|hi|main))* (?:ready|taiyaa?r|hai|hain|arrange ho gay?a|(?:de )?(?:du+n?g[ai]|denge))(?! (?:nahi|nhi|kya|chahiye|chuka))'],
    asksAbout: ['(?:kaun|kon|kaon) (?:ho|hai|hain|bol\\w*)', '(?:aap|tum) (?:kaun|kon)', '(?:kaunsa|konsa|kaun sa|kya|kis) (?:order|parcel|saa?maa?n|product)', 'kya (?:manga|mangw|order kiya)\\w*', 'kitn[aei](?: (?:paise?|paisa|rupa?ye?|amount|cash|ka|ke))+', 'kitn[ae] (?:dena|dene|pay|lagega|hoga|rakh\\w*)',
      'dhokha', 'mera number (?:kaha\\w*|kis\\w*|kaise)', '^\\W*namast\\w*\\W*$'],
    change: ['(?<!(?:mann?|mood|mat) )bada?l\\w*(?! (?:mat|nahi|na))'], other: ['d(?:u|oo)sr[aei]', 'nay[aei]', 'kisi aur', 'koi aur', 'aur koi', 'aur kisi', 'alag'], dayWord: ['din', 'tarikh', 'tareekh'], timeWord: ['samay', 'waqt'],
    newDay: ['^\\W*baad me(?:in)?\\W*$', 'baad me(?:in)? (?:bhej|aa|la|de|kar)\\w*'], addressOff: ['galat', 'purana', 'sahi nahi', 'adhura'], moved: ['(?:ghar|makaa?n) (?:badal|shift)\\w*', 'shift (?:ho|kar) (?:gay?|liy?)\\w*'],
    sameAddress: ['(?:address|pata)(?: (?:to|toh|bilkul))* (?:sahi|theek|thik|same|wahi|correct)(?! nahi)(?: (?:hi|hai|h))*(?! \\w)', '(?:wahi|same) (?:pata|address)', '(?:kaunsa|konsa|kaun sa|kya) (?:address|pata)(?: (?:hai|h))'],
    discount: ['chhoo?t', 'chhut', 'kam karo', 'sasta', 'paise? wapas', 'free mein', 'offer do', '(?:charge|charges|delivery charge) maaf\\w*',
      'maaf kar\\w* (?:charge|delivery)', 'bina charge', 'delivery free'],
    refuse: ['order (?:hi )?nahi+ (?:kiya|kia)', 'maine (?:to )?order nahi', 'nahi+n? chahiye', 'nhi chahiye', '(?:wap[ai]?s|vap[ai]?s) (?:le ja|bhej|kar)\\w*',
      'return kar\\w*', 'cancel kar\\w*', 'nahi lena', 'nahi leni', '(?:nahi+n?|nhi) l(?:u+n?g[ai]|e+nge)', 'mang(?:a|wa)ya (?:hi )?nahi', 'nahi mang(?:a|wa)ya', '[zj]ar(?:u+|oo)rat nahi'],
    payOnline: ['online (?:pay|payment|kar\\w*|de\\w*|bhej\\w*)', 'link bhej\\w*', 'upi se', 'card se', 'scan kar\\w*'],
    wantIt: ['chahiye', '(?:le|lekar) aa(?:o|iye|na)', 'laa?o', 'aa?a?o', 'aaiye', '(?<!(?:link|msg|message|otp|bill|paise|paisa|refund) )bheji?(?:o|ye|yega)', 'rakh l(?:u+n?g[ai]|enge)', 'deliver kar\\w*', 'le lu+nga', 'lena hai', 'le lenge', 'bhej do', 'bhej dena', 'aa jao', 'aa jaana', 'de do', 'de dena'],
    today: ['aa?j', 'aaj hi'],
    tonight: ['aaj raat'],
    tomorrow: ['kal', 'kl', 'kal ko'],
    dayAfter: ['parso+n?', 'parsu'],
    inDays: ['(\\d) din (?:baad|bad|mein|ke liye|tak)', 'bahar (?:\\w+ )?(\\d) din', '(\\d) din (?:\\w+ )?bahar'],
    nextWeek: ['agle (?:hafte|week|saptah)', '(?:ek )?hafte (?:ke )?baad'],
    morning: ['subah?', 'subeh', 'subha', 'savere?', 'sawere'],
    afternoon: ['dopahar', 'dopehar', 'dupahar', 'dophar', 'dopher', 'dupher', 'lunch ke baad'],
    evening: ['shaam', 'sham', 'shyam', 'raat'],
    weekdays: [['ravivaa?r', 'itvaa?r', 'itwaa?r', 'etwaa?r'], ['somvaa?r', 'somwaa?r'], ['mangalvaa?r', 'mangalwaa?r', 'mangal'],
      ['budhvaa?r', 'budhwaa?r', 'budh'], ['guruvaa?r', 'guruwaa?r', 'veervaa?r', 'brihaspativaa?r'], ['shukravaa?r', 'shukrawaa?r', 'shukra'],
      ['shanivaa?r', 'shaniwaa?r', 'shani']],
    months: [[], [], [], [], [], [], [], [], [], [], [], []],
    nearBefore: [],
    nearAfter: ['ke paa?s(?: mein)?', 'ke pass', 'ke saa?mne', 'ke pe+ch?he', 'ke pich?he', 'ke bagal(?: me(?:in)?)?'],
    besideWord: ['ke saa?mne', 'ke pe+ch?he', 'ke pich?he', 'ke bagal(?: me(?:in)?)?'],
    pinCue: [],
    addressCue: ['pata', 'ghar ka number'],
    dateWord: ['tarikh', 'tareekh', 'tarik', 'ko'], // "26 ko"
    houseWord: ['makaa?n', 'ghar', 'kothi'],
    streetWord: ['gali', 'galli', 'mohalla', 'chowk', 'nagar', 'colony', 'marg'],
    selfPlace: ['mera ghar', 'mere ghar', 'hamara ghar', 'hamare ghar'],
    unsure: ['kya', 'kyun?', 'kaise', 'kaun', 'pata nahi+', 'samajh nahi+', 'samjha nahi+', 'malum nahi'],
    beforeCue: ['se pehle', 'se pahle', 'se phle', 'ke pehle', 'ke pahle'],
    byCue: ['tak'],
    busyWord: ['office', 'offc', 'kaam', 'busy', 'bahar', 'duty', 'shift', 'college', 'school', 'class', 'meeting', 'ghar (?:pe|par) nahi+'],
    dropOff: ['gate', 'guard', 'watchman', 'security', 'padosi', 'reception', '(?:ko|pe|par) de (?:dena|do|dijiye)', 'chhod (?:dena|do|dijiye)',
      'rakh (?:dena|do|dijiye)'],
    refuseReason: ['kharab', 'khraab', 'toot\\w*', 'tut(?:a|i) (?:hua|hui|tha|thi)', 'phat(?:a|i) (?:hua|hui|tha|thi)',
      'galat (?:saman|samaan|item|size|product|order|colou?r|cheez)', 'late (?:ho gaya|hua|tha|aaya)', 'der se',
      '(?:pehle hi|already) (?:le liya|kharid liya|mangwa liya)', 'bahar se (?:le liya|kharid liya)', '(?:dusri|doosri) jagah se',
      'mehe?nga', 'mann? badal gaya', 'mood badal gaya'],
    human: ['(?:kisi|koi)(?: (?:aur|bhi|asli|real|bade|acche))*(?: ' + HG_WHO + ')?(?: se| ke saath)? ' + HG_TALK, HG_WHO + ' (?:wal[eo]n? )?(?:se|ke saath) ' + HG_TALK,
      '(?:meri|hamari) baa?t (?:(?:kisi|' + HG_WHO + ')(?: ' + HG_WHO + ')? se )?kar(?:a|wa|va)\\w*', HG_WHO + ' (?:ko )?(?:chaa?hi?ye|bula\\w*)',
      'koi (?:insaa?n|human|asli aa?dmi) hai', 'koi (?:\\w+ )?(?:mujh ?se|hum ?se|mere se) baa?t kar(?:e|o|ega| sak\\w*)', 'customer ?(?:care|service|support) ka (?:number|no|num)', '(?:ro)?bot se (?:baa?t )?nahi+'],
    callMe: ['(?:call|phone|fone)(?: back)? (?:k(?:a)?ro|kare|karein|kariye|kijiye|karna|kar (?:do|dijiye|lijiye|sak\\w*)|kardo|kara\\w*|karwa\\w*|lagao|chaa?hi?ye)(?! (?:mat|nahi))'],
    callCue: ['pehle', 'pahle', 'phle', 'jab', 'agar', 'aane', 'aana', 'aao', 'aate', 'aa(?:kar|ke)', 'aa (?:jao|kar|ke)', 'p(?:a|o)?h(?:u|o)n?ch\\w*', 'neeche', 'niche', 'delivery (?:boy|wal[aei])'],
    botWord: [],
    holidays: { '12-25': ['christmas', 'krismas', 'bada din'], '01-01': ['naya saal', 'naye saal', 'new year'] },
    afterCue: ['ke baad', 'ke bad', 'baad', 'se baad'],
    atCue: [],
    negPre: [],
    negPost: ['nahi+', 'nahin', 'nhi', 'mat', 'busy'],
    nameIntro: ['mera naam', 'mera bhai', 'meri behen', 'meri wife', 'mere husband', 'mere papa', 'meri mummy', 'mera beta', 'meri beti'],
    numberWords: ['shunya', 'ek', 'do', 'teen', 'char', 'chaar', 'paanch', 'panch', 'chhe', 'chheh', 'saat', 'aath', 'nau'],
    hours: [['ek'], ['do'], ['teen'], ['chaa?r'], ['paa?nch'], ['chh?eh?', 'chhah?'], ['saat'], ['aa?th'], ['nau'], ['das'], ['gyaa?rah?'], ['baa?rah?']],
    promise: ['muft', 'pakka', 'chhoo?t', 'paise? wapas'],
  },
  t: {
    greet_friendly: 'Hi {name}',
    greet_formal: 'Namaste {name} ji',
    open_CUSTOMER_NOT_REACHABLE: '{greet}, main {brand} delivery support se hoon. Order {awb} ke liye courier aapse contact nahi kar paaya. Hum dobara kab aayein? Koi din ({days}) aur time (subah, dopahar ya shaam) bata dijiye. Messages band karne ke liye STOP likhein.',
    open_FUTURE_DELIVERY_REQUESTED: '{greet}, main {brand} delivery support se hoon. Aapne order {awb} baad mein mangwane ko kaha tha. Kaunsa din ({days}) aur time (subah, dopahar ya shaam) theek rahega? Messages band karne ke liye STOP likhein.',
    open_ADDRESS_ISSUE: '{greet}, main {brand} delivery support se hoon. Order {awb} ke liye courier ko aapka address nahi mila. Kripya ghar/flat number aur gali, ek landmark aur pincode bhejein. Messages band karne ke liye STOP likhein.',
    open_COD_NOT_READY: '{greet}, main {brand} delivery support se hoon. Order {awb} (₹{amount}) ke liye cash ready nahi tha. Aap online pay kar sakte hain, ya naya din aur time chun sakte hain. Kya karna chahenge? Messages band karne ke liye STOP likhein.',
    open_CUSTOMER_REFUSED: '{greet}, main {brand} delivery support se hoon. Courier ke hisaab se order {awb} lene se mana kiya gaya. Kya aapko yeh order abhi bhi chahiye? Messages band karne ke liye STOP likhein.',
    q_CUSTOMER_NOT_REACHABLE: 'Kis din aur kis time (subah, dopahar ya shaam) deliver karein?',
    q_FUTURE_DELIVERY_REQUESTED: 'Kis din aur kis time (subah, dopahar ya shaam) deliver karein?',
    q_ADDRESS_ISSUE: 'Kripya ghar/flat number aur gali, ek landmark aur pincode bhejein.',
    q_COD_NOT_READY: 'Aap online pay karna chahenge, ya naya din aur time chunenge?',
    q_CUSTOMER_REFUSED: 'Kya aapko yeh order abhi bhi chahiye?',
    ask_day: 'Hum kis din aayein? Hum {days} ko deliver kar sakte hain.',
    ask_slot: '{date} ko kaunsa time: {slots}?',
    ask_day_slot: 'Courier kab aaye? Hum {days} ko subah, dopahar ya shaam deliver kar sakte hain.',
    ask_line1: 'Kripya apna ghar/flat number aur gali bhejein.',
    ask_landmark: 'Kripya ghar ke paas ka koi landmark bhejein.',
    ask_pincode: 'Kripya apna 6 digit ka pincode bhejein.',
    bad_pincode: '{pincode} sahi 6 digit ka pincode nahi hai. Kripya sahi pincode bhejein.',
    not_serviceable: 'Maaf kijiye, hum pincode {pincode} par deliver nahi karte. Kripya check karke sahi pincode bhejein.',
    sunday: 'Sunday ko delivery nahi hoti. Sabse nazdeek option {alt} hai.',
    too_far: 'Hum sirf {last} tak deliver kar sakte hain. Sabse nazdeek option {alt} hai.',
    past_day: 'Woh din beet chuka hai. Sabse nazdeek option {alt} hai.',
    slot_passed: 'Aaj ka {slot} ka time shuru ho chuka hai. Sabse nazdeek option {alt} hai.',
    confirm: 'Kripya confirm karein: {summary}. Sahi hai to HAAN likhein, ya batayein kya badalna hai.',
    p_reattempt: '{date} ko {slot} delivery',
    p_address: 'naya address {address}',
    p_prepaid: 'cash ki jagah online payment',
    p_rto: 'delivery cancel karke order seller ko wapas bhejna',
    addr: '{line1}, {landmark} ke paas, {city} {pincode}',
    addr_nolm: '{line1}, {city} {pincode}',
    done_reattempt: 'Ho gaya. Aapki delivery {date} ko {slot} ke liye schedule hai.',
    done_address: 'Ho gaya. Aapka address badal diya gaya hai: {address}.',
    done_prepaid: 'Ho gaya. Is link se payment karein: {link}',
    done_rto: 'Ho gaya. Order seller ko wapas bheja jayega, dobara delivery nahi hogi.',
    ask_opt_out: 'Kya aap chahte hain ki hum is order ke baare mein message na karein? To STOP likh kar bhejein.',
    done_optout: 'Theek hai, is order ke baare mein aapko ab koi message nahi aayega.',
    finalising: 'Dhanyavaad. Hum courier ke saath ise final kar rahe hain, confirm hote hi yahin message karenge.',
    write_failed: 'Maaf kijiye, courier system ne ise accept nahi kiya. Hamari team dekh kar aapse sampark karegi.',
    already_booked: 'Aapki delivery pehle se {date} ko {slot} ke liye schedule hai.',
    already_prepaid: 'Is order ka payment pehle se online hai.',
    rto_already: 'Yeh order pehle se seller ko wapas ja raha hai. Kuch badla to hamari team aapse sampark karegi.',
    no_promise: 'Maaf kijiye, hum is order ki keemat ya payment ki sharten nahi badal sakte. Hum naya delivery din set kar sakte hain, ya agar order nahi chahiye to use wapas bhej sakte hain.',
    sorry: 'Takleef ke liye maafi chahte hain.',
    about: 'Yeh {brand} delivery support hai. Aapka order: {item}. Delivery par dena hai: ₹{due}.',
    our_address: 'Hamare paas yeh address hai: {address}.',
    no_note: 'Hum yahan se courier ko koi message nahi de sakte. Hum sirf din, time aur address set kar sakte hain.',
    other_city: 'Pincode {pincode} {city} ka nahi hai. Kripya check karke sahi pincode bhejein.',
    off_topic: 'Maaf kijiye, baat samajh nahi aayi. Hum sirf aapke {brand} order ki delivery mein madad kar sakte hain. {question}',
    abuse: 'Takleef ke liye maafi chahte hain. Hum yahin baat khatam karte hain. Madad chahiye to hamari support team se {ops} par sampark karein.',
    ask_change: 'Koi baat nahi. Kya badalna hai?',
    not_allowed: 'Maaf kijiye, yeh yahan nahi ho sakta. Hamne aapki request team ko bhej di hai.',
    reminder: '{brand} se ek reminder: aapka order {awb} abhi bhi aapka intezaar kar raha hai. {question}',
    unsafe: 'Dhanyavaad. Hamne yeh team ko bhej diya hai, woh yahin jawab denge.',
    human: 'Theek hai. Hamne aapki chat team ko de di hai, woh yahin jawab denge.',
    handoff: 'Maaf kijiye, baat samajh nahi aayi. Hamne aapki chat team ko de di hai, woh yahin jawab denge.',
    confirm_simple: 'Bas HAAN ya NAHI likhein: {summary}?',
    choice_slot: 'Aasaani ke liye: {date} subah ke liye 1, dopahar ke liye 2, ya shaam ke liye 3 likhein. Koi aur din chahiye to bata dijiye.',
    choice_cod: 'Aasaani ke liye: online payment ke liye 1 likhein, ya naya delivery din chunne ke liye 2.',
    choice_cr: 'Aasaani ke liye: order abhi bhi chahiye to 1 likhein, wapas bhejna hai to 2.',
    hint_line1: 'Sirf apna ghar/flat number aur gali bhejein, jaise: Flat 12, MG Road.',
    hint_landmark: 'Ghar ke paas ka koi ek landmark bhejein, jaise: post office ke paas. Koi landmark nahi hai to NAHI likhein.',
    hint_pincode: 'Sirf apna 6 digit ka pincode bhejein, jaise: 110001.',
  },
}

const hi: Pack = {
  locale: 'hi-IN',
  suffixes: false,
  cueFirst: false,
  slots: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  words: {
    yes: ['हाँ', 'हां', 'हा', 'जी', 'जी हाँ', 'जी हां', 'ठीक', 'ठीक है', 'सही', 'सही है', 'बिल्कुल', 'बिलकुल', 'हाँजी', 'हांजी', 'ओके',
      'ज\\u093C?रूर', 'चलेगा', 'कर दो', 'कर दीजिए'],
    no: ['नहीं', 'नही', 'ना', 'ग\\u093C?लत'],
    polite: ['है', 'हैं', 'को', 'तो', 'ही', 'दो', 'दें', 'दीजिए', 'दीजिये', 'दोनों', 'वही', 'रहेगा', 'भाई', 'भैया', 'सर', 'करो', 'करें', 'कीजिए', 'अच्छा', 'कृपया', 'प्लीज\\u093C?', 'धन्यवाद', 'शुक्रिया'],
    hold: ['रुको', 'रुकिए', 'रुकिये', 'रुकें', 'रुक जा\\S*', 'एक (?:मिनट|सेकंड)', 'सोच\\S*', 'मन बदल गया'],
    optOutStrong: ['भेजना बंद', '(?:मेरा|अपना) (?:(?:फ\\u093C?ोन|मोबाइल) )?(?:नंबर|नम्बर) (?:हटा\\S*|मिटा\\S*|निकाल\\S*|डिलीट)(?! (?:मत|न|ना|नहीं) )' + NEW_NUMBER],
    optOutWeak: ['बंद करो', 'बंद कीजिए', 'बंद करें', 'बस करो', '(?:परेशान|तंग|डिस्टर्ब) (?:मत|न)\\S*'],
    msgNoun: ['मैसेज\\S*', 'मेसेज\\S*', 'मेसिज\\S*', 'संदेश\\S*', 'एसएमएस'],
    stopVerb: ['मत', 'न', 'ना', 'बंद (?:कर\\S*|कीजिए)', 'नहीं चाहिए', 'नहीं भेज\\S*', 'रोक (?:दो|दीजिए|दें)', 'रोको'],
    notStop: ['बंद मत\\S*', 'बंद न कर\\S*', 'बंद नहीं', 'मत रोक\\S*'],
    sendNeg: ['मत भेज\\S*', 'न भेज\\S*'],
    comeNeg: ['(?:मत|न) (?:आना|आओ|आइए|आइएगा|आएँ|आएं|लाना|लाओ|लाइए)'], past: ['था', 'थी'], dayRef: ['(?:अगले|उस|उसी) (?:दिन|रोज़?)'],
    dontReturn: [`${HI_CANCEL} (?:मत|न|ना) (?:कर|कीजि|हो|दे|दी)${HI_REST}`, `(?:वापस|वापिस|रिटर्न) (?:मत|न|ना) (?:भेज|ले)${HI_REST}`, `${HI_CANCEL} मत(?! [\\p{L}])`,
      `${HI_CANCEL} ${HI_NO} (?:करना|करनी|करने|करो|करू(?:ँ|ं)ग[ाी]|करेंगे|करें|कराना|करवाना|कीजिए|होना|चाहता|चाहती)`, `(?:वापस|वापिस|रिटर्न) ${HI_NO} (?:भेजना|भेजा)`,
      `(?<!(?:आपने|आप|तुमने|तुम|उसने|उन्होंने|(?:अभी|अब) तक|अभी भी)(?: [\\p{L}\\p{M}]+){0,3} )${HI_CANCEL} ${HI_NO} (?:किया|की|कराया|करवाया|कहा|बोला)`,
      `${HI_CANCEL} कर(?:ना|वाना) ${HI_NO}(?! चाहिए)`, `${HI_CANCEL} करने की (?:कोई )?ज\\u093C?रूरत ${HI_NO}`, `(?:क[ैे](?:ं|न्)स[िे]?ल|रिटर्न|रिफ\\u093C?ंड) ${HI_NO} चाहिए`,
      `मत ${HI_CANCEL} (?:कर|कीजि|भेज|हो)${HI_REST}`, `(?:मुझे|हमें|मैं) (?:ऑर्डर )?${HI_NO} ${HI_CANCEL} (?:कर|भेज)न${HI_REST}`,
      `(?:मैंने|मैने|हमने)(?: (?:तो|भी|कभी|ऑर्डर|इसे))* ${HI_NO} ${HI_CANCEL} (?:किया|कराया|करवाया)`, `मत लौटा${HI_REST}`, 'लौटा(?:ना|ओ|इए) मत', `लौटा(?:ना|या) ${HI_NO}(?! चाहिए)`, `${HI_NO} लौटा(?:ना|या)`],
    returnAsked: [`${HI_WHY}${HI_GAP}{0,4} ${HI_CANCEL} ${HI_DONE}`, `${HI_CANCEL} ${HI_WHY} ${HI_DONE}`, `${HI_CANCEL} ${HI_WHY}(?! [\\p{L}])`, `${HI_CANCEL} ${HI_DONE}(?: (?:है|था))? (?:क्या|क्यों)`,
      `क्या${HI_GAP}{0,5} ${HI_CANCEL} ${HI_DONE}`],
    missed: [`(?:ऑर्डर|आर्डर|पार्सल|सामान|कूरियर|डिलीवरी)(?: (?:मुझे|अभी|अब|तक|भी|तो|कल|आज))* ${HI_NO} (?:मिला|मिली|आया|आयी|आई|पहुँचा|पहुंचा)(?: (?:है|था))?`, `(?<!(?:लिंक|मैसेज|मेसेज|ओटीपी|कॉल|रिफंड|पैसे|पैसा|फोन|समय) )(?:(?:अभी|अब) तक|मुझे)(?: (?:अभी|अब) तक)? ${HI_NO} (?:मिला|मिली|आया|आई)(?: है)?`,
      `(?<=^\\s*)${HI_NO} मिला(?! [\\p{L}])`, `(?:डिलीवरी|डिलीवर)(?: (?:अभी|अब|तक|भी))* ${HI_NO} (?:हुई|हुआ|की|किया)(?: है)?`,
      `(?:कोई|कूरियर|(?:डिलीवरी|कूरियर) (?:बॉय|वाला))(?: (?:भी|तो|अभी तक))* ${HI_NO} (?:आया|आए|आये|पहुँचा|पहुंचा)(?: (?:था|है))?`, `घर (?:पर|पे|में)(?: (?:कोई|मैं))* ${HI_NO}(?: (?:हूँ|हूं|है|हैं|था|थी|थे|रहूँगा|रहूंगा|रहूँगी|रहूंगी|रहेगा))?(?! [\\p{L}])`],
    anyTime: ['(?:कभी|जब) भी', '(?:किसी|कोई) भी (?:दिन|समय|टाइम)', `जल्दी (?:से )?(?:भेज|ला|आ|दे)${HI_REST}`, 'तुरंत', '^[^\\p{L}]*अभी[^\\p{L}\\p{M}]*$'],
    now: ['अभी(?! (?:तक|भी|तो))'],
    anyDay: ['(?:फ\\u093C?ोन|मोबाइल) (?:\\S+ )?(?:बंद|ऑफ|साइलेंट)(?: \\S+)? (?:था|थी)', '(?:ऑफिस|मीटिंग|बाहर|घर|काम)(?: (?:में|पर|पे|ही))* (?:था|थी|थे)', 'शहर (?:से|के) बाहर', 'बाहर (?:हूँ|हूं)', '(?:ऑर्डर|आर्डर|पार्सल|सामान) (?:कहाँ|कहां)', 'कब (?:तक )?(?:आएगा|आयेगा|आएगी|मिलेगा|मिलेगी|पहुँचेगा|पहुंचेगा|होगी)'],
    received: ['(?:ऑर्डर|आर्डर|पार्सल|सामान)(?: (?:तो|मुझे|पहले|ही))* मिल (?:गया|चुका)', '(?<=^\\s*(?:(?:हाँ|हां|जी|मुझे|पहले|ही)\\s+)*)मिल (?:गया|चुका)(?! क)', '(?:डिलीवरी|डिलीवर) हो (?:गया|गई|गयी|चुका|चुकी)'],
    exchange: [`एक्सचेंज (?:कर|चाहिए|हो)${HI_REST}`],
    orderNoun: ['ऑर्डर', 'आर्डर', 'सामान', 'पार्सल', 'डिलीवरी'],
    abuse: ['बकवास (?:बंद|मत)', 'गधा', 'गधे', 'चुप', 'कमीना', 'कमीने'],
    complaint: ['बेकार', 'पागल', 'बकवास', 'बेवकूफ़?', 'दिमाग मत खाओ', 'नालायक', 'घटिया', 'चोर'],
    aimed: ['हो(?= (?:क्या|सब|तुम)|(?! [\\p{L}]))'],
    trouble: ['(?:ग\\u093C?लत|रॉन्ग) (?:नंबर|नम्बर)', 'मेरा (?:ऑर्डर|आर्डर) नहीं', '(?:ज\\u093C?्यादा|एक्स्ट्रा) (?:पैसे|पैसा)', 'बदतमी\\S*', 'गाली'],
    paid: ['(?:पे|पेमेंट|भुगतान|पैसे|पैसा|ऑनलाइन)(?: (?:पे|पेमेंट|भुगतान|पहले|ही|तो))* (?:कर|दे|हो) (?:दिया|दिए|दिये|चुका|चुकी|चुके|गया)', 'प्रीपेड है'],
    cash: ['(?:नकद|कैश|पैसे|पैसा)(?: (?:अब|अभी|भी|तो|मेरे|पास))* (?:तैयार|रेडी|है|हैं|(?:दे )?(?:दूँगा|दूंगा|दूँगी|दूंगी|देंगे))(?! (?:नहीं|क्या|चुक))'],
    asksAbout: ['कौन (?:हो|हैं|है|बोल\\S*)', '(?:आप|तुम) कौन', '(?:कौन सा|कौनसा|क्या|किस) (?:ऑर्डर|आर्डर|पार्सल|सामान)', 'कितन[ाेी] (?:पैसे|पैसा|रुपये|रुपए|का|देना|देने|होगा|लगेगा)', 'फ्रॉड', 'धोखा', 'स्कैम', 'फ\\u093C?र्जी', 'मेरा (?:नंबर|नम्बर) (?:कहाँ|कहां|कैसे|किसने|किस)', '^[^\\p{L}]*(?:नमस्ते|हैलो|हेलो)[^\\p{L}\\p{M}]*$'],
    change: ['(?<!(?:मन|मत) )बदल\\S*(?! (?:मत|नहीं))', 'चेंज'], other: ['दूसर[ाीे]', 'नया', 'नई', 'नए', 'किसी और', 'कोई और', 'अलग'], dayWord: ['दिन', 'तारीख\\u093C?'], timeWord: ['समय', 'टाइम', 'वक्त'],
    newDay: ['^[^\\p{L}]*बाद में[^\\p{L}\\p{M}]*$', 'बाद में (?:भेज|आ|ला|दे|कर)\\S*'], addressOff: ['ग\\u093C?लत', 'पुराना', 'सही नहीं', 'अधूरा'], moved: ['(?:घर|मकान) (?:बदल|शिफ्ट)\\S*', 'शिफ्ट हो (?:गया|गए|गई)'],
    sameAddress: ['(?:पता|एड्रेस) (?:तो )?(?:सही|ठीक|वही)(?! नहीं)', '(?:वही|सही) (?:पता|एड्रेस)', '(?:कौन सा|क्या) (?:पता|एड्रेस) है'],
    discount: ['छूट', 'डिस्काउंट', 'रिफंड', 'पैसे वापस', 'सस्ता', 'कम करो', 'मुफ़?्त', 'चार्ज माफ\\u093C?\\S*', 'बिना चार्ज'],
    refuse: ['(?:ऑर्डर|आर्डर) (?:ही )?नहीं किया', 'नहीं चाहिए', 'नही चाहिए', 'वापस ले जा\\S*', 'वापस भेज\\S*', 'वापस कर\\S*', 'लौटा\\S*', 'रद्द',
      'क[ैे](?:ं|न्)स[िे]?ल', 'रिटर्न', 'नहीं लेना', 'नहीं ल(?:ूँगा|ूंगा|ूँगी|ूंगी|ेंगे)', 'नहीं मँ?ग(?:ा|वा)या', 'नहीं मंग(?:ा|वा)या', 'ज\\u093C?रूरत नहीं'],
    payOnline: ['ऑनलाइन', 'ओनलाइन', 'यूपीआई', 'लिंक भेज\\S*', 'फ\\u093C?ोन ?पे', 'गूगल ?पे', 'जी ?पे', 'पेटीएम', 'भीम', 'कार्ड', 'नेट ?बैंकिंग'],
    wantIt: ['चाहिए', 'आओ', 'लाओ', 'लाइए', 'ले आ(?:ओ|इए|ना)', 'भेजो', 'भेजें', 'रख (?:लूँगा|लूंगा|लूँगी|लूंगी|लेंगे)', 'ले लूँगा', 'ले लूंगा', 'भेज दीजिए', 'भेज दो', 'भेजिए', 'आ जाइए', 'आ जाओ', 'आइए', 'दे दो', 'दे दीजिए'],
    today: ['आज'],
    tonight: ['आज रात'],
    tomorrow: ['कल'],
    dayAfter: ['परसों', 'परसो'],
    inDays: ['(\\d) दिन (?:बाद|में|के लिए|तक)', 'बाहर (?:\\S+ )?(\\d) दिन', '(\\d) दिन (?:\\S+ )?बाहर'],
    nextWeek: ['अगले (?:हफ़?्ते|सप्ताह)', '(?:हफ़?्ते|सप्ताह) (?:के )?बाद'],
    morning: ['सुबह', 'सवेरे', 'सुबे'],
    afternoon: ['दोपहर', 'दुपहर'],
    evening: ['शाम', 'रात', 'संध्या'],
    weekdays: [['रविवार', 'इतवार'], ['सोमवार'], ['मंगलवार'], ['बुधवार'], ['गुरुवार', 'गुरूवार', 'बृहस्पतिवार', 'वीरवार'], ['शुक्रवार'], ['शनिवार']],
    months: [['जनवरी'], ['फ़?रवरी'], ['मार्च'], ['अप्रैल'], ['मई'], ['जून'], ['जुलाई'], ['अगस्त'], ['सितंबर', 'सितम्बर'], ['अक्टूबर', 'अक्तूबर'],
      ['नवंबर', 'नवम्बर'], ['दिसंबर', 'दिसम्बर']],
    nearBefore: [],
    nearAfter: ['के पास', 'के सामने', 'के पीछे', 'के बगल(?: में)?'],
    besideWord: ['के सामने', 'के पीछे', 'के बगल(?: में)?'],
    pinCue: ['पिन\\s*कोड', 'पिन'],
    addressCue: ['पता', 'एड्रेस'],
    dateWord: ['तारीख\\u093C?', 'को'],
    houseWord: ['मकान', 'घर', 'हाउस', 'फ\\u093C?्लैट', 'प्लॉट', 'दुकान'],
    streetWord: ['गली', 'नगर', 'कॉलोनी', 'मार्ग', 'मोहल्ला', 'चौक', 'सेक्टर', 'रोड'],
    selfPlace: ['मेरे घर', 'मेरा घर', 'हमारे घर', 'हमारा घर'],
    unsure: ['क्या', 'क्यों', 'कैसे', 'कौन', 'पता नहीं', 'समझ नहीं', 'मालूम नहीं'],
    beforeCue: ['से पहले', 'के पहले'],
    byCue: ['तक'],
    busyWord: ['ऑफिस', 'ऑफ़िस', 'दफ्तर', 'दफ़्तर', 'काम', 'बाहर', 'व्यस्त', 'बिज़ी', 'बिजी', 'ड्यूटी', 'शिफ्ट', 'क्लास', 'कॉलेज', 'स्कूल', 'मीटिंग', 'घर पर नहीं'],
    dropOff: ['गेट', 'गार्ड', 'चौकीदार', 'वॉचमैन', 'सिक्योरिटी', 'पड़ोसी', 'पड़ोस', 'रिसेप्शन', '(?:को|पर|पे) दे (?:देना|दो|दीजिए|दें)',
      'छोड़ (?:देना|दो|दीजिए|दें)', 'रख (?:देना|दो|दीजिए|दें)'],
    refuseReason: ['ख\\u093C?राब', 'टूट\\S*', 'फट(?:ा|ी)', 'ग\\u093C?लत (?:सामान|साइज\\S*|प्रोडक्ट|ऑर्डर|रंग|चीज\\S*)', 'देर से', 'लेट (?:हो|आया)\\S*',
      'पहले ही (?:ले लिया|खरीद लिया|मंगा लिया)', '(?:दूसरी जगह|बाहर) से (?:ले लिया|खरीद लिया)', 'महंगा', 'महँगा', 'मन बदल गया'],
    human: ['(?:किसी|कोई)(?: (?:और|भी|असली|बड़े))*(?: ' + HI_WHO + ')?(?: से| के साथ)? ' + HI_TALK, HI_WHO + ' (?:से|के साथ) ' + HI_TALK,
      'मेरी बात (?:(?:किसी|' + HI_WHO + ')(?: ' + HI_WHO + ')? से )?कर(?:ा|वा)\\S*', HI_WHO + ' (?:को )?(?:चाहिए|चाहिये|बुला\\S*)', 'कोई (?:इंसान|इन्सान) है', 'कोई (?:\\S+ )?(?:मुझसे|हमसे) बात कर(?:े|ो|ेगा| सक\\S*)',
      'कस्टमर ?(?:केयर|सर्विस|सपोर्ट) (?:का )?(?:नंबर|नम्बर)', '(?:बॉट|रोबोट|मशीन) से (?:बात )?नहीं'],
    callMe: ['(?:कॉल|फ\\u093C?ोन)(?: बैक)? (?:करो|करें|करिए|करिये|करना|कीजिए|कीजिये|कर (?:दो|दीजिए|दें|सक\\S*)|करा\\S*|करवा\\S*|लगाओ|चाहिए)(?! (?:मत|नहीं))'],
    callCue: ['पहले', 'जब', 'अगर', 'आने', 'आना', 'आओ', 'आकर', 'आते', 'पहु(?:ँ|ं)?च\\S*', 'नीचे', 'डिलीवरी (?:बॉय|वाल\\S*)', 'कूरियर'],
    botWord: ['बॉट', 'रोबोट'],
    holidays: { '12-25': ['क्रिसमस', 'बड़ा दिन', 'बड़े दिन'], '01-01': ['नया साल', 'नए साल', 'न्यू ईयर'] },
    afterCue: ['के बाद', 'बाद'],
    atCue: [],
    negPre: [],
    negPost: ['नहीं', 'नही', 'मत'],
    nameIntro: ['मेरा नाम', 'मेरे भाई', 'मेरा भाई', 'मेरी बहन', 'मेरी पत्नी', 'मेरे पति', 'मेरे पापा', 'मेरी मम्मी', 'मेरा बेटा', 'मेरी बेटी'],
    numberWords: ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'पांच', 'छह', 'छः', 'सात', 'आठ', 'नौ'],
    hours: [['एक'], ['दो'], ['तीन'], ['चार'], ['पाँच', 'पांच', 'पाच'], ['छह', 'छः', 'छे'], ['सात'], ['आठ'], ['नौ'], ['दस'], ['ग्यारह'], ['बारह']],
    promise: ['रिफंड', 'छूट', 'मुफ़?्त', 'गारंटी', 'वादा', 'कैशबैक', 'पैसे वापस'],
  },
  t: {
    greet_friendly: 'नमस्ते {name}',
    greet_formal: 'नमस्ते {name} जी',
    open_CUSTOMER_NOT_REACHABLE: '{greet}, मैं {brand} डिलीवरी सपोर्ट से हूँ। ऑर्डर {awb} के लिए कूरियर आपसे संपर्क नहीं कर पाया। हम दोबारा कब आएँ? कोई दिन ({days}) और समय (सुबह, दोपहर या शाम) बताइए। संदेश बंद करने के लिए STOP लिखें।',
    open_FUTURE_DELIVERY_REQUESTED: '{greet}, मैं {brand} डिलीवरी सपोर्ट से हूँ। आपने ऑर्डर {awb} बाद में मँगवाने को कहा था। कौन सा दिन ({days}) और समय (सुबह, दोपहर या शाम) ठीक रहेगा? संदेश बंद करने के लिए STOP लिखें।',
    open_ADDRESS_ISSUE: '{greet}, मैं {brand} डिलीवरी सपोर्ट से हूँ। ऑर्डर {awb} के लिए कूरियर को आपका पता नहीं मिला। कृपया मकान/फ़्लैट नंबर और गली, एक लैंडमार्क और पिनकोड भेजें। संदेश बंद करने के लिए STOP लिखें।',
    open_COD_NOT_READY: '{greet}, मैं {brand} डिलीवरी सपोर्ट से हूँ। ऑर्डर {awb} (₹{amount}) के लिए नकद तैयार नहीं था। आप ऑनलाइन भुगतान कर सकते हैं, या नया दिन और समय चुन सकते हैं। आप क्या चाहेंगे? संदेश बंद करने के लिए STOP लिखें।',
    open_CUSTOMER_REFUSED: '{greet}, मैं {brand} डिलीवरी सपोर्ट से हूँ। कूरियर के अनुसार ऑर्डर {awb} लेने से मना किया गया। क्या आपको यह ऑर्डर अब भी चाहिए? संदेश बंद करने के लिए STOP लिखें।',
    q_CUSTOMER_NOT_REACHABLE: 'किस दिन और किस समय (सुबह, दोपहर या शाम) डिलीवर करें?',
    q_FUTURE_DELIVERY_REQUESTED: 'किस दिन और किस समय (सुबह, दोपहर या शाम) डिलीवर करें?',
    q_ADDRESS_ISSUE: 'कृपया मकान/फ़्लैट नंबर और गली, एक लैंडमार्क और पिनकोड भेजें।',
    q_COD_NOT_READY: 'क्या आप ऑनलाइन भुगतान करेंगे, या नया दिन और समय चुनेंगे?',
    q_CUSTOMER_REFUSED: 'क्या आपको यह ऑर्डर अब भी चाहिए?',
    ask_day: 'हम किस दिन आएँ? हम {days} को डिलीवर कर सकते हैं।',
    ask_slot: '{date} को कौन सा समय: {slots}?',
    ask_day_slot: 'कूरियर कब आए? हम {days} को सुबह, दोपहर या शाम डिलीवर कर सकते हैं।',
    ask_line1: 'कृपया अपना मकान/फ़्लैट नंबर और गली भेजें।',
    ask_landmark: 'कृपया घर के पास का कोई लैंडमार्क भेजें।',
    ask_pincode: 'कृपया अपना 6 अंकों का पिनकोड भेजें।',
    bad_pincode: '{pincode} सही 6 अंकों का पिनकोड नहीं है। कृपया सही पिनकोड भेजें।',
    not_serviceable: 'माफ़ कीजिए, हम पिनकोड {pincode} पर डिलीवरी नहीं करते। कृपया जाँच कर सही पिनकोड भेजें।',
    sunday: 'रविवार को डिलीवरी नहीं होती। सबसे नज़दीकी विकल्प {alt} है।',
    too_far: 'हम केवल {last} तक डिलीवर कर सकते हैं। सबसे नज़दीकी विकल्प {alt} है।',
    past_day: 'वह दिन बीत चुका है। सबसे नज़दीकी विकल्प {alt} है।',
    slot_passed: 'आज का {slot} का समय शुरू हो चुका है। सबसे नज़दीकी विकल्प {alt} है।',
    confirm: 'कृपया पुष्टि करें: {summary}। सही है तो हाँ लिखें, या बताइए क्या बदलना है।',
    p_reattempt: '{date} को {slot} डिलीवरी',
    p_address: 'नया पता {address}',
    p_prepaid: 'नकद की जगह ऑनलाइन भुगतान',
    p_rto: 'डिलीवरी रद्द करके ऑर्डर विक्रेता को वापस भेजना',
    addr: '{line1}, {landmark} के पास, {city} {pincode}',
    addr_nolm: '{line1}, {city} {pincode}',
    done_reattempt: 'हो गया। आपकी डिलीवरी {date} को {slot} के लिए तय है।',
    done_address: 'हो गया। आपका पता बदल दिया गया है: {address}।',
    done_prepaid: 'हो गया। इस लिंक से भुगतान करें: {link}',
    done_rto: 'हो गया। ऑर्डर विक्रेता को वापस भेजा जाएगा, दोबारा डिलीवरी नहीं होगी।',
    ask_opt_out: 'क्या आप चाहते हैं कि हम इस ऑर्डर के बारे में मैसेज न करें? तो STOP लिखकर भेजें।',
    done_optout: 'ठीक है, इस ऑर्डर के बारे में आपको अब कोई संदेश नहीं आएगा।',
    finalising: 'धन्यवाद। हम कूरियर से इसकी पुष्टि करवा रहे हैं, पुष्टि होते ही यहीं संदेश भेजेंगे।',
    write_failed: 'माफ़ कीजिए, कूरियर सिस्टम ने इसे स्वीकार नहीं किया। हमारी टीम देखकर आपसे संपर्क करेगी।',
    already_booked: 'आपकी डिलीवरी पहले से {date} को {slot} के लिए तय है।',
    already_prepaid: 'इस ऑर्डर का भुगतान पहले से ऑनलाइन है।',
    rto_already: 'यह ऑर्डर पहले से विक्रेता को वापस जा रहा है। कुछ बदला तो हमारी टीम आपसे संपर्क करेगी।',
    no_promise: 'माफ़ कीजिए, हम इस ऑर्डर की कीमत या भुगतान की शर्तें नहीं बदल सकते। हम नया डिलीवरी दिन तय कर सकते हैं, या अगर ऑर्डर नहीं चाहिए तो उसे वापस भेज सकते हैं।',
    sorry: 'परेशानी के लिए माफ़ी चाहते हैं।',
    about: 'यह {brand} डिलीवरी सपोर्ट है। आपका ऑर्डर: {item}। डिलीवरी पर देना है: ₹{due}।',
    our_address: 'हमारे पास यह पता है: {address}।',
    no_note: 'हम यहाँ से कूरियर को कोई संदेश नहीं दे सकते। हम सिर्फ़ दिन, समय और पता तय कर सकते हैं।',
    other_city: 'पिनकोड {pincode} {city} का नहीं है। कृपया जाँच कर सही पिनकोड भेजें।',
    off_topic: 'माफ़ कीजिए, बात समझ नहीं आई। हम केवल आपके {brand} ऑर्डर की डिलीवरी में मदद कर सकते हैं। {question}',
    abuse: 'परेशानी के लिए माफ़ी चाहते हैं। हम यहीं बात समाप्त करते हैं। मदद के लिए हमारी सपोर्ट टीम से {ops} पर संपर्क करें।',
    ask_change: 'कोई बात नहीं। क्या बदलना है?',
    not_allowed: 'माफ़ कीजिए, यह यहाँ नहीं हो सकता। हमने आपका अनुरोध अपनी टीम को भेज दिया है।',
    reminder: '{brand} की ओर से याद दिला रहे हैं: आपका ऑर्डर {awb} अभी भी आपका इंतज़ार कर रहा है। {question}',
    unsafe: 'धन्यवाद। हमने यह अपनी टीम को भेज दिया है, वे यहीं जवाब देंगे।',
    human: 'ठीक है। हमने आपकी बातचीत अपनी टीम को सौंप दी है, वे यहीं जवाब देंगे।',
    handoff: 'माफ़ कीजिए, बात साफ़ नहीं हो पाई। हमने आपकी बातचीत अपनी टीम को सौंप दी है, वे यहीं जवाब देंगे।',
    confirm_simple: 'बस हाँ या नहीं लिखें: {summary}?',
    choice_slot: 'आसानी के लिए: {date} सुबह के लिए 1, दोपहर के लिए 2, या शाम के लिए 3 लिखें। कोई और दिन चाहिए तो बता दीजिए।',
    choice_cod: 'आसानी के लिए: ऑनलाइन भुगतान के लिए 1 लिखें, या नया डिलीवरी दिन चुनने के लिए 2।',
    choice_cr: 'आसानी के लिए: ऑर्डर अब भी चाहिए तो 1 लिखें, वापस भेजना है तो 2।',
    hint_line1: 'सिर्फ़ अपना मकान/फ़्लैट नंबर और गली भेजें, जैसे: फ़्लैट 12, एमजी रोड।',
    hint_landmark: 'घर के पास का कोई एक लैंडमार्क भेजें, जैसे: डाकघर के पास। कोई लैंडमार्क नहीं है तो "नहीं" लिखें।',
    hint_pincode: 'सिर्फ़ अपना 6 अंकों का पिनकोड भेजें, जैसे: 110001।',
  },
}

// Tamil glues case endings onto words ("வியாழக்கிழமை", "காலையில", "மதியத்துல"), so script words here are stems:
// they match the start of a word. Romanised Tamil is listed as whole words with their common endings.
const KIZHAMAI = '(?:k?ki[zl]h?amai)?' // "-kizhamai" (day of the week) in romanised weekday names
const ta: Pack = {
  locale: 'ta-IN',
  suffixes: true,
  cueFirst: false,
  slots: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
  words: {
    yes: ['ஆமாம்', 'ஆமா', 'ஆம்', 'சரி', 'ஓகே', 'ஓக்கே', 'உறுதி', 'கண்டிப்பா',
      'aa?maa?m?(?:nga)?', 'aam', 'seri(?:nga)?', 'sari(?:nga)?', 'okay(?:nga)?', 'ok(?:nga)?'],
    // "சரியில்லை" (not right) and "முடியாது" (can't) carry the negation inside the word.
    no: ['இல்லை', 'இல்ல', 'வேண்டாம்', 'வேணாம்?', 'தவறு', 'தப்பு', 'முடியாது', '\\S+இல்ல',
      'illa(?:i|nga)?', 'vend?aa?m', 'venaa?m', 'thapp?u', 'mudiyaa?(?:th|d)u'],
    // Endings too: "சரிங்க" is "சரி" plus "ங்க".
    polite: ['ங்க(?!ளா)', 'ம்(?![\\p{L}])', 'தான்', 'அண்ணா', 'சார்', 'மேடம்', 'பண்ணுங்க', 'செய்யுங்க', 'செய்யவும்', 'ரெண்டும்', 'நன்றி', 'ப்ளீஸ்', 'தயவுசெய்து', 'nga', 'dhaa?n', 'thaa?n', 'anna', 'da', 'pann?(?:u|unga)', 'nandri'],
    hold: ['இருங்க', 'பொறுங்க', 'பொறு', 'ஒரு நிமிஷ', 'ஒரு நிமிட', 'யோசி', '(?:wait|hold) pann?u\\w*', 'irun+ga', 'porun+ga', 'oru nimi\\w*', 'yosi\\w*'],
    // "ஸ்டாப்" alone is handled in code: "பஸ் ஸ்டாப்" is a bus stop
    optOutStrong: ['(?:என்|என்னோட|எனது) (?:(?:போன்|ஃபோன்|மொபைல்) )?(?:நம்பர|எண்)\\S* (?:நீக்கு|நீக்கவும்|நீக்கிடு|அழிச்சிடு|(?:டெலிட்|ரிமூவ்) (?:பண்ணு|செய்யு|செய்யவும்))' + NEW_NUMBER,
      'en(?:noda)? (?:phone )?number\\w* (?:delete|remove) pann?u\\w*' + NEW_NUMBER],
    optOutWeak: ['நிறுத்து', 'நிறுத்துங்க', '(?:தொல்லை|தொந்தரவு|டிஸ்டர்ப்) (?:செய்யா|பண்ணா)', 'niruth?thu\\w*',
      '(?:thollai|thondharavu|thontharavu|disturb) pann?aa?[dt]h\\w*'],
    msgNoun: ['மெசேஜ்', 'மேசேஜ்', 'மெஸேஜ்', 'மெசெஜ்', 'செய்தி', 'குறுஞ்செய்தி', 'எஸ்எம்எஸ்'],
    // "அனுப்பாதீங்க" / "anupadheenga" = "don't send" (polite), "பண்ணாதீங்க" = "don't do".
    stopVerb: ['வேண்டாம்', 'வேணாம்?', 'நிறுத்து', 'நிறுத்தவும்', 'நிறுத்தி', 'அனுப்பாத', 'பண்ணாத', 'செய்யாத', 'போடாத',
      'vend?aa?m', 'venaa?m', 'niruth?thu\\w*', 'niruth?thi\\w*', 'anupp?aa?[dt]h(?:ee|i)\\w*', 'pann?aa?[dt]h(?:ee|i)\\w*'],
    notStop: ['நிறுத்தாத', 'நிறுத்த வேண்டாம்', 'niruth?thaa?[dt]h\\w*', 'niruth?tha vend?aa?m'],
    sendNeg: ['அனுப்பாத', 'அனுப்ப வேண்டாம்', 'அனுப்பவேண்டாம்', 'அனுப்ப வேணாம்', 'anupp?aa?[dt]h(?:ee|i)\\w*', 'anupp?a vend?aa?m'],
    comeNeg: ['வராத', 'வர (?:வேண்டாம்|வேணாம்)', 'கொண்டு ?வராத', 'vara(?:a)?[dt]h(?:ee|i)\\w*', 'vara vend?aa?m'],
    past: [], dayRef: ['(?:அடுத்த|அந்த) நாள்', 'அன்னைக்கு', 'அன்று', '(?:adu[dt]h?tha|an[dt]ha) naa?l\\w*', 'annaik?ku'],
    // "பண்ணலாம்" (let us) is not "பண்ணல" (did not), and "இன்னும் / ஏன் ... பண்ணல" (not yet, why not) asks for it.
    dontReturn: [`${TA_CANCEL} (?:பண்ண|செய்ய|ஆக்க|அனுப்ப)(?:ாத| ?வேண்டாம்| ?வேணாம்| ?கூடாது| விரும்ப(?:ல|வில்லை)| சொல்ல(?:ல|வில்லை))`, '(?:கேன்சல்|கேன்சில்|ரத்து|ரிட்டர்ன்|ரீஃபண்ட்) (?:வேண்டாம்|வேணாம்)',
      `(?<!(?:நீங்க|இன்னும்|ஏன்)[\\p{L}\\p{M}]*(?: [\\p{L}\\p{M}]+){0,3} )${TA_CANCEL} (?:பண்ண|செய்ய|அனுப்ப|சொல்ல)(?:ல(?!ா|ையா)|வில்லை(?!யா)|வே ?இல்ல(?!ையா))`, 'மறுக்க(?:ல(?!ா)|வில்லை)', '(?:வேண்டாம்|வேணாம்)(?:னு| என்று|ன்னு) சொல்ல(?:ல(?!ா)|வில்லை)',
      `${TA_CANCEL_LATIN} (?:pann?a|seyy?a|seiya|anupp?a) ?(?:vend?aa?m|venaa?m|kood?aa?[dt]h?u)`, `${TA_CANCEL_LATIN} (?:pann?|seyy?|seiy|anupp?)aa?[dt]h(?:ee|i)\\w*`, '(?:cancel|cancle|return|refund) (?:vend?aa?m|venaa?m)',
      `(?<!\\b(?:neenga\\w*|innum|yen|een|en)(?: \\w+){0,3} )${TA_CANCEL_LATIN} (?:pann?|seyy?|anupp?)(?:ala|alai|avillai|ave ?illa\\w*)`, 'vend?aa?m ?n+u (?:sollala|sollavillai)'],
    returnAsked: [`(?:ஏன்|யார்|யாரு|எப்படி|எதுக்கு)(?: [\\p{L}\\p{M}]+){0,3} ${TA_CANCEL} (?:பண்ண(?:ீ|ா|ி)|பண்ற|பண்றீ|செய்த|செஞ்ச|ஆச்சு|ஆயி|ஆகி|ஆன)(?!து)`, `${TA_CANCEL} (?:ஆச்சா|ஆயிடுச்சா|ஆகிடுச்சா|ஆயிருச்சா|ஆகிவிட்டதா|ஆகிட்டதா|பண்ணிட்டீங்களா|பண்ணீங்களா|செய்துவிட்டீர்களா)`,
      `(?:yen|een|en|yaar\\w*|eppadi|[ey]dhukku|ethukku)(?: \\w+){0,3} ${TA_CANCEL_LATIN} (?:pann?(?:ee?nga|inga|inee?nga|eengal|aanga|aaru|itt?(?:ee?|aa?)nga|r[ei]e?nga)|aachu|aay\\w*|aagid\\w*)`,
      `${TA_CANCEL_LATIN} (?:aachaa?|aay?idu?chaa?|aagidu?chaa?|pann?itt?ee?ngalaa?|pann?ee?ngalaa?)`],
    missed: [`(?:ஆர்டர்|பார்சல்|பொருள்)(?: (?:இன்னும்|இன்னமும்|எனக்கு|இதுவரை))* (?:வர|கிடைக்க)${TA_DIDNT}`, `(?<!(?:மெசேஜ்|லிங்க்|ஓடிபி|கால்|போன்|பணம்) )(?:இன்னும்|எனக்கு)(?: இன்னும்)? (?:வர|கிடைக்க)${TA_DIDNT}`, `டெலிவரி (?:இன்னும் )?(?:ஆக|பண்ண|செய்ய|வர)${TA_DIDNT}`,
      '(?:order|parcel)(?: (?:innum|enakku))* (?:var|kidaikk?)(?:ala|alai|avillai)', '(?<!\\b(?:message|msg|link|otp|call|phone|panam) )(?:innum|enakku)(?: innum)? (?:var|kidaikk?)(?:ala|alai|avillai)', 'delivery (?:innum )?(?:aag|pann?|var)(?:ala|alai|avillai)',
      '(?:யாரும்|யாருமே|டெலிவரி (?:பாய்|பையன்)) வர(?:ல(?!ா)|வில்லை|வே ?இல்ல)', 'வீட்(?:டில|டுல|ல)[\\p{L}\\p{M}]*(?: (?:யாரும்|நான்))? இல்ல', 'yaa?rum(?:e)? var(?:ala|alai|avillai|ave ?illa\\w*)', 'veet?t(?:la|ula|il|ile)(?: (?:yaa?rum|naan))? ?illa\\w*'],
    anyTime: ['எப்ப(?:வும்|ோதும்|ோ? ?வேணா)', 'எந்த (?:நாளும்|நாள்னாலும்|நேரமும்)', 'சீக்கிரம(?:்|ா) (?:அனுப்புங்க|கொண்டு|வாங்க)', 'உடனே', '^[^\\p{L}]*இப்ப(?:ோ|ோது|வே)?[^\\p{L}\\p{M}]*$', 'see?k?kiram(?:a)? (?:anupp?u\\w*|kondu\\w*|vaa?nga)', 'epp(?:o|a) ve?nd?um?naa?lum', 'udane'],
    now: ['இப்ப(?:ோ|ோது|வே)?(?![\\p{L}\\p{M}])', 'ippo'],
    anyDay: ['(?:போன்|ஃபோன்) (?:ஆஃப்|ஆப்|ஸ்விட்ச்)', '(?:ஆபீஸ்|ஆஃபீஸ்|வீட்)\\S*(?: தான்)? இருந்தே', '(?:ஊர்ல|ஊரில்) இல்ல', 'வெளியூர்', 'oor(?:u)?la illa', '(?:ஆர்டர்|பார்சல்) எங்க', 'எப்(?:ப|போ|போது) (?:வரும்|கிடைக்கும்|டெலிவரி)', '(?:order|parcel) enga\\w*', 'epp(?:o|a|odhu) (?:varum|kidaikkum)'],
    received: ['(?:ஆர்டர்|பார்சல்)(?: ஏற்கனவே)? (?:வந்த(?:ாச்சு|ிடுச்சு|ுடுச்சு|ிருச்சு|ுருச்சு|ுவிட்டது)|கிடைச்ச|கிடைத்து)', '(?<=^\\s*(?:ஏற்கனவே\\s+)?)கிடைச்ச(?:ிடுச்சு|ாச்சு|ுடுச்சு|ிருச்சு)', 'டெலிவரி ஆ(?:கிடுச்சு|யிடுச்சு|ச்சு|கிவிட்டது)', '(?:order|parcel)(?: already)? (?:vandh?(?:aachu|iduchu|uduchu|uruchu|iruchu)|kidaich\\w*)', 'delivery aa(?:giduchu|yiduchu|chu)'],
    exchange: ['எக்ஸ்சேஞ்ச் (?:பண்ண(?!ாத| ?வேண்டாம்)|வேண்டும்|வேணும்|செய்ய(?!ாத| ?வேண்டாம்))', 'exchange (?:pann?(?:unga|anum|a ve?nd?um)|ve?nd?um|venum)'],
    orderNoun: ['ஆர்டர்', 'பார்சல்', 'பொருள்', 'டெலிவரி'],
    abuse: ['முட்டாள்', 'லூசு', 'போடா', 'போடி', 'loosu', 'muttaa?l\\w*'],
    complaint: ['பயனற்ற', 'மோசமான', 'மோசம்', 'கேவல', 'வேஸ்ட்', 'திருட்டு', 'ஏமாற்று', 'kevalam', 'mosam(?:ana)?'],
    aimed: ['நீங்க', 'நீ ', 'neenga(?:l)?', 'nee'],
    trouble: ['(?:தவறான|தப்பான|ராங்) (?:நம்பர்|எண்)', 'என் ஆர்டர் இல்ல', '(?:அதிக|எக்ஸ்ட்ரா|கூடுதல்) (?:பணம்|காசு)', 'மரியாதை ?(?:இல்லா|குறைவ)', 'thapp?aana number', '(?:extra|adhiga) (?:panam|kaasu)'],
    paid: ['(?:கட்டிட்ட|கட்டியாச்சு|கட்டிவிட்ட|செலுத்திவிட்ட|செலுத்திட்ட|பே பண்ணிட்ட)', 'pay panni(?:t|y)\\w*', '(?:panam|online) kattit\\w*'],
    cash: ['(?:பணம்|கேஷ்|காசு) (?:இப்ப(?:ோ)? )?(?:(?:ரெடி|தயார்)(?!\\S* இல்ல)|இருக்கு|தரேன்|தர்றேன்|குடுக்கிறேன்|கொடுக்கிறேன்)', '(?:cash|panam|kaasu) (?:ippo )?(?:ready(?! illa)|irukku|tharen|tharren)'],
    asksAbout: ['நீங்க(?:ள்)? யார்', 'யார் நீங்க', '(?:எந்த|என்ன) (?:ஆர்டர்|பார்சல்)', 'எவ்வளவு(?! நேர)', 'எவ்ளோ(?! நேர)', 'மோசடி', 'ஃப்ராடு', 'என் (?:நம்பர்|நம்பரை|எண்) (?:எப்படி|யார்)', '^[^\\p{L}]*வணக்கம்[^\\p{L}\\p{M}]*$', 'neenga yaa?ru?', 'yaa?ru? neenga', '(?:endha|enna) (?:order|parcel)', 'ev(?:lo|vlo|valavu)(?! neram)'],
    change: ['மாத்த', 'மாற்ற', 'மாத்து', 'மாற்று', 'maa?th(?:a|u|anum|unga)\\w*', 'maatr\\w*'], other: ['வேற', 'வேறு', 'வேறொரு', 'புது', 'புதிய', 'vera', 'veru', 'pudhu', 'puthu'], dayWord: ['நாள்', 'தேதி', 'naa?l'], timeWord: ['நேரம்', 'டைம்', 'neram'],
    newDay: ['தள்ளி ?வை', 'ஒத்தி ?வை'], addressOff: ['தவறு', 'தவறான', 'தப்பு', 'தப்பான', 'மாறி', 'பழைய', 'thapp?u', 'maari\\w*'], moved: ['வீடு மாறி', 'veedu maari\\w*'],
    sameAddress: ['(?:முகவரி|அட்ரஸ்) (?:சரி(?!யில்ல|யா இல்ல)|அதே|கரெக்ட்)', 'அதே (?:முகவரி|அட்ரஸ்)', '(?:என்ன|எந்த) (?:முகவரி|அட்ரஸ்)', 'address (?:seri|sari|correct ?(?:dhaan|thaan)?)', 'adhe address'],
    discount: ['தள்ளுபடி', 'பணம் திரும்ப', 'ரீஃபண்ட்', 'இலவச', 'விலை குறை', '(?:சார்ஜ்|கட்டணம்) இல்லா', 'charge illaa?ma'],
    refuse: ['ஆர்டர் (?:செய்யவில்லை|பண்ணல|பண்ணவில்லை|போடல)', 'வேண்டாம்', 'வேணாம்?', 'திருப்பி (?:அனுப்ப|எடு)', 'ரத்து', 'கேன்சல்', 'ரிட்டர்ன்',
      'vend?aa?m', 'venaa?m', 'order pann?(?:ala|alai|avillai)', '(?:return|cancel) pann?u\\w*', '(?:வாங்க|வாங்கிக்க|எடுத்துக்க) ?மாட்ட(?:ேன்|ோம்)', 'vaa?nga maa?tt?[eo]\\w*', 'thiru?pp?i anupp?u\\w*', 'தேவை ?இல்ல', 'தேவையில்ல', 'thevai ?illa\\w*'],
    payOnline: ['ஆன்லைன்', 'யுபிஐ', 'யூபிஐ', 'லிங்க்', 'ஜிபே', 'ஜி பே', 'கூகுள் பே', 'போன்பே', 'ஃபோன்பே', 'பேடிஎம்', 'கார்டு',
      'online ?(?:la|il)', 'online(?:la|il)? katt\\w*'],
    wantIt: ['வேண்டும்', 'வேணும்', 'வச்சுக்க', 'வச்சிக்க', 'வைத்துக்கொள்', 'va[ci]?chu?kk?\\w*', 'அனுப்புங்க', 'வாருங்கள்', 'வாங்க', 'கொண்டு வா', 'டெலிவரி (?:பண்ணுங்க|செய்யுங்க)',
      've?nd?um', 'venum', 'kondu ?vaa?(?:nga|ngal)', 'vaa?nga', 'varu?nga', 'anupp?unga', 'deliver pann?unga'],
    today: ['இன்று', 'இன்றே', 'இன்னைக்க(?:ு|ே)', 'இன்னிக்க(?:ு|ே)', 'indru', 'innaik?ku', 'innik?ku', 'inaik?ku'],
    tonight: ['இன்றிரவு', 'இன்று இரவு', 'இன்னைக்கு (?:நைட்|ராத்திரி)'],
    tomorrow: ['நாளை', 'naa?laik?k[iu]', 'naa?lai', 'naa?liku'],
    dayAfter: ['நாளை மறுநாள்', 'நாளைமறுநாள்', 'நாளை மறு நாள்', 'நாளன்னைக்கு', 'naa?la(?:i)? maru ?naa?l\\w*', 'naa?lann?ik?ku'],
    inDays: ['(\\d) நாள்'], nextWeek: ['அடுத்த வார', 'adu[dt]h?tha vaa?ram'],
    morning: ['காலை', 'kaa?lai\\w*'],
    afternoon: ['மதியம்', 'மதியான', 'மத்தியான', 'ma[dt]h?iy?a(?:m|nam|aanam)\\w*'],
    evening: ['மாலை', 'சாயங்காலம்', 'சாய்ங்காலம்', 'சாயந்திரம்', 'சாயந்தரம்', 'இரவு', 'ராத்திரி', 'நைட்',
      'saa?y(?:a|n)?ng?[gk]aa?lam\\w*', 'saa?yan[dt]h?(?:i|a)ram\\w*', 'maalai\\w*', 'raa?thiri', 'iravu'],
    // Stems: "வியாழ" matches வியாழன், வியாழக்கிழமை, வியாழக்கிழமையன்று.
    weekdays: [['ஞாயிற', '(?:ny|gn)aa?yi(?:ru|ttru|tru)' + KIZHAMAI], ['திங்க', 'thinga[lt]?' + KIZHAMAI], ['செவ்வாய்', 'sevvaa?i?' + KIZHAMAI],
      ['புதன்', '(?:b|p)u[dt]h?an' + KIZHAMAI], ['வியாழ', 'vi?yaa?(?:zh|l)an?' + KIZHAMAI], ['வெள்ளி', 'velli' + KIZHAMAI],
      ['சனி', 'sani' + KIZHAMAI]],
    months: [['ஜனவரி'], ['பிப்ரவரி'], ['மார்ச்'], ['ஏப்ரல்'], ['மே'], ['ஜூன்'], ['ஜூலை'], ['ஆகஸ்ட்'], ['செப்டம்பர்'], ['அக்டோபர்'],
      ['நவம்பர்'], ['டிசம்பர்']],
    nearBefore: [],
    nearAfter: ['அருகில்', 'அருகே', 'அருகாமையில்', 'பக்கம்', 'கிட்ட', 'எதிரில்', 'எதிர்ல', 'எதிரே', 'பின்னால்', 'பின்னாடி',
      'pakk?ath?(?:u|i)la?', 'pakk?athil', 'pakk?am', 'kitta', 'arug(?:il|e)', 'eth?ir(?:la|e|il)', 'pinnaa?di'],
    besideWord: ['எதிரில்', 'எதிர்ல', 'எதிரே', 'பின்னால்', 'பின்னாடி', 'eth?ir(?:la|e|il)', 'pinnaa?di'],
    pinCue: ['பின்\\s*கோடு', 'பின்'],
    addressCue: ['முகவரி', 'அட்ரஸ்'],
    dateWord: ['(?:ஆம் )?தேதி'],
    houseWord: ['கதவு எண்', 'வீட்டு எண்', 'வீடு எண்', 'பிளாட்', 'எண்'],
    streetWord: ['தெரு', 'சாலை', 'நகர்', 'காலனி', 'ரோடு', 'வீதி', 'theru', 'salai'],
    selfPlace: ['எங்க வீ', 'என் வீ', 'எங்கள் வீ', 'enga veet\\w*', 'en veet\\w*'],
    unsure: ['என்ன', 'ஏன்', 'எப்படி', 'யார்', 'புரியல', 'புரியவில்லை', 'தெரியல', 'தெரியவில்லை', 'enna', 'puriyala', 'theriyala', 'eppadi'],
    beforeCue: ['முன்', 'முன்னாடி', 'munnaa?di'],
    byCue: ['க்குள்', 'குள்', 'kulla', 'வரை', 'வரைக்கும்', 'varai\\w*'],
    busyWord: ['ஆபீஸ்', 'ஆஃபீஸ்', 'ஆபிஸ்', 'அலுவலக', 'வேலை', 'பிஸி', 'வெளியே', 'வெளியூர்', 'காலேஜ்', 'ஸ்கூல்', 'டியூட்டி', 'ஷிஃப்ட்', 'ஷிப்ட்', 'கிளாஸ்', 'மீட்டிங்',
      'velai\\w*', 'veliy\\w*'],
    // "கேட்" alone would also match "கேட்டேன்" (I asked), so the gate is matched as a whole word.
    dropOff: ['கேட்(?:ல|டில்|டுல|ில்)?(?![\\p{L}\\p{M}])', 'செக்யூரிட்டி', 'வாட்ச்மேன்', 'காவலாளி', 'பக்கத்து வீட்', 'ரிசெப்ஷன்',
      'கிட்ட (?:கொடு|குடு)', 'kitta (?:kudu|kodu)\\w*'],
    refuseReason: ['சேத', 'உடை(?:ந்த|ஞ்ச|ஞ்சு)', 'கிழி(?:ந்த|ஞ்ச)', 'தப்பான', 'தவறான', 'லேட்', 'தாமத', 'ஏற்கனவே (?:வாங்கி|கடையில|வேற)',
      'வேற கடை', 'கடையில வாங்கி', 'விலை அதிக', 'damage aa\\w*', 'late aa\\w*', '(?:already|erkanave) vaang?i\\w*', 'vera kadai\\w*'],
    human: [TA_WHO + '\\S*(?: \\S+){0,2}? பேச(?!ி|ா|ல)\\S*(?! (?:வேண்டாம்|வேணாம்|விரும்பவில்லை|முடிய(?:ாது|வில்லை|ல)))', '(?:யாராவது|மனுஷங்க|மனிதர்கள்) இருக்கீங்களா', TA_WHO + '\\S*(?: \\S+)? (?:கனெக்ட்|இணை)',
      '(?:மனிதர்|மனுஷங்க|ஏஜென்ட்|மேனேஜர்|மேலாளர்|கஸ்டமர் ?கேர்) (?:வேண்டும்|வேணும்)', '(?:கஸ்டமர்|வாடிக்கையாளர்) ?(?:கேர்|சேவை|சர்வீஸ்) (?:நம்பர்|எண்)',
      TA_WHO_LATIN + '(?: \\w+){0,2}? pes(?:anum|avendum|a ve?nd?um|a venum|alaa?ma|a mudiyuma|unga)', TA_WHO_LATIN + '(?: \\w+)? connect pann?\\w*', '(?:agent|manager|human|customer ?care) (?:venum|ve?nd?um)'],
    callMe: ['(?:கால்|போன்|ஃபோன்) (?:பண்ணு|செய்யுங்க|செய்யவும்|செய்ய முடியுமா)', 'அழையுங்க', 'அழைக்கவும்', '(?:call|phone) pann?(?:unga\\w*|avum|u)', '(?:call|phone) pann?a mudiyuma'],
    callCue: ['முன்', 'வரும்', 'வந்து', 'வந்த', 'வரப்போ', 'டெலிவரி (?:பாய்|ஆள்)', 'கூரியர்', 'munn?\\w*', 'varum\\w*', 'van[dt]h?\\w*', 'varappo'],
    botWord: [],
    holidays: { '12-25': ['கிறிஸ்துமஸ்', 'கிறிஸ்மஸ்'], '01-01': ['புத்தாண்டு', 'நியூ இயர்', 'புது வருஷ'] },
    afterCue: ['மேல', 'மேல்', 'மேலே', 'பிறகு', 'அப்புறம்', 'அப்பறம்', 'mela', 'mel', 'appuram', 'apram', 'piragu'],
    atCue: [],
    negPre: [],
    negPost: ['வேண்டாம்', 'வேணாம்?', 'இல்ல', 'முடியாது', 'மாட்டேன்', 'vend?aa?m', 'venaa?m', 'illa', 'mudiyaa?(?:th|d)u'],
    nameIntro: ['என் பெயர்', 'என் பேர்', 'என்னுடைய பெயர்', 'என் (?:தம்பி|அண்ணன்|அக்கா|தங்கை|மனைவி|கணவர்|அப்பா|அம்மா|மகன்|மகள்)',
      'en peyar', 'en per'],
    numberWords: ['பூஜ்யம்', 'ஒன்று', 'ஒண்ணு', 'இரண்டு', 'ரெண்டு', 'மூன்று', 'மூணு', 'நான்கு', 'நாலு', 'ஐந்து', 'அஞ்சு', 'ஆறு', 'ஏழு',
      'எட்டு', 'ஒன்பது'],
    hours: [['ஒன்று', 'ஒண்ணு', 'ஒரு'], ['இரண்டு', 'ரெண்டு'], ['மூன்று', 'மூணு'], ['நான்கு', 'நாலு'], ['ஐந்து', 'அஞ்சு', 'anju'], ['ஆறு', 'aaru'], ['ஏழு', 'ezhu'], ['எட்டு', 'ettu'], ['ஒன்பது'], ['பத்து', 'pathu'], ['பதினொன்று', 'பதினொரு'], ['பன்னிரண்டு']],
    promise: ['தள்ளுபடி', 'இலவச', 'உத்தரவாத', 'வாக்குறுதி', 'பணம் திரும்ப', 'ரீஃபண்ட்', 'கேஷ்பேக்'],
  },
  t: {
    greet_friendly: 'வணக்கம் {name}',
    greet_formal: 'வணக்கம் {name} அவர்களே',
    open_CUSTOMER_NOT_REACHABLE: '{greet}, {brand} டெலிவரி சப்போர்ட் குழுவிலிருந்து எழுதுகிறோம். ஆர்டர் {awb}-க்கு கூரியர் உங்களைத் தொடர்பு கொள்ள முடியவில்லை. மீண்டும் எப்போது வரலாம்? நாள் ({days}) மற்றும் நேரம் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை. செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
    open_FUTURE_DELIVERY_REQUESTED: '{greet}, {brand} டெலிவரி சப்போர்ட் குழுவிலிருந்து எழுதுகிறோம். ஆர்டர் {awb}-ஐ பின்னர் டெலிவரி செய்யக் கேட்டிருந்தீர்கள். எந்த நாள் ({days}) மற்றும் நேரம் (காலை, மதியம் அல்லது மாலை) உங்களுக்கு வசதி? செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
    open_ADDRESS_ISSUE: '{greet}, {brand} டெலிவரி சப்போர்ட் குழுவிலிருந்து எழுதுகிறோம். ஆர்டர் {awb}-க்கு கூரியரால் உங்கள் முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீடு/பிளாட் எண் மற்றும் தெரு, ஒரு அடையாளம் (landmark), பின்கோடு ஆகியவற்றை அனுப்புங்கள். செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
    open_COD_NOT_READY: '{greet}, {brand} டெலிவரி சப்போர்ட் குழுவிலிருந்து எழுதுகிறோம். ஆர்டர் {awb}-க்கு (₹{amount}) பணம் தயாராக இல்லை. நீங்கள் ஆன்லைனில் செலுத்தலாம், அல்லது புதிய நாள் மற்றும் நேரத்தைத் தேர்ந்தெடுக்கலாம். எதை விரும்புகிறீர்கள்? செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
    open_CUSTOMER_REFUSED: '{greet}, {brand} டெலிவரி சப்போர்ட் குழுவிலிருந்து எழுதுகிறோம். ஆர்டர் {awb} மறுக்கப்பட்டதாக கூரியர் குறிப்பிட்டுள்ளார். உங்களுக்கு இந்த ஆர்டர் இன்னும் வேண்டுமா? செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
    q_CUSTOMER_NOT_REACHABLE: 'எந்த நாள், எந்த நேரத்தில் (காலை, மதியம் அல்லது மாலை) டெலிவரி செய்யலாம்?',
    q_FUTURE_DELIVERY_REQUESTED: 'எந்த நாள், எந்த நேரத்தில் (காலை, மதியம் அல்லது மாலை) டெலிவரி செய்யலாம்?',
    q_ADDRESS_ISSUE: 'வீடு/பிளாட் எண் மற்றும் தெரு, ஒரு அடையாளம் (landmark), பின்கோடு ஆகியவற்றை அனுப்புங்கள்.',
    q_COD_NOT_READY: 'ஆன்லைனில் செலுத்த விரும்புகிறீர்களா, அல்லது புதிய நாள் மற்றும் நேரத்தைத் தேர்ந்தெடுக்கிறீர்களா?',
    q_CUSTOMER_REFUSED: 'உங்களுக்கு இந்த ஆர்டர் இன்னும் வேண்டுமா?',
    ask_day: 'எந்த நாள் வரலாம்? {days} ஆகிய நாட்களில் டெலிவரி செய்யலாம்.',
    ask_slot: '{date} அன்று எந்த நேரம்: {slots}?',
    ask_day_slot: 'கூரியர் எப்போது வர வேண்டும்? {days} ஆகிய நாட்களில் காலை, மதியம் அல்லது மாலை டெலிவரி செய்யலாம்.',
    ask_line1: 'உங்கள் வீடு/பிளாட் எண் மற்றும் தெருவை அனுப்புங்கள்.',
    ask_landmark: 'உங்கள் வீட்டின் அருகில் உள்ள ஒரு அடையாளத்தை (landmark) அனுப்புங்கள்.',
    ask_pincode: 'உங்கள் 6 இலக்க பின்கோடை அனுப்புங்கள்.',
    bad_pincode: '{pincode} சரியான 6 இலக்க பின்கோடு அல்ல. சரியான பின்கோடை அனுப்புங்கள்.',
    not_serviceable: 'மன்னிக்கவும், பின்கோடு {pincode}-க்கு நாங்கள் டெலிவரி செய்வதில்லை. சரிபார்த்து சரியான பின்கோடை அனுப்புங்கள்.',
    sunday: 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. பதிலாக {alt} வரலாம்.',
    too_far: '{last} வரை மட்டுமே டெலிவரி செய்ய முடியும். பதிலாக {alt} வரலாம்.',
    past_day: 'அந்த நாள் கடந்துவிட்டது. பதிலாக {alt} வரலாம்.',
    slot_passed: 'இன்றைய {slot} நேரம் ஏற்கனவே தொடங்கிவிட்டது. பதிலாக {alt} வரலாம்.',
    confirm: 'உறுதிப்படுத்துங்கள்: {summary}. சரி என்றால் ஆம் என அனுப்புங்கள், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.',
    p_reattempt: '{date} {slot} டெலிவரி',
    p_address: 'புதிய முகவரி {address}',
    p_prepaid: 'ரொக்கத்திற்குப் பதிலாக ஆன்லைன் கட்டணம்',
    p_rto: 'டெலிவரியை ரத்து செய்து ஆர்டரை விற்பனையாளருக்குத் திருப்பி அனுப்புதல்',
    addr: '{line1}, {landmark} அருகில், {city} {pincode}',
    addr_nolm: '{line1}, {city} {pincode}',
    done_reattempt: 'முடிந்தது. உங்கள் டெலிவரி {date} {slot} நேரத்திற்கு திட்டமிடப்பட்டுள்ளது.',
    done_address: 'முடிந்தது. உங்கள் முகவரி புதுப்பிக்கப்பட்டது: {address}.',
    done_prepaid: 'முடிந்தது. இந்த இணைப்பில் பணம் செலுத்துங்கள்: {link}',
    done_rto: 'முடிந்தது. ஆர்டர் விற்பனையாளருக்குத் திருப்பி அனுப்பப்படும், மீண்டும் டெலிவரி முயற்சி இருக்காது.',
    ask_opt_out: 'இந்த ஆர்டர் பற்றி நாங்கள் மெசேஜ் அனுப்ப வேண்டாமா? அப்படியென்றால் STOP என்று அனுப்புங்கள்.',
    done_optout: 'சரி, இந்த ஆர்டர் பற்றி இனி உங்களுக்கு எந்தச் செய்தியும் வராது.',
    finalising: 'நன்றி. கூரியருடன் இதை இறுதி செய்கிறோம், உறுதியானதும் இங்கே செய்தி அனுப்புவோம்.',
    write_failed: 'மன்னிக்கவும், கூரியர் அமைப்பு இதை ஏற்கவில்லை. எங்கள் குழு பார்த்து உங்களைத் தொடர்பு கொள்ளும்.',
    already_booked: 'உங்கள் டெலிவரி ஏற்கனவே {date} {slot} நேரத்திற்கு திட்டமிடப்பட்டுள்ளது.',
    already_prepaid: 'இந்த ஆர்டருக்கான கட்டணம் ஏற்கனவே ஆன்லைனில் உள்ளது.',
    rto_already: 'இந்த ஆர்டர் ஏற்கனவே விற்பனையாளருக்குத் திருப்பி அனுப்பப்படுகிறது. ஏதேனும் மாறினால் எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும்.',
    no_promise: 'மன்னிக்கவும், இந்த ஆர்டரின் விலையையோ கட்டண நிபந்தனைகளையோ என்னால் மாற்ற முடியாது. புதிய டெலிவரி நாளை ஏற்பாடு செய்யலாம், அல்லது வேண்டாம் என்றால் ஆர்டரைத் திருப்பி அனுப்பலாம்.',
    sorry: 'சிரமத்திற்கு மன்னிக்கவும்.',
    about: 'இது {brand} டெலிவரி சப்போர்ட். உங்கள் ஆர்டர்: {item}. டெலிவரியின் போது செலுத்த வேண்டியது: ₹{due}.',
    our_address: 'எங்களிடம் உள்ள முகவரி: {address}.',
    no_note: 'இங்கிருந்து கூரியருக்கு எதுவும் சொல்ல முடியாது. நாள், நேரம், முகவரி மட்டுமே மாற்ற முடியும்.',
    other_city: 'பின்கோடு {pincode} {city} நகரத்தின் பின்கோடு அல்ல. சரிபார்த்து சரியான பின்கோடை அனுப்புங்கள்.',
    off_topic: 'மன்னிக்கவும், எனக்குப் புரியவில்லை. உங்கள் {brand} ஆர்டர் டெலிவரிக்கு மட்டுமே என்னால் உதவ முடியும். {question}',
    abuse: 'சிரமத்திற்கு மன்னிக்கவும். நான் இங்கே நிறுத்துகிறேன். உதவிக்கு எங்கள் ஆதரவுக் குழுவை {ops} இல் தொடர்பு கொள்ளுங்கள்.',
    ask_change: 'பரவாயில்லை. என்ன மாற்ற வேண்டும்?',
    not_allowed: 'மன்னிக்கவும், இதை இங்கே செய்ய முடியாது. உங்கள் கோரிக்கையை எங்கள் குழுவுக்கு அனுப்பியுள்ளேன்.',
    reminder: '{brand} நினைவூட்டல்: உங்கள் ஆர்டர் {awb} காத்திருக்கிறது. {question}',
    unsafe: 'நன்றி. இதை எங்கள் குழுவுக்கு அனுப்பியுள்ளேன், அவர்கள் இங்கே பதில் அளிப்பார்கள்.',
    human: 'சரி. உங்கள் சாட்டை எங்கள் குழுவுக்கு அனுப்பியுள்ளேன், அவர்கள் இங்கேயே பதில் சொல்வார்கள்.',
    handoff: 'மன்னிக்கவும், எனக்குப் புரியவில்லை. உங்கள் உரையாடலை எங்கள் குழுவிடம் ஒப்படைத்துள்ளேன், அவர்கள் இங்கே பதில் அளிப்பார்கள்.',
    confirm_simple: 'ஆம் அல்லது இல்லை என்று மட்டும் அனுப்புங்கள்: {summary}?',
    choice_slot: 'சுலபமாகப் பதிலளிக்க: {date} காலைக்கு 1, மதியத்துக்கு 2, மாலைக்கு 3 என அனுப்புங்கள். வேறு நாள் வேண்டுமென்றால் சொல்லுங்கள்.',
    choice_cod: 'சுலபமாகப் பதிலளிக்க: ஆன்லைனில் செலுத்த 1, புதிய டெலிவரி நாளைத் தேர்ந்தெடுக்க 2 என அனுப்புங்கள்.',
    choice_cr: 'சுலபமாகப் பதிலளிக்க: ஆர்டர் இன்னும் வேண்டுமென்றால் 1, திருப்பி அனுப்ப வேண்டுமென்றால் 2 என அனுப்புங்கள்.',
    hint_line1: 'உங்கள் வீடு/பிளாட் எண் மற்றும் தெருவை மட்டும் அனுப்புங்கள், உதாரணமாக: பிளாட் 12, காந்தி தெரு.',
    hint_landmark: 'உங்கள் வீட்டின் அருகில் உள்ள ஒரு அடையாளத்தை மட்டும் அனுப்புங்கள், உதாரணமாக: தபால் நிலையம் அருகில். எதுவும் இல்லையென்றால் இல்லை என அனுப்புங்கள்.',
    hint_pincode: 'உங்கள் 6 இலக்க பின்கோடை மட்டும் அனுப்புங்கள், உதாரணமாக: 600001.',
  },
}

// Telugu also glues endings onto words ("సాయంత్రానికి", "ఆఫీసులో", "మెసేజ్‌లు"), so script words are stems too:
// a final virama or "ం" is dropped. Romanised Telugu (Tenglish) is listed as whole words with their common endings.
// Words romanised Tamil also uses ("sari", "illa") stay out of the Telugu lists; Telugu has its own ("sare", "ledu").
const VAARAM = '(?:v|w)aa?ram' // "-vaaram" (day of the week) in romanised weekday names
const te: Pack = {
  locale: 'te-IN',
  suffixes: true,
  cueFirst: false,
  slots: { morning: 'ఉదయం', afternoon: 'మధ్యాహ్నం', evening: 'సాయంత్రం' },
  words: {
    yes: ['అవును', 'అవునండి', 'సరే', 'సరేనండి', 'ఓకే', 'అలాగే', 'తప్పకుండా', 'కరెక్ట్', '(?:కన్ఫర్మ్|నిర్ధార\\S*) (?:చేయండి|చెయ్యండి|చేస్తున్నా)', 'నిర్ధారించండి', '^కన్ఫర్మ్[^\\p{L}\\p{M}]*$', 'హా(?![\\p{L}\\p{M}])',
      'avu?nu', 'avunandi', 'sare', 'sarenandi', 'alaa?ge', 'thappaku?nda', 'ok andi', 'okay andi', 'haa? andi'],
    // "కుదరదు" (not possible) and "వద్దు" (don't want) are refusals of a time when they follow one (see negPost).
    no: ['కాదు', 'లేదు', 'వద్దు', 'తప్పు', 'కుదరదు', 'kaa?du', 'ledu', 'vaddu', 'thappu', 'kudaradu'],
    // Endings too: "సరేనండి" is "సరే" plus "నండి", "పంపండి" is "పంప" plus "ండి".
    polite: ['అండి', 'నండి', 'డి(?![\\p{L}])', 'అదే', 'గారు', 'సార్', 'అన్నా', 'చేయండి', 'చెయ్యండి', 'చేసేయండి', 'దయచేసి', 'ధన్యవాదాలు', 'andi', 'ade', 'gaa?ru', 'che(?:yy?|sey)andi', 'dhanyavaa?daa?lu'],
    hold: ['ఆగండి', 'ఆగు', 'ఆగం', 'ఒక్క నిమిష', 'ఆలోచి', 'aagand[iy]', 'aagu', 'okka nimi\\w*', 'aa?lochi\\w*'],
    optOutStrong: ['stop (?:cheyy?andi|chey\\w*)', 'ఆపేయండి',
      'నా (?:(?:ఫోన్|మొబైల్) )?(?:నంబర్|నెంబర్|నంబరు)\\S* (?:తీసేయండి|తీసెయ్యండి|తొలగించండి|(?:డిలీట్|రిమూవ్) (?:చేయండి|చెయ్యండి|చేసేయండి))' + NEW_NUMBER,
      'naa? (?:phone )?number\\w* (?:tee?seyy?andi|tolaginchandi|(?:delete|remove) chey?y?andi)' + NEW_NUMBER],
    optOutWeak: ['ఆపండి', 'ఆపు', 'విసిగించకండి', 'aapandi', 'aapu', 'aapeyandi', 'visiginchakandi'],
    msgNoun: ['మెసేజ్', 'మెస్సేజ్', 'సందేశ', 'ఎస్ఎంఎస్', 'మెసేజీలు', 'msg\\w*', 'mesej\\w*'],
    // "పంపకండి" / "pampakandi" = "don't send" (polite), "చేయొద్దు" = "don't do".
    stopVerb: ['వద్దు', 'ఆప', 'పంపకండి', 'పంపొద్దు', 'పంపవద్దు', 'చేయకండి', 'చేయొద్దు', 'చెయ్యొద్దు', 'vaddu', 'aap\\w*', 'pampa(?:kandi|oddu|vaddu)',
      'pampoddu', 'chey(?:y)?(?:akandi|oddu)'],
    notStop: ['ఆపకండి', 'ఆపొద్దు', 'aapakandi', 'aapoddu'],
    sendNeg: ['పంపకండి', 'పంపొద్దు', 'పంపవద్దు', 'pampakandi', 'pampoddu', 'pampavaddu'],
    comeNeg: ['రాకండి', 'రావద్దు', 'రావొద్దు', 'తీసుకురావద్దు', 'తీసుకురాకండి', 'raa?kandi', 'raa?vaddu', 'raa?voddu'],
    past: [], dayRef: ['(?:మరుసటి|ఆ) రోజు', '(?:marusati|aa) roju'],
    dontReturn: [`${TE_CANCEL} (?:చేయ|చెయ్య|పంప|ఇవ్వ)(?:కండి|కు(?![\\p{L}\\p{M}])|ొద్దు|వద్దు| ?వద్దు|ను(?![\\p{L}\\p{M}])| ?కూడదు|ాలని లేదు|ాల్సిన అవసరం లేదు|నక్కర్లేదు)`, '(?:క్యాన్సి?ల్|క్యాన్సెల్|కాన్సిల్|రద్దు|రిటర్న్|రీఫండ్|వాపస్) వద్దు',
      `(?<!(?:మీరు|ఇంకా|ఎందుకు)(?: [\\p{L}\\p{M}]+){0,3} )${TE_CANCEL} (?:చేయ|చెయ్య|పంప|ఇవ్వ|చెప్ప|చేయమనల?)లేదు`, 'తిరస్కరించలేదు', 'వద్దు (?:అన|అని చెప్ప)లేదు', 'వద్దనలేదు',
      `${TE_CANCEL_LATIN} (?:che+yy?|pamp)(?:a?k+andi|oddh?u|odhu|avaddu|a vaddu|aku|anu|a ?kudadu|alani ledu|a?lsina avasaram ledu)`, '(?:cancel|cancle|return|refund) vaddu',
      `(?<!\\b(?:meeru|inka|enduku)(?: \\w+){0,3} )${TE_CANCEL_LATIN} (?:che+yy?|pamp)a? ?led(?:u|andi)`, 'vaddu (?:ana|ani cheppa) ?ledu', 'vaddanaledu'],
    returnAsked: [`(?:ఎందుకు|ఎవరు|ఎలా)(?: [\\p{L}\\p{M}]+){0,3} ${TE_CANCEL} (?:చేశ|చేసా|చేసింది|చేస్తున్న|అయ)`, `${TE_CANCEL} ఎందుకు (?:చేశ|చేసా|అయ)`, `${TE_CANCEL} (?:అయిందా|అయ్యిందా|అయిపోయిందా|చేశారా|చేసారా)`,
      `(?:enduku|evaru|ela)(?: \\w+){0,3} ${TE_CANCEL_LATIN} (?:ches(?:aa?\\w*|indi|ina\\w*)|chest?h?unn\\w*|ayy?\\w*|aindi)`, `${TE_CANCEL_LATIN} enduku (?:ches(?:aa?\\w*|indi)|ayy?\\w*|aindi)`, `${TE_CANCEL_LATIN} (?:ayy?i?ndaa?|aindaa?|ayipoyindaa?|chesaa?raa?)`],
    missed: ['(?:ఆర్డర్|పార్సిల్|పార్శిల్|పార్సెల్|సామాను)(?: (?:ఇంకా|నాకు))* (?:రాలేదు|అందలేదు)', '(?<!(?:మెసేజ్|లింక్|ఓటీపీ|కాల్|ఫోన్|డబ్బులు) )(?:ఇంకా|నాకు)(?: ఇంకా)? (?:రాలేదు|అందలేదు)', 'డెలివరీ (?:ఇంకా )?(?:కాలేదు|అవ్వలేదు|అవలేదు|చేయలేదు|రాలేదు)',
      '(?:order|parcel)(?: (?:inka|naa?ku))* (?:raa?ledu|andaledu)', '(?<!\\b(?:message|msg|link|otp|call|phone|dabbulu) )(?:inka|naa?ku)(?: inka)? (?:raa?ledu|andaledu)', 'delivery (?:inka )?(?:kaa?ledu|avv?aledu|cheyy?aledu|raa?ledu)',
      'ఎవర(?:ూ|ు)(?: ఇంకా)? రాలేదు', '(?:డెలివరీ|కొరియర్) (?:బాయ్|అతను) రాలేదు', '(?:ఇంట్లో|ఇంటి దగ్గర)(?: (?:ఎవరూ|ఎవరు|నేను))? (?:లేను|లేము|లేరు|లేడు|ఉండను|ఉండము)', 'evaru+ raa?ledu', 'delivery boy raa?ledu', '(?:intlo|inti daggara)(?: (?:evaru+|nenu))? (?:lenu|lemu|leru|undanu)'],
    anyTime: ['ఎప్పుడైనా', 'ఎప్పుడు (?:వచ్చినా|అయినా)', 'ఏ (?:రోజైనా|సమయమైనా|టైమైనా|రోజు అయినా)', '(?:త్వరగా|తొందరగా) (?:పంపండి|తీసుకురండి|రండి)', 'వెంటనే', '^[^\\p{L}]*ఇప్పుడ(?:ు|ే)[^\\p{L}\\p{M}]*$', 'eppudaina', 'eppudu (?:vachina|ayina)', 'e+ rojaina', '(?:th?varaga|th?waraga|thondaraga) (?:pampandi|tee?suk\\w*|randi)', 'ventane'],
    now: ['ఇప్పుడ(?:ు|ే)', 'ippudu'],
    anyDay: ['(?:ఫోన్|మొబైల్) (?:ఆఫ్|స్విచ్|సైలెంట్)', '(?:ఆఫీస|ఇంట్ల)\\S*(?: \\S+)? ఉన్నా', '(?:ఊళ్ళో|ఊళ్లో|ఊర్లో|ఊరిలో) (?:లే|ఉండ)', '(?:oollo|oorlo|oorilo|vullo) (?:lenu|lemu|undanu)', 'phone (?:off|switch\\w*)(?: \\w+)? (?:undi|ayindi|aindi)', '(?:ఆర్డర్|పార్సిల్|పార్శిల్|పార్సెల్) ఎక్కడ', 'ఎప్పుడు (?:వస్తుంది|వస్తారు|డెలివరీ|ఇస్తారు)', '(?:order|parcel) ekkada', 'eppudu (?:vast\\w*|deliver\\w*|istaru)'],
    received: ['(?:ఆర్డర్|పార్సిల్|పార్శిల్|పార్సెల్)(?: (?:ఇప్పటికే|నాకు))? (?:వచ్చేసింది|వచ్చింది|అందింది)', '(?<=^\\s*(?:(?:ఇప్పటికే|నాకు)\\s+)*)(?:అందింది|వచ్చేసింది)', 'డెలివరీ (?:అయిపోయింది|అయింది|అయ్యింది)', '(?:order|parcel)(?: (?:ippatike|naku|naaku|already))? (?:vachh?indi|vachh?esindi|andindi)', 'delivery (?:ayy?indi|ayipoyindi)'],
    exchange: ['ఎక్స్(?:ఛే|చే)ంజ్ (?:చేయండి|చెయ్యండి|చేయాలి|కావాలి)', 'exchange (?:chey?y?andi|chey?y?ali|kaa?vaa?li)'],
    orderNoun: ['ఆర్డర్', 'పార్శిల్', 'పార్సెల్', 'పార్సిల్', 'సామాను', 'డెలివరీ'],
    abuse: ['వెధవ', 'ఎదవ', 'vedh?ava\\w*', 'yedh?ava\\w*'],
    complaint: ['పనికిమాలిన', 'దొంగ', 'చెత్త', 'బుద్ధి లేద', '(?:సర్వీస్|డెలివరీ)(?: \\S+)? (?:బాలేదు|బాగాలేదు|బాగోలేదు)', 'panikimaalina', 'chett?a', 'donga\\w*'],
    aimed: ['మీరు', 'మీకు', 'మీ వల్ల', 'నువ్వు', 'meeru', 'meeku', 'mee valla', 'nuvvu'],
    trouble: ['(?:రాంగ్|తప్పు) (?:నంబర్|నెంబర్)', 'నా ఆర్డర్ కాదు', '(?:ఎక్కువ|ఎక్స్ట్రా) డబ్బు', 'దురుసు', 'అమర్యాద', 'na+ order ka+du', '(?:extra|ekkuva) dabb?u\\w*'],
    paid: ['కట్టేశా', 'కట్టేసా', 'కట్టాను', 'చెల్లించేశా', 'చెల్లించాను', 'పే చేశా', 'పే చేసా', 'పేమెంట్ (?:చేశా|చేసా|అయి|అయ్యి)', 'katt(?:e+sa|aa?nu)\\w*', 'pay ches(?:a|aa)\\w*', 'payment (?:ches(?:a|aa)|ayy?i)\\w*'],
    cash: ['(?:క్యాష్|డబ్బులు|డబ్బు|నగదు) (?:ఇప్పుడు )?(?:(?:రెడీ|సిద్ధం)(?!\\S* (?:లే|కా))|ఉంది|ఉన్నాయి|ఇస్తా)', '(?:cash|dabb?u(?:lu)?) (?:ippudu )?(?:ready(?! (?:ga )?(?:le|ka))|undi|unnayi|ist?h?a\\w*)'],
    asksAbout: ['మీరు ఎవరు', 'ఎవరు మీరు', 'ఎవరండి', '(?:ఏ|ఏం|ఏమి) ఆర్డర్', 'ఎంత (?:కట్ట|ఇవ్వ|చెల్లించ|డబ్బు|అమౌంట్)', '(?:ధర|అమౌంట్|డబ్బు|డబ్బులు|మొత్తం|రేటు) ఎంత', 'మోసం', 'ఫ్రాడ్', 'స్కామ్', 'నా (?:నంబర్|నెంబర్) (?:ఎలా|ఎవరు|మీకు)', '^[^\\p{L}]*(?:నమస్తే|నమస్కారం|హలో)[^\\p{L}\\p{M}]*$',
      'meeru evaru', 'evaru meeru', 'na+ number (?:ela|evaru|meeku)', '(?:e|ye|em) order', '(?:amount|dabb?u(?:lu)?|rate) e(?:n|m)th?a', 'e(?:n|m)th?a (?:kattali|ivvali|amount|dabb?u\\w*)', 'mosam'],
    change: ['మార్చ(?!ి)', 'మార(?:ింది|ాల)', 'maa?rch(?:a|u)\\w*', 'maa?rindi'], other: ['వేరే', 'ఇంకో ', 'మరో ', 'కొత్త', 'vere', 'inko', 'kotth?a', 'kotha'], dayWord: ['రోజు', 'తేదీ', 'roju'], timeWord: ['సమయం', 'టైమ్', 'టైం', 'samayam'],
    newDay: ['వాయిదా', 'vaa?yida\\w*'], addressOff: ['తప్పు', 'మార(?:ింది|ాం)', 'పాత', 'thappu', 'tappu', 'paa?tha'], moved: ['ఇల్లు మార', 'illu maa?r\\w*'],
    sameAddress: ['(?:అడ్రస్|చిరునామా) (?:కరెక్ట్|సరైన|సరిగ్గా(?:నే)? ఉంది|అదే)', 'అదే (?:అడ్రస్|చిరునామా)', 'ఏ (?:అడ్రస్|చిరునామా)', 'address (?:correcte?|ade|sarigg?a undi)', 'ade address'],
    discount: ['డిస్కౌంట్', 'తగ్గింపు', 'రీఫండ్', 'ఉచిత', 'ఫ్రీ', 'ధర తగ్గించ', '(?:ఛార్జ్|చార్జ్|ఛార్జీ|చార్జీ) లేకుండా', 'క్యాష్ ?బ్యాక్',
      'charge lekunda', 'free ga', 'dhara thaggi\\w*'],
    refuse: ['తీసుకోను', 'తీసుకోము', 'th?(?:ee|i)suko(?:nu|mu)', 'ఆర్డర్ (?:చేయలేదు|చెయ్యలేదు|పెట్టలేదు)', 'వద్దు', 'వెనక్కి (?:పంప|తీసుక|ఇచ్చ)', 'తిరిగి (?:పంప|ఇచ్చ|తీసుకె)', 'వాపస్', 'అక్కర(?:్|)లేదు', 'అవసరం లేదు', '(?:సెల్లర్|విక్రేత)\\S* పంప', 'రిటర్న్', 'క్యాన్సిల్', 'రద్దు',
      'vaddu', 'order (?:cheyy?aledu|pettaledu)', '(?:return|cancel) chey\\w*', 'venakki (?:pamp|tee?suk)\\w*', 'th?irigi (?:pamp|ichh?)\\w*', 'vaa?pas (?:pamp|tee?suk|ivv|chey)\\w*', 'akkar(?:a|)?ledu', 'avasaram ledu'],
    payOnline: ['ఆన్ ?లైన్', 'యూపీఐ', 'యుపిఐ', 'లింక్', 'ఫోన్ ?పే', 'గూగుల్ ?పే', 'జీ ?పే', 'పేటీఎం', 'కార్డ్', 'కార్డు',
      'online ?lo', 'online(?:lo)? kad\\w*'],
    wantIt: ['కావాలి', 'రండి', 'ఉంచుకుంటా', 'పెట్టుకుంటా', 'raa?ndi', 'unchukunt\\w*', 'పంపండి', 'తీసుకుంటాను', 'తీసుకుంటా', 'డెలివరీ చేయండి', 'తీసుకురండి', 'తెచ్చి ఇవ్వండి',
      'kaa?vaa?li', 'pampandi', 'teesukunta(?:nu)?', 'deliver cheyy?andi', 'teesukurandi'],
    today: ['ఈ ?రోజ(?:ు|ే)', 'ఇవాళ', 'ఇవ్వాళ', 'నేడు', 'ee ?roju', 'ivv?aa?la'],
    tonight: ['ఈ ?రోజు రాత్రి', 'ఈ రాత్రి', 'ఇవాళ రాత్రి', 'ivv?aa?la raa?tri'],
    tomorrow: ['రేప(?:ు|ే)', 'రేపటి', 'repu', 'repati'],
    dayAfter: ['ఎల్లుండి', 'ellundi'],
    inDays: ['(\\d) రోజు'], nextWeek: ['వచ్చే వారం', 'తర్వాతి వారం', 'vach+h?e va+ram'],
    morning: ['ఉదయం', 'ఉదయాన్నే', 'పొద్దున', 'పొద్దున్న', 'udayam', 'podd?unn?a\\w*'],
    afternoon: ['మధ్యాహ్నం', 'మధ్యాన్నం', 'మద్యాహ్నం', 'ma(?:dh|d)yaa?(?:h|n)?nam'],
    evening: ['సాయంత్రం', 'సాయంకాలం', 'రాత్రి', 'saa?yan?(?:t|th)ram', 'saa?yamtram', 'raa?tri'],
    // Stems: "గురువార" matches గురువారం, గురువారానికి.
    weekdays: [['ఆదివారం', 'aadi' + VAARAM], ['సోమవారం', 'soma' + VAARAM], ['మంగళవారం', 'mangala' + VAARAM], ['బుధవారం', 'budha' + VAARAM],
      ['గురువారం', 'guru' + VAARAM], ['శుక్రవారం', '(?:s|sh)ukra' + VAARAM], ['శనివారం', '(?:s|sh)ani' + VAARAM]],
    months: [['జనవరి'], ['ఫిబ్రవరి'], ['మార్చి'], ['ఏప్రిల్'], ['మే'], ['జూన్'], ['జూలై'], ['ఆగస్టు'], ['సెప్టెంబర్'], ['అక్టోబర్'],
      ['నవంబర్'], ['డిసెంబర్']],
    nearBefore: [],
    nearAfter: ['దగ్గర', 'పక్కన', 'ఎదురుగా', 'వెనుక', 'వెనకాల', 'daggara', 'pakkana', 'eduruga', 'venakaala'],
    besideWord: ['పక్కన', 'ఎదురుగా', 'వెనుక', 'వెనకాల', 'pakkana', 'eduruga', 'venakaala'],
    pinCue: ['పిన్ ?కోడ్', 'పిన్'],
    addressCue: ['అడ్రస్', 'చిరునామా', 'ఫ్లాట్', 'ఇంటి నెం'],
    dateWord: ['(?:వ )?తేదీ', 'న'],
    houseWord: ['ఇంటి నెం\\.?', 'ఇంటి నంబర్', 'ఇల్లు నెం\\.?', 'డోర్ నెం\\.?', 'ఫ్లాట్', 'ప్లాట్', 'నెం\\.?'],
    streetWord: ['వీధి', 'రోడ్డు', 'రోడ్', 'నగర్', 'కాలనీ', 'బస్తీ', 'veedhi', 'basti'],
    selfPlace: ['మా ఇంటి', 'మా ఇల్లు', 'నా ఇంటి', 'maa inti', 'maa illu'],
    unsure: ['ఏంటి', 'ఏమిటి', 'ఎందుకు', 'ఎలా', 'ఎవరు', 'అర్థం కాలేదు', 'తెలియదు', 'తెలీదు', 'enti', 'emiti', 'enduku', 'ela', 'evaru',
      'ardham kaa?ledu', 'teliyadu', 'teledu'],
    beforeCue: ['ముందు', 'ముందే', 'mundu'],
    byCue: ['లోపు', 'లోపల', 'వరకు', 'lopu', 'lopala', 'varaku'],
    busyWord: ['ఆఫీస్', 'ఆఫీసు', 'పని', 'బిజీ', 'బయట', 'కాలేజ్', 'కాలేజీ', 'స్కూల్', 'డ్యూటీ', 'షిఫ్ట్', 'క్లాస్', 'మీటింగ్', 'pani', 'bayata'],
    dropOff: ['గేట్', 'సెక్యూరిటీ', 'వాచ్ ?మెన్', 'వాచ్ ?మన్', 'పక్కింటి', 'రిసెప్షన్', '(?:కి|కు) ఇవ్వండి', 'దగ్గర ఇవ్వండి',
      '(?:ki|ku) ivv?andi', 'daggara ivv?andi'],
    refuseReason: ['డ్యామేజ్', 'పాడై', 'విరిగి', 'చిరిగి', 'తప్పు (?:సైజ్|ఐటమ్|వస్తువు|ఆర్డర్)', 'ఆలస్య', 'లేట్', 'ఇప్పటికే కొన్నా', 'బయట కొన్నా',
      'వేరే చోట కొన్నా', 'ధర ఎక్కువ', 'damage ayy?\\w*', 'late ayy?\\w*', '(?:already|ippatike) (?:\\w+ )?konn\\w*', 'bayata konn\\w*'],
    human: [TE_WHO + '\\S*(?: \\S+){0,2}? (?:మాట్లాడ|మాట్లాడు)(?!ి(?!ం)|ల|క|ొ|వ|ాలని లేదు)\\S*', TE_WHO + '\\S*(?: \\S+)? కనెక్ట్', '(?:మనిషి|ఏజెంట్|మేనేజర్|కస్టమర్ ?కేర్) కావాలి',
      'కస్టమర్ ?(?:కేర్|సర్వీస్) (?:నంబర్|నెంబర్)', 'ఎవరైనా ఉన్నారా', TE_WHO_LATIN + '\\w*(?: \\w+){0,2}? maa?th?laa?d(?!i\\b|aledu|alenu|akandi|oddu)\\w*',
      TE_WHO_LATIN + '\\w*(?: \\w+)? connect che\\w*', '(?:agent|manager|human|manishi|customer ?care) kaa?vaa?li'],
    callMe: ['(?:కాల్|ఫోన్) (?:బ్యాక్ )?(?:చేయండి|చెయ్యండి|చేస్తారా|చేయించ|చేయగలరా|చెయ్యగలరా)', '(?:call|phone)(?: back)? che(?:y|yy)?(?:andi|i|stara|inchandi)'],
    callCue: ['ముందు', 'ముందే', 'వచ్చ', 'వస్తే', 'రాగానే', 'డెలివరీ (?:బాయ్|అతను)', 'కొరియర్', 'mundu', 'vach\\w*', 'vaste', 'raa?gaa?ne'],
    botWord: [],
    holidays: { '12-25': ['క్రిస్మస్', 'క్రిస్ట్మస్'], '01-01': ['కొత్త సంవత్సరం', 'న్యూ ఇయర్'] },
    afterCue: ['తర్వాత', 'తరువాత', 'తర్వాతే', 'tarv?aa?ta', 'taruvaa?ta', 'tarwa?tha'],
    atCue: [],
    negPre: [],
    negPost: ['వద్దు', 'కాదు', 'లేదు', 'కుదరదు', 'అవ్వదు', 'తీసుకోను', 'తీసుకోము', 'vaddu', 'kaa?du', 'ledu', 'kudaradu', 'avvadu', 'th?(?:ee|i)suko(?:nu|mu)'],
    nameIntro: ['నా పేరు', 'మా (?:అన్న|తమ్ముడు|అక్క|చెల్లి|ఆవిడ|ఆయన|నాన్న|అమ్మ|అబ్బాయి|అమ్మాయి)', 'naa peru'],
    numberWords: ['సున్నా', 'ఒకటి', 'రెండు', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది'],
    hours: [['ఒకటి', 'ఒంటి'], ['రెండు'], ['మూడు'], ['నాలుగు'], ['ఐదు', 'aidu'], ['ఆరు'], ['ఏడు'], ['ఎనిమిది', 'enimidi'], ['తొమ్మిది'], ['పది'], ['పదకొండు'], ['పన్నెండు']],
    promise: ['డిస్కౌంట్', 'తగ్గింపు', 'ఉచిత', 'గ్యారంటీ', 'హామీ', 'రీఫండ్', 'క్యాష్ ?బ్యాక్'],
  },
  t: {
    greet_friendly: 'నమస్తే {name}',
    greet_formal: 'నమస్కారం {name} గారు',
    open_CUSTOMER_NOT_REACHABLE: '{greet}, ఇది {brand} డెలివరీ సపోర్ట్. ఆర్డర్ {awb} కోసం మా కొరియర్ మిమ్మల్ని సంప్రదించలేకపోయారు. ఇంకోసారి ఎప్పుడు రావాలి? ఒక రోజు ({days}) మరియు సమయం చెప్పండి: ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం. మెసేజ్‌లు ఆపడానికి STOP అని పంపండి.',
    open_FUTURE_DELIVERY_REQUESTED: '{greet}, ఇది {brand} డెలివరీ సపోర్ట్. ఆర్డర్ {awb}-ను తర్వాత డెలివరీ చేయమని మీరు అడిగారు. మీకు ఏ రోజు ({days}), ఏ సమయం (ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం) వీలవుతుంది? మెసేజ్‌లు ఆపడానికి STOP అని పంపండి.',
    open_ADDRESS_ISSUE: '{greet}, ఇది {brand} డెలివరీ సపోర్ట్. ఆర్డర్ {awb} కోసం మా కొరియర్‌కు మీ అడ్రస్ దొరకలేదు. దయచేసి మీ ఇంటి/ఫ్లాట్ నంబర్ మరియు వీధి, దగ్గర్లో ఉన్న ఒక ల్యాండ్‌మార్క్, పిన్‌కోడ్ పంపండి. మెసేజ్‌లు ఆపడానికి STOP అని పంపండి.',
    open_COD_NOT_READY: '{greet}, ఇది {brand} డెలివరీ సపోర్ట్. ఆర్డర్ {awb} (₹{amount}) కోసం క్యాష్ సిద్ధంగా లేదు. మీరు ఆన్‌లైన్‌లో చెల్లించవచ్చు, లేదా కొత్త రోజు మరియు సమయం ఎంచుకోవచ్చు. మీకు ఏది కావాలి? మెసేజ్‌లు ఆపడానికి STOP అని పంపండి.',
    open_CUSTOMER_REFUSED: '{greet}, ఇది {brand} డెలివరీ సపోర్ట్. ఆర్డర్ {awb}-ను మీరు తీసుకోలేదని మా కొరియర్ నమోదు చేశారు. ఈ ఆర్డర్ మీకు ఇంకా కావాలా? మెసేజ్‌లు ఆపడానికి STOP అని పంపండి.',
    q_CUSTOMER_NOT_REACHABLE: 'ఏ రోజు, ఏ సమయంలో (ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం) డెలివరీ చేయాలి?',
    q_FUTURE_DELIVERY_REQUESTED: 'ఏ రోజు, ఏ సమయంలో (ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం) డెలివరీ చేయాలి?',
    q_ADDRESS_ISSUE: 'దయచేసి మీ ఇంటి/ఫ్లాట్ నంబర్ మరియు వీధి, దగ్గర్లో ఉన్న ఒక ల్యాండ్‌మార్క్, పిన్‌కోడ్ పంపండి.',
    q_COD_NOT_READY: 'ఆన్‌లైన్‌లో చెల్లిస్తారా, లేదా కొత్త డెలివరీ రోజు మరియు సమయం ఎంచుకుంటారా?',
    q_CUSTOMER_REFUSED: 'ఈ ఆర్డర్ మీకు ఇంకా కావాలా?',
    ask_day: 'ఏ రోజు రావాలి? {days} రోజుల్లో డెలివరీ చేయగలం.',
    ask_slot: '{date} రోజున ఏ సమయం కావాలి: {slots}?',
    ask_day_slot: 'కొరియర్ ఎప్పుడు రావాలి? {days} రోజుల్లో ఉదయం, మధ్యాహ్నం లేదా సాయంత్రం డెలివరీ చేయగలం.',
    ask_line1: 'దయచేసి మీ ఇంటి/ఫ్లాట్ నంబర్ మరియు వీధి పంపండి.',
    ask_landmark: 'దయచేసి మీ ఇంటి దగ్గర ఉన్న ఒక ల్యాండ్‌మార్క్ పంపండి.',
    ask_pincode: 'దయచేసి మీ 6 అంకెల పిన్‌కోడ్ పంపండి.',
    bad_pincode: '{pincode} సరైన 6 అంకెల పిన్‌కోడ్ కాదు. దయచేసి సరైన పిన్‌కోడ్ పంపండి.',
    not_serviceable: 'క్షమించండి, పిన్‌కోడ్ {pincode}కు మేము డెలివరీ చేయము. దయచేసి సరిచూసి సరైన పిన్‌కోడ్ పంపండి.',
    sunday: 'ఆదివారం డెలివరీ ఉండదు. బదులుగా {alt} రాగలం.',
    too_far: '{last} వరకు మాత్రమే డెలివరీ చేయగలం. బదులుగా {alt} రాగలం.',
    past_day: 'ఆ రోజు గడిచిపోయింది. బదులుగా {alt} రాగలం.',
    slot_passed: 'ఈరోజు {slot} సమయం ఇప్పటికే మొదలైంది. బదులుగా {alt} రాగలం.',
    confirm: 'దయచేసి కన్ఫర్మ్ చేయండి: {summary}. సరైనదైతే అవును అని పంపండి, లేదా ఏమి మార్చాలో చెప్పండి.',
    p_reattempt: '{date} {slot} డెలివరీ',
    p_address: 'కొత్త అడ్రస్ {address}',
    p_prepaid: 'క్యాష్ బదులు ఆన్‌లైన్ చెల్లింపు',
    p_rto: 'డెలివరీ రద్దు చేసి ఆర్డర్‌ను సెల్లర్‌కు తిరిగి పంపడం',
    addr: '{line1}, {landmark} దగ్గర, {city} {pincode}',
    addr_nolm: '{line1}, {city} {pincode}',
    done_reattempt: 'పూర్తయింది. మీ డెలివరీ {date}, {slot} సమయానికి షెడ్యూల్ అయింది.',
    done_address: 'పూర్తయింది. మీ అడ్రస్ ఇలా మార్చాము: {address}.',
    done_prepaid: 'పూర్తయింది. దయచేసి ఈ లింక్ ద్వారా చెల్లించండి: {link}',
    done_rto: 'పూర్తయింది. ఆర్డర్ సెల్లర్‌కు తిరిగి వెళ్తుంది, ఇంకోసారి డెలివరీ ప్రయత్నం ఉండదు.',
    ask_opt_out: 'ఈ ఆర్డర్ గురించి మేము మెసేజ్‌లు పంపకూడదా? అయితే STOP అని పంపండి.',
    done_optout: 'సరే, ఈ ఆర్డర్ గురించి ఇకపై మీకు మా నుండి మెసేజ్‌లు రావు.',
    finalising: 'ధన్యవాదాలు. కొరియర్‌తో దీన్ని ఖరారు చేస్తున్నాం, కన్ఫర్మ్ అయిన వెంటనే ఇక్కడ మెసేజ్ పంపుతాం.',
    write_failed: 'క్షమించండి, కొరియర్ సిస్టమ్ దీన్ని అంగీకరించలేదు. మా టీమ్ దీన్ని పరిశీలించి మిమ్మల్ని సంప్రదిస్తుంది.',
    already_booked: 'మీ డెలివరీ ఇప్పటికే {date}, {slot} సమయానికి షెడ్యూల్ అయింది.',
    already_prepaid: 'ఈ ఆర్డర్ ఇప్పటికే ఆన్‌లైన్ పేమెంట్‌లో ఉంది.',
    rto_already: 'ఈ ఆర్డర్ ఇప్పటికే సెల్లర్‌కు తిరిగి వెళ్తోంది. ఏదైనా మారితే మా టీమ్ మిమ్మల్ని సంప్రదిస్తుంది.',
    no_promise: 'క్షమించండి, ఈ ఆర్డర్ ధర లేదా చెల్లింపు నిబంధనలను నేను మార్చలేను. కొత్త డెలివరీ రోజు ఏర్పాటు చేయగలను, లేదా మీకు వద్దనుకుంటే ఆర్డర్‌ను తిరిగి పంపగలను.',
    sorry: 'ఇబ్బందికి క్షమించండి.',
    about: 'ఇది {brand} డెలివరీ సపోర్ట్. మీ ఆర్డర్: {item}. డెలివరీ అప్పుడు కట్టాల్సింది: ₹{due}.',
    our_address: 'మా దగ్గర ఉన్న అడ్రస్: {address}.',
    no_note: 'ఇక్కడ నుండి కొరియర్‌కు ఏమీ చెప్పలేను. రోజు, సమయం, అడ్రస్ మాత్రమే మార్చగలను.',
    other_city: 'పిన్‌కోడ్ {pincode} {city}ది కాదు. దయచేసి సరిచూసి సరైన పిన్‌కోడ్ పంపండి.',
    off_topic: 'క్షమించండి, నాకు సరిగ్గా అర్థం కాలేదు. మీ {brand} ఆర్డర్ డెలివరీ విషయంలో మాత్రమే నేను సహాయం చేయగలను. {question}',
    abuse: 'ఇబ్బందికి క్షమించండి. నేను ఇక్కడితో ఆపుతున్నాను. సహాయం కావాలంటే మా సపోర్ట్ టీమ్‌ను {ops} లో సంప్రదించండి.',
    ask_change: 'పర్వాలేదు. ఏమి మార్చాలి?',
    not_allowed: 'క్షమించండి, ఈ ఆర్డర్ కోసం ఇది ఇక్కడ చేయలేను. మీ అభ్యర్థనను మా టీమ్‌కు పంపాను.',
    reminder: '{brand} నుండి రిమైండర్: మీ ఆర్డర్ {awb} వేచి ఉంది. {question}',
    unsafe: 'ధన్యవాదాలు. దీన్ని మా టీమ్‌కు పంపాను, వారు ఇక్కడే జవాబు ఇస్తారు.',
    human: 'సరే. మీ చాట్‌ను మా టీమ్‌కు పంపాను, వాళ్లు ఇక్కడే రిప్లై ఇస్తారు.',
    handoff: 'క్షమించండి, నాకు సరిగ్గా అర్థం కాలేదు. మీ చాట్‌ను మా టీమ్‌కు అప్పగించాను, వారు ఇక్కడే జవాబు ఇస్తారు.',
    confirm_simple: 'దయచేసి అవును లేదా కాదు అని మాత్రమే పంపండి: {summary}?',
    choice_slot: 'సులువుగా ఉండేందుకు: {date} ఉదయానికి 1, మధ్యాహ్నానికి 2, సాయంత్రానికి 3 పంపండి. వేరే రోజు కావాలంటే చెప్పండి.',
    choice_cod: 'సులువుగా ఉండేందుకు: ఆన్‌లైన్‌లో చెల్లించడానికి 1, కొత్త డెలివరీ రోజు ఎంచుకోవడానికి 2 పంపండి.',
    choice_cr: 'సులువుగా ఉండేందుకు: ఆర్డర్ ఇంకా కావాలంటే 1, తిరిగి పంపాలంటే 2 పంపండి.',
    hint_line1: 'దయచేసి మీ ఇంటి/ఫ్లాట్ నంబర్ మరియు వీధి మాత్రమే పంపండి, ఉదాహరణకు: ఫ్లాట్ 12, ఎంజీ రోడ్.',
    hint_landmark: 'దయచేసి మీ ఇంటి దగ్గర ఉన్న ఒక ల్యాండ్‌మార్క్ మాత్రమే పంపండి, ఉదాహరణకు: పోస్ట్ ఆఫీస్ దగ్గర. ఏదీ లేకపోతే లేదు అని పంపండి.',
    hint_pincode: 'దయచేసి మీ 6 అంకెల పిన్‌కోడ్ మాత్రమే పంపండి, ఉదాహరణకు: 500001.',
  },
}

export const LANGS: Record<Lang, Pack> = { en, hinglish, hi, ta, te }
export type TemplateKey = keyof Pack['t']

// Default language when the NDR has no preference. Anything not listed gets English.
export const CITY_LANG: Record<string, Lang> = {
  chennai: 'ta', coimbatore: 'ta', madurai: 'ta', trichy: 'ta', tiruchirappalli: 'ta', salem: 'ta', tirunelveli: 'ta', vellore: 'ta',
  delhi: 'hinglish', 'new delhi': 'hinglish', noida: 'hinglish', gurugram: 'hinglish', gurgaon: 'hinglish', ghaziabad: 'hinglish',
  lucknow: 'hinglish', kanpur: 'hinglish', varanasi: 'hinglish', prayagraj: 'hinglish', agra: 'hinglish', meerut: 'hinglish',
  patna: 'hinglish', jaipur: 'hinglish', indore: 'hinglish', bhopal: 'hinglish', chandigarh: 'hinglish', dehradun: 'hinglish',
  // Hyderabad and Secunderabad are left out on purpose: many customers there read Urdu, Hindi or English rather than
  // Telugu, so the opener stays English and the first Telugu reply switches the chat to Telugu.
  vijayawada: 'te', visakhapatnam: 'te', vizag: 'te', guntur: 'te', nellore: 'te', tirupati: 'te', kakinada: 'te', rajahmundry: 'te',
  rajamahendravaram: 'te', kurnool: 'te', warangal: 'te', karimnagar: 'te', nizamabad: 'te', khammam: 'te', anantapur: 'te',
}

// The first two digits of a city's pincodes. An address with a pincode from elsewhere is in another city.
export const CITY_PIN: Record<string, string> = {
  delhi: '11', 'new delhi': '11', gurugram: '12', gurgaon: '12', chandigarh: '16', noida: '20', ghaziabad: '20', kanpur: '20', prayagraj: '21',
  lucknow: '22', varanasi: '22', dehradun: '24', meerut: '25', agra: '28', jaipur: '30', ahmedabad: '38', surat: '39', mumbai: '40', pune: '41',
  nagpur: '44', indore: '45', bhopal: '46', hyderabad: '50', secunderabad: '50', vijayawada: '52', visakhapatnam: '53', vizag: '53',
  bengaluru: '56', bangalore: '56', chennai: '60', madurai: '62', coimbatore: '64', kolkata: '70', patna: '80',
}

// Roman-script words that tell Hinglish from English when the customer writes in Latin letters.
export const HINGLISH_MARKERS = new Set(('hai hain nahi nahin nhi kal parso parson karo kar chahiye mujhe mera meri aap tum kya kyun haan ' +
  'theek thik bhej bhejo aaj subah shaam sham dopahar ghar wapas galat sahi bhai bhaiya ji kab abhi wala hoon tha thi mein ko se ka ke ki ' +
  'liye pe par toh mat band bata batao lena dena paisa paise pehle phir lunga loonga accha acha mila').split(' '))
// Romanised Tamil words, so a customer writing "naalaiku kaalai vaanga" is answered in Tamil.
export const TAMIL_MARKERS = new Set(('naalai nalai naalaiku nalaiku naalaikku nalaikku kaalai kalai kaalaila kaalaiyila madhiyam mathiyam ' +
  'saayangalam sayangalam saayanthiram maalai vaanga vanga varunga konduvaanga seri sari aama aamaa aamam illa illai vendam vendaam venam ' +
  'venum vendum enakku pannunga panunga anupunga anuppunga pannalama puriyala enna inniku innaiku indru pakkathula pakkathil ' +
  'vyazhakizhamai velli sani anupadheenga anupatheenga illinga seringa innum varala varalai kidaikkala eppo yaarum').split(' '))
// Romanised Telugu (Tenglish). Words both languages write the same way ("anna", "ok") are in neither list.
export const TELUGU_MARKERS = new Set(('repu ellundi ivala ivvala eeroju podduna poddunne udayam madhyahnam madhyaahnam madyanam sayantram ' +
  'saayantram sayankalam raatri ratri randi raandi pampandi pampu ivvandi ivandi cheyyandi cheyandi chestha chesta chestanu kavali kaavali ' +
  'vaddu avunu avnu sare sarenandi ledu kaadu kadu kudaradu naaku naku meeru nenu enti emiti enduku daggara pakkana untanu unta ardham ' +
  'kaaledu teliyadu inka konnanu kadatanu cheyyaledu guruvaaram sukravaaram shukravaaram budhavaaram sanivaaram somavaaram mangalavaaram ' +
  'aadivaaram gantalaki gantalaku tarvata taruvata varaku lopu andi alage thappakunda pampakandi aapandi aagandi marchali maarchali marchandi maarchandi vachindi evaru raledu raaledu andaledu avvaledu eppudu vastundi').split(' '))
export const ENGLISH_MARKERS = new Set(('the is it i please want deliver tomorrow my you me can will at to and of not this was am ' +
  'would could should come send order evening morning afternoon today address delivered').split(' '))
