'use strict';
const BaseStrategy = require('./BaseStrategy');
const { activeOffer, snapshot, label, hindi, pct } = require('./facts');

class GrowthStrategy extends BaseStrategy {
  constructor() {
    super('growth', ['curious_ask_due', 'scheduled_recurring', 'gbp_unverified', 'competitor_opened', 'active_planning_intent']);
  }

  score(ctx) {
    const { currentCtr, peerMedianCtr } = ctx.merchant.metrics;
    return super.score(ctx) || (currentCtr < peerMedianCtr ? 0.7 : 0);
  }

  compose(ctx) {
    const { merchant: m, trigger: t } = ctx;
    const p = t.payload || {};
    const { name, locality, city } = m.identity;
    const area = locality || city || name;
    const offer = activeOffer(m, ctx.now);
    const service = offer?.title.split('@')[0].trim();
    const anchor = offer ? `Your current listing features “${offer.title}”.` : snapshot(m);
    switch (t.kind) {
      case 'gbp_unverified': {
        if (m.identity.verified === true || p.verified === true) { return null; }
        const via = label(p.verification_path);
        return this.plan(ctx, `${name} in ${area} is still unverified on Google.${via ? ' The listed options are ' + via + '.' : ''}`,
          'Want a short verification checklist?',
          `Check the name, address and phone number on the profile. Select an available verification method${via ? ' (' + via + ')' : ''} and follow the prompts in Google Business Profile. Keep any code private.`,
          'Use current verification status and available methods without forecasting traffic.');
      }
      case 'competitor_opened': {
        const other = p.competitor_name || 'A new competitor';
        const distance = Number.isFinite(p.distance_km) ? ` ${p.distance_km} km away` : ` near ${area}`;
        const praised = m.review_themes.find(r => r?.sentiment === 'pos' && r.occurrences_30d && r.theme);
        if (!p.their_offer && praised && offer) {
          const theme = label(praised.theme);
          return this.plan(ctx, `${other} opened${distance}. ${praised.occurrences_30d} reviews praised ${theme} in 30 days.`,
            `Want a post featuring “${offer.title}” at its current price?`,
            `“Thank you for the kind words about our ${theme}. Visiting ${area}? Ask ${name} about ${offer.title}.”`,
            'Use a verified review strength instead of guessing the competitor’s price.', { price: offer.title });
        }
        const comparison = p.their_offer ? ` Their listing shows “${p.their_offer}”.` : '';
        return this.plan(ctx, `${other} opened${distance}.${comparison} ${anchor}`, 'Want a post explaining your service without cutting prices?',
          `“Visiting ${name} in ${area}? ${offer ? 'Ask us about ' + offer.title + ' and what it includes.' : 'Message us for current services and prices.'}”`,
          'Separate the competitor’s listing from the merchant’s own offer.', { price: offer?.title });
      }
      case 'active_planning_intent': {
        const topic = label(p.intent_topic);
        const last = p.merchant_last_message || m.history?.findLast(h => h.speaker === 'merchant')?.body;
        if (/thali|corporate lunch/i.test(topic || last)) {
          const current = offer && /thali/i.test(offer.title) ? offer.title : '';
          const note = current ? `your retail offer is “${current}”. For office orders, try` : 'here’s a draft for the office lunch package';
          const draft = `“Team lunch in ${area} — send your headcount, address and lunch time for a thali quote.”`;
          return this.plan(ctx, `${note} — ${draft}`, 'Want a reply for the first bulk enquiry?',
            `“Thanks for contacting ${name}. What date and how many meals do you need? We’ll check kitchen capacity and confirm the total, including any delivery charge.”`,
            'The owner requested a corporate thali package. Supply the enquiry draft now and leave the bulk rate open.',
            { price: current ? `${current} is the listed retail offer. Confirm headcount and delivery costs before quoting a bulk rate.` : undefined });
        }
        if (/kids.*yoga|yoga.*kids/i.test(topic || last)) {
          const previous = m.history.findLast(h => h.speaker === 'vera' && /kids.*yoga/i.test(h.body || ''));
          const length = previous?.body.match(/\b\d+[- ]week\b/i)?.[0];
          const rate = m.customer_aggregate.trial_to_paid_pct;
          const plan = length ? `the proposed ${length} kids’ yoga camp` : 'a kids’ yoga camp';
          const anchor = Number.isFinite(rate) ? `at ${name}, ${pct(rate)} of trials convert to memberships.` : `For ${name}, start with a trial.`;
          return this.plan(ctx, `${anchor} I’d open ${plan} in ${area} with a parent-and-child taster before setting fees.`,
            'Want the parent invitation?',
            `“Interested in a kids’ yoga taster at ${name}, ${area}? Send us your preferred day and your child’s age group so we can plan suitable batches.”`,
            'Build on the proposed summer programme and invite parent interest before committing to fees or dates.');
        }
        if (!topic && !last) { return null; }
        return this.plan(ctx, `For ${topic || 'your request at ' + name}, I’d collect interest before setting a date or price`,
          'Want the enquiry draft?', `“Contact ${name} about ${topic || 'our next programme'} with your preferred timing and group size.”`,
          'Respond to the existing planning request with a concrete first draft.');
      }
      default: {
        const focus = { restaurants: 'dish', salons: 'service', gyms: 'class', pharmacies: 'product', dentists: 'service' }[m.scope] || 'service';
        const ask = hindi(m.identity) ? `Is hafte ${area} mein kis ${focus} ki demand sabse zyada hai?`
          : `Which ${focus} are people asking for most in ${area} this week?`;
        const services = m.offers.filter(o => activeOffer({ offers: [o] }, ctx.now)).slice(0, 2);
        if (services.length === 2 && !hindi(m.identity)) {
          const [first, second] = services.map(o => o.title);
          return this.plan(ctx, `This week, let’s feature either ${first} or ${second}`,
            `Which gets more enquiries in ${area}?`,
            `Choose the service customers ask about more often. I can use the listed price and invite booking enquiries for ${area}.`,
            'Give the owner a quick choice between two live services for the next post.',
            { cta: 'open_ended', options: [first, second] });
        }
        return this.plan(ctx, anchor || `I’m planning the next update for ${name}`, ask,
          `Use the most requested ${focus} as the headline for ${name}. Include a current price only after checking it.${service ? ' Your listing already features ' + service + '.' : ''}`,
          'Ask one current demand question tied to the merchant’s listing and locality.', { cta: 'open_ended' });
      }
    }
  }
}
module.exports = new GrowthStrategy();
