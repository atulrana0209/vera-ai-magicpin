'use strict';
const BaseStrategy = require('./BaseStrategy');
const { label } = require('./facts');

class ReviewStrategy extends BaseStrategy {
  constructor() { super('review', ['review_theme_emerged', 'review_alert', 'rating_drop']); }

  compose(ctx) {
    const { trigger: t, merchant: m } = ctx;
    const p = t.payload || {};
    const last = p.previous_rating ?? t.previous_rating;
    const current = p.current_rating ?? t.current_rating ?? m.performance?.avg_rating;
    const theme = p.theme ? { ...m.review_themes.find(r => r?.theme === p.theme), ...p } :
      (t.kind !== 'rating_drop' && m.review_themes.find(r => r?.theme && r.sentiment === 'neg'));
    if (theme) {
      const issue = theme.theme === 'delivery_late' ? 'late delivery' : label(theme.theme);
      const fact = theme.occurrences_30d ? `${theme.occurrences_30d} reviews mentioned ${issue} in 30 days` : `A review mentioned ${issue}`;
      if (['pos', 'positive'].includes(theme.sentiment)) {
        return this.plan(ctx, fact, 'Want a short thank-you reply?',
          `“Thank you for the kind words about ${issue}. Everyone at ${m.identity.name} appreciates the feedback.”`,
          'Thank the reviewer for the specific positive feedback without disclosing customer details.');
      }
      const rising = theme.trend === 'rising' ? ' The issue is coming up more often.' : '';
      return this.plan(ctx, fact + '.' + rising, 'Want a short public reply?',
        `“Thanks for telling us about ${issue}. We’re sorry for the experience. Please message ${m.identity.name} privately with the date so the team can look into it.”`,
        'Acknowledge the specific feedback and offer a reply that keeps details private.');
    }
    if (!Number.isFinite(current)) {
      if (t.kind !== 'review_theme_emerged') { return null; }
      return this.plan(ctx, `I have a review alert for ${m.identity.name} but no comment text`,
        'Which issue are visitors mentioning most often?',
        'Share just the issue, leaving out names, phone numbers and order details. I can draft a public reply.',
        'Ask for the missing issue without assuming a negative review or inventing a rating.', { cta: 'open_ended' });
    }
    return this.plan(ctx, `Your rating ${Number.isFinite(last) ? 'went from ' + last + ' to' : 'is'} ${current}`,
      'Want a review response draft?', '“Thank you for the feedback. Please message us privately so our team can follow up.”',
      'Use the recorded rating without promising a recovery.');
  }
}
module.exports = new ReviewStrategy();
