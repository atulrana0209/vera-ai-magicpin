'use strict';
const BaseStrategy = require('./BaseStrategy');
const { label, number, snapshot, pct } = require('./facts');

class RetentionStrategy extends BaseStrategy {
  constructor() { super('retention', ['renewal_due', 'winback_eligible', 'dormant_with_vera']); }

  compose(ctx) {
    const { merchant: m, trigger: t } = ctx;
    const p = t.payload || {};
    if (t.kind === 'renewal_due') {
      const days = p.days_remaining ?? m.subscription.days_remaining;
      const plan = p.plan || m.subscription.plan || 'subscription';
      const amount = Number.isFinite(p.renewal_amount) ? `₹${number(p.renewal_amount)}` : '';
      if (!Number.isFinite(days) || days < 0 || m.subscription.status === 'expired') { return null; }
      const when = days === 0 ? 'today' : `in ${days} ${days === 1 ? 'day' : 'days'}`;
      if (m.subscription.status === 'trial') {
        return this.plan(ctx, `Your trial ends ${when}. ${snapshot(m)}`, 'Want a checklist for deciding whether to continue?',
          'Review enquiries during the trial, compare them with your usual week and check the paid plan’s price and term before choosing.',
          'Use the trial end date without implying an automatic charge.');
      }
      if (days > 30 && !amount) {
        return this.plan(ctx, `Your ${plan} plan still has ${days} days left. ${snapshot(m)}`, 'Want a progress check instead of renewing early?',
          'Compare listing calls and enquiries across equal periods. Review what changed before deciding which profile updates to keep.',
          'The renewal event is early compared with the remaining term. Offer a progress review without urging payment.');
      }
      return this.plan(ctx, `Your ${plan} renewal is due ${when}${amount ? ' at ' + amount : ''}. ${snapshot(m)}`,
        'Want a renewal checklist?', `Review ${plan} in your account. Check the term, ${amount ? 'the quoted ' + amount + ' and ' : ''}the final total before confirming. No payment has been made.`,
        'Compare the remaining subscription term and quoted cost against current activity.', { price: amount });
    }
    if (t.kind === 'winback_eligible') {
      const days = p.days_since_expiry ?? m.subscription.days_since_expiry;
      if (!days) { return null; }
      const loss = p.perf_dip_pct < 0 ? ` Activity is down ${pct(p.perf_dip_pct)}.` : '';
      const lapsed = p.lapsed_customers_added_since_expiry;
      return this.plan(ctx, `Your plan expired ${days} days ago.${loss}${lapsed ? ' Another ' + lapsed + ' customers have lapsed.' : ''}`,
        'Want a reactivation draft for opted-in customers?',
        `“Hello from ${m.identity.name}. Thinking about your next visit? Tell us which day suits you and we can check times.”`,
        'Offer an opt-in draft based on the actual lapse period without attributing causation.');
    }
    const topic = label(p.last_topic);
    const elapsed = p.days_since_last_merchant_message;
    const since = elapsed ? `It’s been ${elapsed} days since we last spoke${topic ? ' about ' + topic : ''}.` : '';
    const count = m.customer_aggregate.lapsed_90d_plus;
    if (count) {
      return this.plan(ctx, `${since} ${count} customers haven’t visited in 90 days or more.`,
        'Want a gentle return-visit draft for those who opted in?',
        `“Hi from ${m.identity.name}. Thinking about your next visit? Send us a preferred day and we can check availability.”`,
        'Resume with the current lapse count. Give the owner a draft and keep outreach restricted to opted-in customers.');
    }
    const trend = m.performance?.delta_7d?.calls_pct;
    const topicLine = Number.isFinite(trend) && trend !== 0 ? `Calls are ${trend < 0 ? 'down' : 'up'} ${pct(trend)} over 7 days.` : '';
    const point = m.scope === 'restaurants' ? 'menu, hours and phone number' : 'hours and phone number';
    return this.plan(ctx, `${since} ${snapshot(m)} ${topicLine}`, `Want a quick check of the ${point}?`,
      `Open the listing as a visitor. Check the ${point} for ${m.identity.name}, then test the call button on a second phone.`,
      'Reopen the conversation with the latest figures and a specific listing check.');
  }
}
module.exports = new RetentionStrategy();
