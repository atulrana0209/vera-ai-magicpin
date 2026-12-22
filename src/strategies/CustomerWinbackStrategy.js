'use strict';

const BaseStrategy = require('./BaseStrategy');
const { clean, label, slotTime, date, list, hindi, language } = require('./facts');

const { orderedSlots, servicePrice } = require('./scheduling');
const scopes = new Map([
  ['recall_due', ['recall_reminders']],
  ['appointment_tomorrow', ['appointment_reminders']],
  ['appointment_reminder', ['appointment_reminders']],
  ['chronic_refill_due', ['refill_reminders']],
  ['trial_followup', ['program_updates', 'kids_program_updates', 'trial_followup']],
  ['wedding_package_followup', ['bridal_package_followup']],
  ['customer_lapsed_soft', ['winback_offers', 'promotional_offers']],
  ['customer_lapsed_hard', ['winback_offers', 'promotional_offers']],
  ['winback', ['winback_offers', 'promotional_offers']],
]);

class CustomerWinbackStrategy extends BaseStrategy {
  constructor() { super('customer_winback', scopes.keys()); }

  eligible({ customer: c, merchant: m, trigger: t, now }) {
    if (!c || c.merchant_id !== m.merchantId || t.customer_id !== c.customer_id) { return false; }
    const consent = c.consent || {};
    const prefs = c.preferences || {};
    if (!consent.opted_in_at || !(Date.parse(consent.opted_in_at) <= Date.parse(now)) ||
        consent.opted_out_at || consent.revoked_at || consent.opted_out || c.opted_out ||
        prefs.reminder_opt_in === false || !/^whatsapp(?:_via_(?:parent|son|guardian))?$/.test(prefs.channel || '')) {
      return false;
    }
    if (t.kind === 'chronic_refill_due' && m.scope !== 'pharmacies') { return false; }
    if (t.kind === 'wedding_package_followup' && m.scope !== 'salons') { return false; }
    if (c.identity?.age_band?.startsWith('child') && !['whatsapp_via_parent', 'whatsapp_via_guardian'].includes(prefs.channel)) {
      return false;
    }
    return (scopes.get(t.kind) || []).some(s => list(consent.scope).includes(s));
  }

  compose(ctx) {
    const { merchant: m, trigger: t, customer: c, now } = ctx;
    if (!c) {
      // Only a merchant-level aggregate can be used without identifying a customer.
      if (t.scope === 'customer' || t.customer_id) { return null; }
      const count = m.customer_aggregate?.lapsed_180d_plus ?? m.performance?.customer_aggregate?.lapsed_180d_plus ?? t.lapsed_count;
      if (!count) { return null; }
      return this.plan(ctx, `${count} customers are due for a follow-up review`,
        'Want a draft for those who opted in?', `“Hello from ${m.identity.name}. Is there a convenient time for a follow-up?”`,
        'Offer the merchant a draft without contacting customers.');
    }
    if (!this.eligible(ctx)) { return null; }
    const p = t.payload || {};
    const business = clean(m.identity.name);
    const name = clean(c.identity?.name);
    const hi = hindi(c.identity);
    const ta = language(c.identity).startsWith('ta');
    const rel = c.relationship || {};
    const channel = c.preferences.channel;
    const caregiver = channel !== 'whatsapp';
    const parent = name.match(/\(parent:\s*([^)]+)\)/i)?.[1];
    const who = caregiver ? (parent || '') : name;
    const greeting = [hi ? 'Namaste' : ta ? 'Vanakkam' : 'Hi', who].filter(Boolean).join(' ');
    const prefs = [c.preferences.preferred_slots].flat().map(label).join(' ').toLowerCase();
    const choices = orderedSlots(p.available_slots || p.next_session_options, c.preferences.preferred_slots, now);
    const offered = choices.slice(0, t.kind === 'recall_due' ? 2 : 1);
    const when = slotTime(offered[0]);
    const format = (fact, ask, next, options = {}) => {
      const params = [greeting, business, fact, ask];
      return {
        strategy: this.name, params, body: `${greeting}, ${business} here. ${fact} ${ask}`,
        reason: `The customer opted in to ${scopes.get(t.kind).find(s => c.consent.scope.includes(s)).replaceAll('_', ' ')}. Ask about ${label(t.kind)} without confirming a transaction.`,
        cta: options.cta || 'binary', next, suppression_key: t.suppression_key || t.id,
        slot: offered[0], offered, choices, ...options,
      };
    };
    const ask = when ? (hi ? `${when} ka slot theek rahega?` : `Would ${when} work?`)
      : (hi ? 'Kaunsa time theek rahega?' : 'What time would suit you?');
    const next = when ? (hi ? `${when} aapki preference hai. Team ki confirmation ke baad hi booking final hogi.`
      : `Your preference is ${when}. Please wait for confirmation from ${business} before visiting.`)
      : (hi ? 'Apna preferred din aur time bata dijiye. Team availability check karegi.' : 'Please share a day and time so the team can check availability.');
    switch (t.kind) {
      case 'recall_due': {
        const service = label(p.service_due || rel.services_received?.at(-1) || 'follow-up').replace(/^(\d+) month /, '$1-month ');
        const due = date(p.due_date);
        const fact = hi ? `Aapka ${service} reminder${due ? ' ' + due + ' ke liye' : ''} hai.`
          : `Your ${service} is due${due ? ' on ' + due : ''}.`;
        const pair = offered.length === 2;
        const times = offered.map((iso, i) => `${i + 1}) ${slotTime(iso)}`).join(' · ');
        const prompt = pair ? `${times}. ${hi ? '1 ya 2, kaunsa time theek rahega?' : 'Which works better, 1 or 2?'}` : ask;
        return format(fact, prompt, next, {
          cta: when && !pair ? 'binary' : 'open_ended',
          price: servicePrice(m, p.service_due, now),
          reason: `An opted-in ${service} reminder${due ? ' for ' + due : ''}. ${offered.length ? 'Offer available times in order of preference.' : 'Request a preferred time.'}`,
        });
      }
      case 'appointment_tomorrow':
      case 'appointment_reminder': {
        const appointment = p.appointment_at || p.appointment_iso || p.slot?.iso;
        if (appointment && !(Date.parse(appointment) > Date.parse(now))) { return null; }
        const at = slotTime(appointment) || (t.kind === 'appointment_tomorrow' ? (hi ? 'kal' : 'tomorrow') : '');
        if (!at || (!appointment && p.placeholder)) { return null; }
        return format(hi ? `Aapka appointment ${at} hai.` : `Your appointment is ${at}.`,
          hi ? 'Time theek hai?' : 'Does that time still work?', hi ? 'Shukriya, time change karna ho toh yahin batayein.' :
            'Thanks for confirming. Reply here if you need a different time.');
      }
      case 'chronic_refill_due': {
        const by = date(p.stock_runs_out_iso);
        if (!by && !p.last_refill) { return null; }
        const timing = by || date(p.last_refill);
        if (!timing) { return null; }
        const fact = hi ? (by ? `${timing} के लिए रीफ़िल रिमाइंडर है।` : `पिछला रीफ़िल ${timing} को था।`)
          : (by ? `A refill may be due by ${timing}.` : `The last refill was on ${timing}.`);
        const delivery = p.delivery_address_saved && list(c.consent.scope).includes('delivery_notifications');
        const morning = prefs.includes('morning');
        const msg = delivery ? (hi ? `क्या ${morning ? 'सुबह ' : ''}डिलीवरी की उपलब्धता जाँचें?`
          : `Would you like us to check ${morning ? 'morning ' : ''}delivery availability?`)
          : (hi ? 'क्या फ़ार्मासिस्ट से बात करना चाहेंगे?' : 'Would you like to check with the pharmacist?');
        const response = delivery ? (hi ? 'कृपया डिलीवरी के लिए समय बताएं। फ़ार्मासिस्ट स्टॉक और समय की पुष्टि करेंगे।'
          : 'What delivery time would suit you? The pharmacist will need to confirm stock and timing.')
          : (hi ? 'फ़ार्मासिस्ट से बात करने के लिए कौन-सा समय ठीक रहेगा?' : 'What time would suit you for a pharmacist call?');
        return format(fact, msg, response, { reason: 'An opted-in refill reminder. Keep medicine names and the saved address private.' });
      }
      case 'trial_followup': {
        const trial = date(p.trial_date);
        if (!trial || !when) { return null; }
        const topic = label(rel.services_received?.at(-1) || 'trial');
        return format(`Following the ${topic} on ${trial}, there’s another session on ${when}.`,
          ta ? 'Indha neram ungalukku sariyaa?' : 'Would that time work for you?', next);
      }
      case 'wedding_package_followup': {
        const wedding = date(p.wedding_date);
        if (!wedding) { return null; }
        const trial = date(p.trial_completed);
        const saturday = prefs.includes('saturday');
        const topic = /skin_prep/.test(p.next_step_window_open) ? 'skin prep' : 'bridal prep';
        return format(`Following your trial${trial ? ' on ' + trial : ''}, we can plan ${topic} for your ${wedding} wedding.`,
          `Would a ${saturday ? 'Saturday ' : ''}call with your stylist help?`,
          `Which ${saturday ? 'Saturday' : 'day'} and time would suit you for a planning call?`);
      }
      default: {
        if (!['lapsed_soft', 'lapsed_hard', 'churned'].includes(c.state)) { return null; }
        const days = p.days_since_last_visit;
        if (rel.last_visit && Date.parse(rel.last_visit) > Date.parse(now)) { return null; }
        const last = date(rel.last_visit);
        if (!days && !last) { return null; }
        const detail = days ? `It’s been ${days} days since your visit.` : `Your last visit was on ${last}.`;
        const invitation = m.scope === 'gyms' ? (prefs.includes('weekday evening')
          ? 'Would a gentle weekday evening session help you ease back in?' : 'Would you like a gentle return-to-training plan?')
          : 'Would you like to plan another visit?';
        const answer = m.scope === 'gyms' ? 'Start with a coach check-in to choose a comfortable pace. Which day suits you?'
          : 'Which day would you prefer for your next visit?';
        return format(hi && last ? `Aapki last visit ${last} ko thi.` : detail, hi ? 'Next visit plan karein?' : invitation,
          hi ? 'Kaunsa din aapke liye theek rahega?' : answer);
      }
    }
  }
}
module.exports = new CustomerWinbackStrategy();
