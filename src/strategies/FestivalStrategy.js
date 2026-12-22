'use strict';

const BaseStrategy = require('./BaseStrategy');
const { activeOffer, date, slotTime, list, label, snapshot } = require('./facts');

class FestivalStrategy extends BaseStrategy {
  constructor() {
    super('festival', ['festival_upcoming', 'seasonal_boost', 'holiday_promo', 'ipl_match_today',
      'category_seasonal', 'local_news_event', 'weather_heatwave']);
  }

  compose(ctx) {
    const { merchant: m, trigger: t } = ctx;
    const p = t.payload || {};
    const place = m.identity.locality || m.identity.city || m.identity.name;
    if (t.kind === 'ipl_match_today' && p.match) {
      if (p.match_time_iso && Date.parse(p.match_time_iso) <= Date.parse(ctx.now)) { return null; }
      const when = slotTime(p.match_time_iso);
      const orders = m.customer_aggregate.delivery_orders_30d;
      const event = `${p.match}${when ? ' on ' + when : ''}${p.venue ? ' at ' + p.venue : ''}.`;
      const day = when && new Date(p.match_time_iso).toLocaleDateString('en-GB', {
        weekday: 'long', timeZone: 'Asia/Kolkata',
      });
      const report = list(ctx.category?.digest).find(d => d?.kind === 'seasonal' &&
        d.source && /IPL/i.test(d.title) && /Saturday/i.test(d.summary));
      const statistic = report?.summary?.match(/(?:restaurant )?covers down \d+(?:\.\d+)?% vs Saturday average/i)?.[0];
      const evidence = day === 'Saturday' && statistic ?
        `${report.source} reported ${statistic}. I’d prioritise pickup over a dine-in discount.` : '';
      const late = list(m.review_themes).find(r => r?.theme === 'delivery_late' && r.sentiment === 'neg');
      const history = orders ? `${orders} deliveries in 30 days` : '';
      const caution = late?.occurrences_30d ? `${late.occurrences_30d} reviews mentioning delays` : '';
      const reasons = [history, caution].filter(Boolean).join(' and ');
      const local = reasons ? `With ${reasons}, I’d suggest pickup before the toss.` : 'I’d suggest a pickup window before the toss.';
      return this.plan(ctx, `${event} ${evidence || local}`, `Want a pickup post for ${place}?`,
        `“Watching ${p.match}? Message ${m.identity.name} in ${place} before the toss to check the menu and a pickup time.”`,
        evidence ? 'Use the cited Saturday pattern only for a Saturday match.' :
          'Offer a pickup message without promising delivery before the match.', { detail: evidence ? report.source : undefined });
    }
    if (t.kind === 'category_seasonal') {
      const trends = list(p.trends).map(label).map(s => s.replace(' demand ', ' ')).filter(Boolean);
      if (!trends.length) { return null; }
      return this.plan(ctx, `${label(p.season) || 'Seasonal'} demand shifts — ${trends.slice(0, 3).join(', ')}`,
        `Want a shelf checklist for ${place}?`,
        `Check available stock and expiry dates against these demand changes before reordering — ${trends.join(', ')}. Confirm local demand first.`,
        'Use the supplied seasonal demand signals without inventing stock levels.');
    }
    if (['local_news_event', 'weather_heatwave'].includes(t.kind)) {
      const event = p.headline || p.title || (p.temperature_c && `${p.temperature_c}°C in ${p.city || place}`);
      if (!event) { return null; }
      return this.plan(ctx, event, `Want a customer update for ${place}?`,
        `“Planning a visit to ${m.identity.name}? Please check with us before travelling for current timings.”`,
        'Give visitors a way to verify current hours during the local event.');
    }
    const festival = p.festival || t.festival;
    const offer = activeOffer(m, ctx.now);
    if (!festival) {
      const subject = { gyms: 'class timings', restaurants: 'pickup hours', salons: 'booking times',
        pharmacies: 'opening hours', dentists: 'clinic hours' }[m.scope] || 'hours';
      return this.plan(ctx, snapshot(m), `Which festival should we plan ${place}’s ${subject} around?`,
        'Please share the date and service you want to feature so the draft can use your real details.',
        'Ask for the missing festival instead of inferring one from the calendar.', { cta: 'open_ended' });
    }
    const day = date(p.date);
    if (day && Date.parse(p.date) < Date.parse(ctx.now) && day !== date(ctx.now)) { return null; }
    const anchor = offer ? `Your current listing features “${offer.title}”.` : snapshot(m);
    return this.plan(ctx, `${festival}${day ? ' falls on ' + day : ' is ahead'}. ${anchor}`,
      `Want a ${festival} booking enquiry draft for ${place}?`,
      `“Planning ahead for ${festival}? Message ${m.identity.name} in ${place} with your preferred date to check ${m.scope === 'salons' ? 'salon appointments' : 'availability'} and current prices.”`,
      'Use the named festival and current listing without extending an offer into the future.',
      { hi: `${festival} ke liye enquiry draft bhejun?`, price: offer?.title });
  }
}

module.exports = new FestivalStrategy();
