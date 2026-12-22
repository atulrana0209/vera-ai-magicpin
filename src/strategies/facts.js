'use strict';

const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const label = value => clean(value).replace(/_/g, ' ');
const number = value => Number.isFinite(value) ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '';
const pct = value => `${number(Math.abs(value) * 100)}%`;
const finish = text => /[.!?।]$/.test(text) ? text : `${text}.`;
const list = value => Array.isArray(value) ? value : [];
const date = iso => {
  if (!iso || !Number.isFinite(Date.parse(iso))) { return ''; }
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};
function slotTime(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) { return ''; }
  const time = new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  });
  return `${date(iso)}, ${time.replace(':00', '').toLowerCase()}`;
}

function activeOffer(merchant, now) {
  return list(merchant.offers).find(o => {
    const end = o?.valid_till ?? o?.expires_at ?? o?.end_date ?? o?.ended;
    const start = o?.started ?? o?.starts_at;
    return o?.status === 'active' && clean(o.title) && (!end || Date.parse(end) > Date.parse(now))
      && (!start || Date.parse(start) <= Date.parse(now));
  });
}

function contact(m) {
  const owner = clean(m.identity?.owner_first_name);
  if (m.scope === 'dentists' && owner && !/^dr\b/i.test(owner)) { return `Dr. ${owner}`; }
  return owner || clean(m.identity?.name);
}

function language(identity) {
  return clean(identity?.language_pref || identity?.preferred_language || identity?.languages?.[0]).toLowerCase();
}
function hindi(identity) {
  return /^(hi\b|hindi|hinglish)/.test(language(identity));
}

function snapshot(m) {
  const p = m.performance || {};
  const period = p.window_days ? ` in ${p.window_days} days` : '';
  const views = Number.isFinite(p.views) ? `${number(p.views)} profile views` : '';
  const calls = Number.isFinite(p.calls) ? `${number(p.calls)} calls` : '';
  const both = [views, calls].filter(Boolean).join(' and ');
  return both ? `Your listing had ${both}${period}.` : '';
}

function itemFor(category, trigger) {
  const data = trigger.payload || {};
  const id = data.top_item_id || data.digest_item_id || data.alert_id;
  if (id) { return list(category?.digest).find(i => i?.id === id); }
  const inline = data.top_item || data.digest_item || trigger.digest || data.digest ||
    (data.title || data.summary ? data : null);
  if (inline) { return inline; }
  // Use a single unambiguous research item only when no item ID was specified.
  if (['research_digest', 'research_digest_release', 'category_research_digest_release'].includes(trigger.kind)) {
    const matches = list(category?.digest).filter(i => i?.kind === 'research' && clean(i.source));
    if (matches.length === 1) { return matches[0]; }
  }
  return null;
}
function cleanVoice(text, category) {
  const taboo = category?.voice?.vocab_taboo ?? category?.voice?.taboos;
  return Boolean(clean(text)) && !/\b(undefined|null|NaN)\b|\{\{|\[(Service|Benefit)\]/i.test(text) &&
    !list(taboo).some(word => clean(word) && text.toLowerCase().includes(word.toLowerCase()));
}

module.exports = { clean, label, number, pct, finish, date, slotTime, list, activeOffer, contact,
  language, hindi, snapshot, itemFor, cleanVoice };
