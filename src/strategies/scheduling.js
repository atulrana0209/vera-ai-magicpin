'use strict';

const { clean, label, list, slotTime, activeOffer } = require('./facts');

const localParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', weekday: 'long', hour: 'numeric', hourCycle: 'h23',
});

function preference(iso, preferred) {
  const parts = Object.fromEntries(localParts.formatToParts(new Date(iso)).map(p => [p.type, p.value]));
  const day = parts.weekday.toLowerCase();
  const hour = Number(parts.hour);
  const weekend = day === 'saturday' || day === 'sunday';
  const period = hour >= 17 ? 'evening' : hour < 12 ? 'morning' : 'afternoon';
  const matches = [day, weekend ? 'weekend' : 'weekday', period];
  return Math.max(0, ...preferred.map(s => matches.filter(term => s.includes(term)).length));
}

// Rank in local business time. Keep the original instant as the slot ID.
// A stale weekday in a human-supplied label must never override the timestamp.
function orderedSlots(records, prefs, now) {
  const preferred = [prefs].flat().map(s => clean(s).toLowerCase()).filter(Boolean);
  const found = new Map();
  for (const record of list(records)) {
    const iso = clean(record?.iso);
    const at = Date.parse(iso);
    if (!(at > Date.parse(now)) || found.has(at)) { continue; }
    found.set(at, { iso, at, fit: preference(iso, preferred) });
  }
  return [...found.values()].sort((a,b) => b.fit - a.fit || a.at - b.at).map(s => s.iso);
}

// A service reminder may answer a price question only for the same service.
// "Deep cleaning" and "cleaning" are distinct, even though they share a word.
function servicePrice(merchant, service, now) {
  const canonical = s => clean(s).toLowerCase().replace(/^\d+[- ](?:month|week|year)s?\s+/, '')
    .replace(/^dental\s+/, '').trim();
  const wanted = canonical(label(service));
  if (!wanted) { return undefined; }
  const matches = list(merchant.offers).filter(o => {
    const title = clean(o?.title);
    return /₹\s*\d/.test(title) && canonical(title.split(/@|₹/)[0]) === wanted &&
      activeOffer({ offers: [o] }, now);
  });
  return matches.length === 1 ? clean(matches[0].title) : undefined;
}

function chooseSlot({ plan, conv, message, hi, intent, send }) {
  const shown = conv.opening.offered || [];
  const answer = clean(message).toLowerCase();
  const choice = answer.match(/^(?:option\s*)?([12])\b(?:\s*(?:please|pls|works|theek hai))?[.! ]*$/);
  const ordinal = choice ? Number(choice[1]) : /^(?:the )?(?:first|pehla)(?: one| slot)?[.! ]*$/.test(answer) ? 1 :
    /^(?:the )?(?:second|doosra|dusra)(?: one| slot)?[.! ]*$/.test(answer) ? 2 : 0;
  const requestTime = hi ? 'Aapko kaunsa din aur time suit karega?' : 'Which day and time would work better?';
  const available = iso => plan.choices.some(current => Date.parse(current) === Date.parse(iso));
  const propose = iso => {
    conv.pendingSlot = iso;
    return send(iso ? (hi ? `${slotTime(iso)} theek rahega?` : `Would ${slotTime(iso)} work?`)
      : requestTime, 'Ask for a suitable time without claiming a booking.', iso ? 'binary' : 'open_ended');
  };
  if (intent === 'reschedule') {
    return propose(plan.choices.find(iso => iso !== (conv.pendingSlot || shown[0])));
  }
  if (!shown.length && !conv.pendingSlot) {
    if (plan.slot) { return propose(plan.slot); }
    return null;
  }
  if (ordinal && !shown[ordinal - 1]) { return propose(plan.choices.find(iso => iso !== shown[0])); }
  if (intent === 'question') {
    const remaining = shown.filter(available).map(slotTime);
    if (!remaining.length) { return propose(plan.slot); }
    return send(hi ? `Available timings — ${remaining.join(' ya ')}. Booking ke liye team ki confirmation zaroori hai.`
      : `Available times — ${remaining.join(' or ')}. The team still needs to confirm a booking.`,
    'Restate current choices without inferring acceptance.');
  }
  const matches = shown.filter(iso => {
    const [date, time] = slotTime(iso).toLowerCase().split(', ');
    const text = answer.replace(/(\d)\s*(am|pm)\b/g, '$1 $2');
    const words = text.replace(/[^\p{L}\p{N}:]+/gu, ' ').trim();
    return ` ${words} `.includes(` ${date} `) || ` ${words} `.includes(` ${time} `);
  });
  let selected = shown[ordinal - 1] || (matches.length === 1 && matches[0]);
  if (!selected && intent === 'affirmative' && !/\d/.test(answer)) {
    selected = conv.pendingSlot || (shown.length === 1 && shown[0]);
  }
  if (!selected) {
    if (shown.length === 2 && shown.every(available)) {
      const options = `1) ${slotTime(shown[0])}  2) ${slotTime(shown[1])}`;
      return send(hi ? `Kaunsa time prefer karenge? ${options}` : `Which time do you prefer? ${options}`,
        'A yes alone cannot identify one of two choices.', 'open_ended');
    }
    return propose(plan.slot);
  }
  if (!available(selected)) {
    conv.pendingSlot = undefined;
    return send(hi ? `Pehle wala slot ab list mein nahi hai. ${requestTime}`
      : `That time is no longer listed. ${requestTime}`, 'Do not substitute a newly listed time.', 'open_ended');
  }
  conv.pendingSlot = undefined;
  return send(hi ? `${slotTime(selected)} aapki preference hai. Booking team ki confirmation ke baad final hogi.`
    : `Your preference is ${slotTime(selected)}. Please wait for confirmation from the team before visiting.`,
  'Acknowledge only the selected time, pending confirmation.');
}
module.exports = { orderedSlots, servicePrice, chooseSlot };
