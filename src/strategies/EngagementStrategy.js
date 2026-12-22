'use strict';

const BaseStrategy = require('./BaseStrategy');
const { clean, label, itemFor, number, pct, date, slotTime, finish, snapshot } = require('./facts');

class EngagementStrategy extends BaseStrategy {
  constructor() {
    super('engagement', ['research_digest', 'research_digest_release', 'category_research_digest_release',
      'industry_update', 'regulation_change', 'supply_alert', 'cde_opportunity', 'peer_benchmark',
      'milestone', 'milestone_reached', 'celebration', 'category_trend_movement']);
  }

  compose(ctx) {
    const { merchant: m, trigger: t, category } = ctx;
    const p = t.payload || {};
    const area = m.identity.locality || m.identity.city || m.identity.name;
    if (['milestone', 'milestone_reached', 'celebration'].includes(t.kind)) {
      const metric = p.metric === 'review_count' ? 'reviews' : label(p.metric);
      const n = p.value_now ?? m.performance?.[p.metric];
      const goal = p.milestone_value;
      if (!metric || !Number.isFinite(n) || !Number.isFinite(goal)) {
        const trend = m.performance?.delta_7d;
        if (!metric && trend?.views_pct > 0 && trend?.calls_pct < 0) {
          return this.plan(ctx, `${m.identity.name}’s views rose ${pct(trend.views_pct)} in 7 days, but calls fell ${pct(trend.calls_pct)}.`,
            'Should we make calls the next milestone?',
            `Start with the current figures. ${snapshot(m)} Check the phone link and track calls over the next equal period before setting a target.`,
            'A missing target makes a celebration premature. The divergence between views and calls suggests a useful metric.');
        }
        return this.plan(ctx, snapshot(m), 'Which milestone should we track next, views or calls?',
          'Choose a target and compare it with the same reporting window on your profile.',
          'The milestone has no target or value. Ask the owner which metric matters.', { cta: 'open_ended' });
      }
      const close = n < goal;
      const fact = close ? `${m.identity.name} has ${number(n)} ${metric}, just ${number(goal - n)} short of ${number(goal)}`
        : `${m.identity.name} has reached the ${number(goal)} mark with ${number(n)} ${metric}`;
      if (metric === 'reviews') {
        return this.plan(ctx, fact, close ? 'Want a one-line review request for your team?' : 'Want a thank-you post?',
          close ? `“Thanks for visiting ${m.identity.name}! What worked for you, and what could we improve? An honest review helps our team.”`
            : `“Thank you for ${number(n)} reviews. Everyone at ${m.identity.name} appreciates your feedback.”`,
          'Distinguish the actual review count from the target and offer a short, neutral draft.');
      }
      return this.plan(ctx, fact, 'Want the milestone summary?', `${metric} so far — ${number(n)}. Target — ${number(goal)}.`,
        'Use the precise metric and progress reported by the trigger.');
    }
    if (t.kind === 'peer_benchmark') {
      const ctr = m.performance?.ctr;
      const avg = category?.peer_stats?.avg_ctr;
      if (![ctr, avg].every(Number.isFinite)) { return null; }
      return this.plan(ctx, `Your click-through rate is ${pct(ctr)} against the category average of ${pct(avg)}`,
        'Want the comparison checklist?', `Check the same period and audience before drawing conclusions. ${snapshot(m)} Review which listing photo and service visitors see first.`,
        'Compare rates from the latest two snapshots without inferring a cause.');
    }
    if (t.kind === 'category_trend_movement' && p.query && Number.isFinite(p.delta_yoy)) {
      return this.plan(ctx, `Searches for “${p.query}” are ${p.delta_yoy < 0 ? 'down' : 'up'} ${pct(p.delta_yoy)} year on year`,
        `Want a draft for your ${area} listing?`, `“Questions about ${p.query}? Message ${m.identity.name} to discuss which options are available.”`,
        'Connect the search movement with the listing without claiming a new service.');
    }
    const item = itemFor(category, t);
    if (t.kind === 'supply_alert' && p.molecule && p.affected_batches?.length) {
      const batches = p.affected_batches.join(', ');
      const reference = clean(item?.source);
      return this.plan(ctx, `${reference || 'Stock alert'} — ${p.manufacturer || ''} ${p.molecule}, batches ${batches}. Check your ${area} stock`,
        'Want a batch-check note for your pharmacist?',
        `Check the packs and purchase register against ${batches}. Verify the notice with the responsible pharmacist before acting. ${item?.source || ''}`,
        'Check the named lots against the alert before taking action.', { detail: reference });
    }
    if (!item) { return null; }
    const source = clean(item.source || item.publication);
    const title = clean(item.title || item.key_finding || item.summary);
    const summary = clean(item.summary || item.key_finding || title);
    if (!title && !summary) { return null; }
    const action = clean(item.actionable);
    const citation = source ? `${source} — ` : '';
    if (t.kind === 'cde_opportunity') {
      if (item.date && Date.parse(item.date) <= Date.parse(ctx.now)) { return null; }
      const when = slotTime(item.date);
      const credits = p.credits ?? item.credits;
      const fee = p.fee === 'free_for_members' ? 'free for members' : '';
      return this.plan(ctx, [title, when, credits && `${credits} credits`, fee].filter(Boolean).join(' · '),
        fee && /non.members/i.test(action) ? 'Want the agenda and non-member fee?' : 'Want the session details?', `${citation}${finish(summary)} ${action ? finish(action) : ''}`,
        'Give the event date, credits and actual membership condition.', { price: action, detail: source });
    }
    if (t.kind === 'regulation_change' || item.kind === 'compliance') {
      const deadline = date(p.deadline_iso || item.deadline_iso);
      const detail = summary.split(/(?<=\.)\s/)[0];
      const heading = title.replace(/\s+effective\s+\d{4}-\d{2}-\d{2}$/i, match => deadline ? '' : match);
      const lead = [heading, detail !== title ? detail : ''].filter(Boolean).map(finish).join(' ');
      const point = action ? finish(action) : 'Review the supplied notice with the responsible person.';
      return this.plan(ctx, `${citation}${lead}`,
        `Want an audit checklist for ${area}${deadline ? ' before ' + deadline : ''}?`,
        `${citation}${finish(summary)} 1) ${point} 2) Record who checked it and the review date.`,
        `Use the current ${source || 'compliance notice'} and flag the local review${deadline ? ' before ' + deadline : ''}.`,
        { detail: source });
    }
    const cohort = m.customer_aggregate?.high_risk_adult_count;
    const highRisk = /high[-_ ]risk/i.test([item.patient_segment, title, summary].join(' '));
    const anchor = highRisk && cohort ? `for your ${number(cohort)} high-risk adults` : `for ${m.identity.name}`;
    const trial = item.trial_n ? `${number(item.trial_n)} participants. ` : '';
    const finding = summary.split(/(?<=\.)\s/)[0];
    const short = finding.includes('%') && (highRisk || finding.length > 100);
    const highlight = short || title === finding || !title ? finding : finish(title) + ' ' + finding;
    const subject = /fluoride varnish/i.test(title) && !/fluoride/i.test(highlight) ? 'Fluoride varnish recall. ' : '';
    const fact = `${citation}${subject}${highlight}`;
    return this.plan(ctx, fact, `Want the study summary ${anchor}?`,
      `${citation}${trial}${finish(summary)} ${action ? finish(action) : ''}`, `Summarise the linked finding${source ? ' from ' + source : ''} ${anchor} without assuming it applies to everyone.`,
      { hi: `${highRisk && cohort ? number(cohort) + ' high-risk adults ke liye ' : ''}Short summary bhejun?`, detail: source });
  }
}

module.exports = new EngagementStrategy();
