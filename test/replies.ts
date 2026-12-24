// Replies to "shall I do this?", by what was asked: a return, a slot, an address or online payment.
export const ASKED = {
  rto: 'cancel it', slot: 'tomorrow evening', addr: 'New address: Flat 4, MG Road, near City Mall, 400021', pay: 'pay online',
}
type Replies = Partial<Record<keyof typeof ASKED, string[]>>

// Each holds a yes word (or part of one) but is not a clear yes. A review found that all of these wrote.
export const UNCLEAR: Replies = {
  rto: [
    'not sure', 'ok but when will I get my refund?', 'haan le aao', "ok I'll keep it", 'haan rakh lunga', "ok don't", 'ok wait', 'yes?',
    'yes deliver', 'ok send it', 'yes the order is mine', 'yes I am at home', 'yes yes come', 'ok never mind', 'ok forget it', 'ok leave it',
    'ok then deliver', 'ok deliver', 'ok let me think', 'ok one minute', 'yes but I need to open it first', "I'm not sure", 'not sure yet',
    'right now I am busy', 'ok come', 'ok I will be home', 'all right who are you?', 'k?', 'ok I changed my mind', 'yes I ordered it',
    'yes this is my order', 'yes try again', 'yes, come again', 'haan ruko', 'theek hai ruko', 'ok rehne do', 'haan le aao bhai',
    'haan rakh lenge', 'haan laao', 'ok sochta hoon', 'haan order mera hai', 'haan ghar pe hoon', 'theek hai bhejo', 'ok bhejo',
    'haan bhejiye', 'haan dobara aao', 'हाँ रुको', 'ठीक है रुकिए', 'हाँ ले आओ', 'हाँ रख लूँगा', 'ठीक है सोचता हूँ', 'हाँ मैं घर पर हूँ',
    'हाँ दोबारा आओ', 'సరే ఆగండి', 'అవును ఉంచుకుంటాను', 'సరే ఆలోచిస్తాను', 'అవును ఇంట్లోనే ఉన్నాను', 'సరే మళ్ళీ రండి', 'సరే ఇంకోసారి రండి',
    'சரி இருங்க', 'சரி யோசிக்கிறேன்', 'ஆமா வீட்ல இருக்கேன்', 'sari wait pannunga',
    'ha ha ha', 'Ha, ha, ha!', 'ha ha ha ha ok', 'haha', 'hahaha', 'lol', 'हा हा हा', 'హా హా హా',
  ],
  slot: [
    'yes?', 'ok wait', 'yes but I will not be at home', 'haan par main ghar pe nahi hu', 'ok but I changed my mind', 'not sure',
    "yes don't come", 'ok but not evening', 'yes and I want a refund', 'yes if you give me a discount', 'ok stop',
    'ok then I will not take it', 'yes but I leave at 5', 'ok, but not at home then', 'I am not sure', 'ok I will not be there',
    'ok evening is bad', 'ok I am out of town', 'sure?', 'correct the date please', 'please confirm the date', 'confirm?',
    'which day did you confirm?', 'ok tell me the time', 'haan lekin kal nahi', 'haan lekin main bahar hoon', 'సరే కానీ ఇంట్లో ఎవరూ ఉండరు',
    'అవును కానీ రేపు కాదు', 'சரி ஆனா வீட்ல யாரும் இல்ல',
  ],
}

// More of the same, written before the rule was changed and first run after it: a check on messages the rule was not made for.
export const UNCLEAR_BLIND: Replies = {
  rto: [
    'fine, but who told you I refused?', 'sure, after I check with my husband', 'okay hold on a sec',
    'yes but only if the courier picks up today for free', 'right, so what happens to my money', 'I will say yes later',
    'cool story, bring my parcel', "yes or no? I don't get it", 'ok ask my brother first', 'yes I did receive your message',
    'great, now where is it', 'please confirm what you mean', 'ok so it is not cancelled?', "correct me if I'm wrong, it's coming today",
    'okay but I still need the shoes', 'ya whatever', 'haan par pehle product dikhao', 'theek se samjhao', 'haan boss sun raha hoon',
    'ji kaun bol raha hai', 'sahi bataun toh mujhe chahiye tha', 'haan soch ke batata hoon', 'thik hai par paise kab milenge',
    'chalo dekhte hain', 'haan woh mera hi parcel hai', 'ji main wait kar raha hoon', 'haan lekin wife se puch lun', 'kar do deliver yaar',
    'हाँ लेकिन पहले पैसे बताओ', 'ठीक है, सोचने दो', 'जी मैं अभी बाहर हूँ', 'हाँ मुझे सामान चाहिए', 'सही में? रुक जाओ ज़रा', 'హా ఒక్క నిమిషం',
    'సరే కానీ డబ్బులు ఎప్పుడు వస్తాయి', 'అవునా, ఎందుకు', 'సరే నేను మా ఆయనని అడిగి చెప్తా', 'అవును నాకు ఆర్డర్ కావాలి',
    'sare kani naaku parcel kavali', 'avunu nene order chesanu', 'சரி ஆனா பணம் எப்போ வரும்', 'ஆமா நான்தான் ஆர்டர் பண்ணேன்',
    'சரி, வீட்டுக்காரர் கிட்ட கேட்டு சொல்றேன்', 'ஆமாவா', 'seri aana enakku venum', 'aama naan order panninen',
  ],
  slot: [
    'ok if it rains then no', 'sure thing, but call the guard first', 'yes... actually hmm', 'okay who is the courier',
    "fine whatever, I'm travelling", 'right address?', "I'm okay with nothing you say", 'yes you people always say that', 'is it confirmed',
    'done waiting for you', 'perfect timing would be next week', 'ok but bring change for 500', "yes unless I'm at the hospital",
    'y u no come earlier', 'k but no evening', 'sure as hell not', 'haan agar boss ne chhutti di toh', 'theek nahi lag raha',
    'ha ha ha very funny', 'ji nahi', 'sahi time batao', 'haan magar gate band rahega', 'kar do lekin subah', 'chalega kya aapko',
    'हाँ पर शाम को मैं नहीं रहूँगा', 'ठीक है लेकिन परसों', 'जी, कौन सी तारीख?', 'సరేనా మీకు', 'సరే కానీ సాయంత్రం కుదరదు',
    'అవును కానీ నేను ఊర్లో లేను', 'ok kani repu kaadu', 'சரியா வருமா', 'சரி ஆனா சாயங்காலம் முடியாது', 'ஆமா ஆனா நான் ஊர்ல இல்ல',
    'ok aana naalaikku venaam',
  ],
  addr: [
    'yes but the flat number is wrong', 'ok that is my old address', 'sure, is Mumbai right?', 'haan lekin landmark galat hai',
    'right building, wrong floor', 'हाँ पर मकान नंबर बदलो', 'సరే కానీ ఇది పాత అడ్రస్', 'சரி ஆனா இது பழைய முகவரி', 'correct the landmark',
    'yes near which mall?',
  ],
  pay: [
    'ok but is it safe', "sure I'll think about it", 'haan par UPI nahi hai mere paas', 'ठीक है पर कैश ही दूँगा', 'సరే కానీ క్యాష్ ఇస్తాను',
    'சரி ஆனா கேஷ் தான் தருவேன்', 'yes if cash is not possible', 'right now my bank is down', 'okay what are the charges',
  ],
}

// Nothing but a clear yes: these must write the first time.
export const CLEAR: Replies = {
  slot: [
    'yes', 'yes please', 'haan ji kar do', 'ok done', 'yes, tomorrow evening', 'అవును', 'సరే అండి', 'ஆமாம்', '👍', '👍🏻', 'yes 🙏', 'ok thanks',
    'Yes, correct', 'haan sahi hai', 'haan ji', 'ji haan', 'ठीक है जी', 'हाँ जी कर दीजिए', 'जी हाँ, कल शाम', 'சரிங்க', 'ஆமாங்க',
    'சரி நாளைக்கு சாயங்காலம்', 'ok nga', 'సరే', 'అవునండి', 'సరే రేపు సాయంత్రం', 'sare andi', 'avunu andi', 'seri nga', 'aama',
    'yes confirm it', "yes that's right", "that's fine", "it's ok", 'ok sir', 'haan bhai', 'theek hai bhaiya', 'yes go ahead', 'confirm',
    'confirmed', 'yes confirmed thank you', 'sure, no problem', 'ok tomorrow evening is fine', 'haan kal shaam theek hai',
    'haan kal shaam ko bhej do', 'yes please deliver', 'yes I agree', 'yes i confirm', 'okay done thanks', 'YES!!!', 'yes.', 'Yes yes', 'okk',
    'k', 'ha', 'haan', 'haan haan', 'haan haan haan', 'bilkul', 'chalega', 'హా', 'ఓకే అండి', 'కన్ఫర్మ్ చేయండి', 'சரி அனுப்புங்க', 'ok anna', 'yes works for me',
    'yes, sounds good', 'perfect, thank you', 'yes 6 pm', 'yes tomorrow after 5', 'haan kal 6 baje', 'ok da', 'ஓகே',
    'ఓకే, రేపు సాయంత్రం రండి', 'yes that is correct', 'yes it is', 'haan wahi', 'yes bring it',
  ],
  rto: [
    'yes', 'yes please', 'yes cancel it', 'yes, please cancel the order', 'cancel kar do', 'haan cancel kar do', 'yes return it',
    'haan wapas kar do', 'हाँ वापस भेज दो', 'हाँ कैंसिल कर दो', 'ஆமா திருப்பி அனுப்புங்க', 'అవును', 'అవును, వెనక్కి పంపండి',
    'సరే క్యాన్సిల్ చేయండి', 'ஆமா கேன்சல் பண்ணுங்க', 'ok cancel', 'ok done', 'yes, send it back', '👍', "yes I don't want it",
    'ok cancel my order', 'sure cancel it please', 'haan ji return kar do', 'yes send it back to the seller', 'avunu cancel cheyandi',
    'aama cancel pannunga',
  ],
}
