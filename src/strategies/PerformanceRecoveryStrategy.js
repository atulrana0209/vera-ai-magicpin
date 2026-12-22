'use strict';

const BaseStrategy = require('./BaseStrategy');
const { label, number, pct, snapshot, activeOffer } = require('./facts');

class PerformanceRecoveryStrategy extends BaseStrategy {
  constructor() {
    super('performance_recovery', ['perf_dip', 'perf_drop', 'perf_spike', 'seasonal_perf_dip']);
  }

  score(ctx) {
    return super.score(ctx) || (ctx.merchant.performance?.delta_7d?.views_pct < -0.2 ? 0.8 : 0);
  }

  compose(ctx) {
    const { merchant: m, trigger: t } = ctx;
    const p = t.payload || {};
    const up = t.kind === 'perf_spike';
    const changes = m.performance?.delta_7d || {};
    const sameWeek = /^(?:7\s*d(?:ays?)?|1\s*w(?:eek)?)$/i.test(p.window || '7d');
    const key = Object.keys(changes)
      .filter(k => k.endsWith('_pct') && Number.isFinite(changes[k]) && (up ? changes[k] > 0 : changes[k] < 0))
      .sort((a,b) => Math.abs(changes[b]) - Math.abs(changes[a]) || a.localeCompare(b))[0];
    const metric = p.metric || (sameWeek && !Number.isFinite(p.delta_pct) ? key?.replace(/_pct$/, '') : '');
    const recent = sameWeek ? changes[metric + '_pct'] : undefined;
    const delta = p.delta_pct ?? recent;
    const local = m.identity.locality || m.identity.name;
    if (Number.isFinite(recent) && Number.isFinite(p.delta_pct) && Math.abs(recent - p.delta_pct) > 0.0001) {
      const movement = n => n === 0 ? 'unchanged' : `${n < 0 ? 'down' : 'up'} ${pct(n)}`;
      return this.plan(ctx, `The alert put ${label(metric)} ${movement(p.delta_pct)}, but ${local}’s current 7-day figures show ${movement(recent)}`,
        'Want to check the two date ranges first?',
        `Check the start and end dates for ${label(metric)} in both reports. Compare the same seven days and check when each report was refreshed before making changes.`,
        'The trigger and current snapshot disagree on the same metric. Reconcile the reporting periods before recommending action.');
    }
    if (!metric || !Number.isFinite(delta) || (up ? delta <= 0 : delta >= 0)) {
      const facts = ['views', 'calls'].filter(k => Number.isFinite(changes[k + '_pct']))
        .map(k => changes[k + '_pct'] === 0 ? `${k} unchanged` : `${k} ${changes[k + '_pct'] < 0 ? 'down' : 'up'} ${pct(changes[k + '_pct'])}`);
      if (!facts.length) { return null; }
      return this.plan(ctx, `The ${up ? 'spike' : 'dip'} alert doesn’t match ${m.identity.name}’s 7-day figures — ${facts.join(' and ')}`,
        'Want a check of the reporting window?', `${snapshot(m)} Compare the alert dates and metric against the previous seven days before changing your listing.`,
        'The alert has no matching movement in the snapshot. Verify the period first.');
    }
    const period = String(p.window || '7d').replace(/^(\d+)d$/, '$1 days');
    const baseline = Number.isFinite(p.vs_baseline) ? ` against a baseline of ${number(p.vs_baseline)}` : '';
    const fact = `${local} — ${label(metric)} ${up ? 'rose' : 'fell'} ${pct(delta)} over ${period}${baseline}.`;
    const offer = activeOffer(m, ctx.now);
    const reason = `${label(metric)} ${up ? 'rose' : 'fell'} ${pct(delta)} over ${period}. Check the listing before inferring a cause.`;
    if (up) {
      const driver = label(p.likely_driver);
      const other = sameWeek && metric === 'calls' && Number.isFinite(changes.views_pct) && changes.views_pct !== 0
        ? ` Profile views ${changes.views_pct > 0 ? 'rose' : 'fell'} ${pct(changes.views_pct)}.` : '';
      const clue = driver ? ` The ${driver} may be a factor.` : other;
      const topic = m.scope === 'gyms' && driver ? 'Want a way to track which enquiries turn into trials?' :
        (m.scope === 'pharmacies' && metric === 'calls' ? 'Want a quick check for missed calls at the counter?' : 'Want a quick way to check what worked?');
      const step = driver ? `Compare ${label(metric)} before and after the ${driver} on matching weekdays.${m.scope === 'gyms' ? ' Ask new callers how they heard about the class and tally how many request a trial.' : ''}`
        : (m.scope === 'pharmacies' && metric === 'calls' ? 'Compare the call log with staffed hours. Look for missed calls at busy times and check that the listed number reaches the counter.'
          : `Compare ${label(metric)} with the previous matching weekdays. Check posted hours and recent edits before attributing the rise to a change. ${snapshot(m)}`);
      return this.plan(ctx, fact + clue, topic, step, reason, { hi: 'Kya kaam kiya, check karne ka plan bhejun?' });
    }
    if (t.kind === 'seasonal_perf_dip' && p.is_expected_seasonal) {
      return this.plan(ctx, `${fact} This is an expected seasonal dip.${offer ? ' Your current offer is “' + offer.title + '”.' : ''}`,
        'Want a low-cost reactivation draft?',
        `For opted-in members only — “Ready to get back into a routine at ${m.identity.name}? Tell us which day suits you.”`, reason);
    }
    const check = m.identity.verified === false ? ' Your business profile is still unverified.' : '';
    const proposal = metric === 'calls' ? 'Check the listed phone number, tap the call button from a second phone and confirm your opening hours.'
      : 'Check your main photo, service names and opening hours against what visitors see on your listing.';
    return this.plan(ctx, fact + check, 'Want a quick listing checklist?',
      proposal + (check ? ' Review the verification options shown on your business profile.' : ''),
      reason, { hi: 'Listing ki quick checklist bhejun?' });
  }
}

module.exports = new PerformanceRecoveryStrategy();
