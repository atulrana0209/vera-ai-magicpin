'use strict';
const BaseStrategy = require('./BaseStrategy');
const { activeOffer, date } = require('./facts');
class OfferStrategy extends BaseStrategy {
  constructor() { super('offer', ['offer_expiry', 'offer_launch', 'offer_expiring_soon']); }
  score(ctx) {
    const now = Date.parse(ctx.now) || Date.now();
    return super.score(ctx) || (ctx.merchant.offers.some(o => {
      const remaining = Date.parse(o?.valid_till) - now;
      return remaining > 0 && remaining < 3 * 86400000;
    }) ? 0.8 : 0);
  }
  compose(ctx) {
    const { merchant: m, trigger: t } = ctx;
    const id = t?.payload?.offer_id;
    const offer = activeOffer({ offers: m.offers.filter(o => !id || o?.id === id) }, ctx.now || new Date().toISOString());
    if (!offer) { return null; }
    const end = date(offer.valid_till || offer.expires_at);
    return this.plan(ctx, `“${offer.title}” is active${end ? ' until ' + end : ''}`,
      'Want a short reminder draft?', `“Ask ${m.identity.name} about ${offer.title}${end ? ' before ' + end : ''}. Message us to check availability.”`,
      'Use only the selected active offer and its supplied end date.', { price: offer.title });
  }
}
module.exports = new OfferStrategy();
