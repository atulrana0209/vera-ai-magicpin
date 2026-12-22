'use strict';

// Use one loopback server, fresh state before every case, and no paid services.
process.env.LOG_LEVEL = 'error';
process.env.TEARDOWN_TOKEN = 'local-test-only';
process.env.RATE_LIMIT_MAX = '900';
process.env.MAX_CONTEXT_SIZE_BYTES = '512000';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const createApp = require('../app');
const { clearAll } = require('../src/services/contextService');
const { triggers } = require('../dataset/triggers_seed.json');
const { merchants } = require('../dataset/merchants_seed.json');
const { customers } = require('../dataset/customers_seed.json');

const april = '2026-04-26T10:15:00Z';
const next = '2026-04-26T10:16:00Z';
const november = '2026-11-02T10:15:00Z';
let server, url;
before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}/v1/`;
});
after(() => server.close());
beforeEach(() => clearAll());

async function api(route, data, status = 200, headers = {}) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  };
  const response = await fetch(url + route, options);
  const result = await response.json();
  assert.equal(response.status, status, `${route} returned ${JSON.stringify(result).slice(0, 240)}`);
  return result;
}
function push(scope, payload, version = 1, status = 200) {
  const key = { merchant: 'merchant_id', category: 'slug', customer: 'customer_id', trigger: 'id' }[scope];
  return api('context', { scope, payload, version, context_id: payload[key], delivered_at: april }, status);
}
async function fixture(n) {
  const t = structuredClone(triggers[n - 1]);
  const m = structuredClone(merchants.find(x => x.merchant_id === t.merchant_id));
  const c = structuredClone(customers.find(x => x.customer_id === t.customer_id));
  const cat = structuredClone(require(`../dataset/categories/${m.category_slug}.json`));
  // Trigger before owner and category. The order is intentional.
  await push('trigger', t);
  if (c) { await push('customer', c); }
  await push('category', cat);
  await push('merchant', m);
  return { t, m, c, cat };
}
async function tick(trigger, now = april) {
  const available_triggers = Array.isArray(trigger) ? trigger : [trigger.id];
  return (await api('tick', { now, available_triggers })).actions;
}
function reply(a, message, turn = 2, at = next, overrides = {}) {
  return api('reply', { conversation_id: a.conversation_id, merchant_id: a.merchant_id,
    customer_id: a.customer_id || null, from_role: a.customer_id ? 'customer' : 'merchant',
    turn_number: turn, message, received_at: at, ...overrides });
}

const evidence = [
  /JIDA.*38%.*124/, /DCI.*1\.0 mSv/, /Priya.*6-month cleaning.*5 Nov, 6 pm/,
  /calls fell 50%.*12/, /Pro.*12 days.*₹4,999/, /Diwali.*Haircut @ ₹99/,
  /Kavya.*8 Nov/, /Haircut.*Kapra/, /38 days.*30%.*24/, /DC vs MI.*7:30 pm/,
  /4 reviews.*late delivery/, /145 reviews.*150/, /Thali @ ₹149.*office/,
  /views fell 30%.*seasonal/, /Rashmi.*57 days/, /kids.*yoga camp/i,
  /Sumitra.*trial.*22 Apr/, /atorvastatin.*AT2024-1102/, /28 Apr.*रीफ़िल/,
  /ORS.*sunscreen/, /unverified.*postcard/, /Digital impressions.*2 credits/,
  /Smile Studio.*1\.3 km.*199.*299/, /calls rose 15%.*yoga/, /38 days.*180/,
];

for (const [index, trigger] of triggers.entries()) {
  test(`${trigger.kind} uses the right details, honours YES and suppresses repeats`, async () => {
    const { t } = await fixture(index + 1);
    const now = t.kind === 'recall_due' ? november : april;
    const actions = await tick([t.id, t.id, 'unknown'], now);
    assert.equal(actions.length, 1);
    const [a] = actions;
    assert.equal(a.merchant_id, t.merchant_id);
    assert.equal(a.customer_id, t.customer_id || null);
    assert.equal(a.trigger_id, t.id);
    assert.equal(a.suppression_key, t.suppression_key);
    assert.equal(a.send_as, t.customer_id ? 'merchant_on_behalf' : 'vera');
    assert.match(a.body, evidence[index]);
    assert.doesNotMatch(a.body, /undefined|null|NaN|\{\{|<phone>|Christmas/i);
    assert.ok(a.template_name && a.template_params.length && a.rationale && a.cta);
    assert.deepEqual(await tick(t, now), []);
    const accepted = await reply(a, 'Yes, please send it', 2, now);
    assert.equal(accepted.action, 'send', JSON.stringify(accepted));
    assert.ok(accepted.body && accepted.body !== a.body);
    assert.equal((await reply(a, 'STOP', 3, now)).action, 'end');
    assert.equal((await reply(a, 'OK', 4, now)).action, 'end');
  });
}

test('system endpoints and authenticated teardown return the actual counts', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  const health = await api('healthz');
  assert.equal(health.status, 'ok');
  assert.deepEqual(health.contexts_loaded, { category: 1, merchant: 1, customer: 1, trigger: 1 });
  const meta = await api('metadata');
  for (const field of ['team_name', 'team_members', 'contact_email', 'model', 'approach', 'version', 'submitted_at']) {
    assert.ok(meta[field]?.length);
  }
  await api('teardown', {}, 403);
  assert.equal((await api('healthz')).contexts_loaded.trigger, 1);
  await api('teardown', {}, 200, { authorization: 'Bearer local-test-only' });
  assert.equal((await api('healthz')).contexts_loaded.trigger, 0);
  assert.deepEqual(await tick(t, november), []);
  assert.equal((await reply(a, 'yes', 2, november)).action, 'end');
});

test('newer digest replaces previous content even mid-conversation, same version is a no-op', async () => {
  const { t, cat } = await fixture(1);
  const [a] = await tick(t);
  const item = cat.digest.find(d => d.id === t.payload.top_item_id);
  item.summary = 'The revised sample shows 17% lower recurrence.';
  item.trial_n = 900;
  const newer = await push('category', cat, 2);
  item.summary = 'Do not use this ignored update';
  const duplicate = await push('category', cat, 2);
  assert.equal(newer.ack_id, duplicate.ack_id);
  assert.equal(newer.stored_at, duplicate.stored_at);
  assert.equal((await push('category', cat, 1, 409)).current_version, 2);
  const result = await reply(a, 'Haan, bhejo');
  assert.match(result.body, /900 participants.*17%/);
  assert.doesNotMatch(result.body, /38%|ignored update/);
  assert.equal((await reply(a, 'Haan, bhejo')).action, 'wait');
});

test('merchant refresh removes stale offers and keys survive a refresh', async () => {
  const { t, m } = await fixture(6);
  delete m.offers;
  m.identity.owner_first_name = 'Maya';
  await push('merchant', m, 2);
  const [a] = await tick(t);
  assert.match(a.body, /Maya.*Diwali/);
  assert.doesNotMatch(a.body, /Haircut|₹99/);
  m.identity.owner_first_name = 'Riya';
  await push('merchant', m, 3);
  assert.deepEqual(await tick(t, next), []);
});

test('missing customer, mismatched owner, wrong channel and an opt-out suppress delivery', async () => {
  const { c, t } = await fixture(3);
  await push('customer', { ...c, merchant_id: 'different' }, 2);
  assert.deepEqual(await tick(t, november), []);
  await push('customer', { ...c, preferences: { channel: 'email' } }, 3);
  assert.deepEqual(await tick(t, november), []);
  await push('customer', { ...c, consent: { ...c.consent, scope: ['promotional_offers'] } }, 4);
  assert.deepEqual(await tick(t, november), []);
  await push('customer', c, 5);
  const [a] = await tick(t, november);
  await push('customer', { ...c, consent: { ...c.consent, revoked_at: november } }, 6);
  assert.equal((await reply(a, 'yes', 2, november)).action, 'end');
});

test('alternative slot honours preference, and a withdrawn slot cannot be confirmed', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  assert.equal((await reply(a, 'STOP', 2, november, { customer_id: 'someone_else' })).action, 'end');
  assert.match((await reply(a, 'another slot?', 2, november)).body, /6 Nov, 5 pm/);
  t.payload.available_slots.pop();
  await push('trigger', t, 2);
  assert.match((await reply(a, 'haan', 3, november)).body, /ab list mein nahi/);
});

test('opt-out blocks future outreach across triggers only for the same recipient', async () => {
  const { t } = await fixture(1);
  const [a] = await tick(t);
  assert.equal((await reply(a, 'Band karo, please')).action, 'end');
  const second = triggers[1];
  await push('trigger', second);
  assert.deepEqual(await tick(second, next), []);
  const { t: reminder } = await fixture(3);
  assert.equal((await tick(reminder, november)).length, 1);
});

test('defer, auto-reply, duplicate and old timestamp never send a new message', async () => {
  const { t } = await fixture(11);
  const [a] = await tick(t);
  assert.equal((await reply(a, 'busy, remind me in 2 hours')).wait_seconds, 7200);
  assert.equal((await reply(a, 'yes', 3, april)).action, 'wait');
  const auto = 'Thank you for contacting us, we will reply soon';
  for (const [turn, expected] of [[3, 'wait'], [4, 'wait'], [5, 'end']]) {
    assert.equal((await reply(a, auto, turn)).action, expected);
  }
});

test('simultaneous ticks choose the urgent action once, then expire old triggers', async () => {
  const { t } = await fixture(1);
  const urgent = { ...triggers[1], urgency: 5 };
  await push('trigger', urgent);
  const actions = (await Promise.all(Array.from({ length: 6 }, () => tick([t.id, urgent.id])))).flat();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].trigger_id, urgent.id);
  assert.deepEqual(await tick(t, t.expires_at), []);
});

test('same suppression key is independent across merchants, with at most 20 actions per tick', async () => {
  const { t, m } = await fixture(6);
  const ids = [];
  for (let i = 0; i < 21; i++) {
    const merchant_id = 'merchant_' + i;
    const id = 'event_' + i;
    await push('merchant', { ...m, merchant_id });
    await push('trigger', { ...t, merchant_id, id });
    ids.push(id);
  }
  const first = await tick(ids);
  assert.equal(first.length, 20);
  const remainder = await tick(ids, next);
  assert.equal(remainder.length, 1);
  assert.equal(new Set(first.concat(remainder).map(a => a.conversation_id)).size, 21);
});

test('invalid JSON, malformed trigger, oversized request and invalid replies fail cleanly', async () => {
  assert.equal((await api('context', '{invalid', 400)).reason, 'invalid_json');
  await api('context', { content: 'x'.repeat(512001) }, 413);
  await push('trigger', { id: 'broken', merchant_id: 'm' }, 1, 400);
  await push('trigger', { ...triggers[2], scope: 'merchant' }, 1, 400);
  await api('context', { scope: 'constructor', context_id: 'bad', version: 1, delivered_at: april, payload: {} }, 400);
  await api('tick', { now: 'invalid' }, 400);
  await api('reply', { message: 'yes' }, 400);
  assert.equal((await api('healthz')).status, 'ok');
});

test('a missing reference cannot silently select another study', async () => {
  const { t } = await fixture(1);
  t.payload.top_item_id = 'not-in-this-category';
  await push('trigger', t, 2);
  assert.deepEqual(await tick(t), []);
  delete t.payload.top_item_id;
  await push('trigger', t, 3);
  assert.match((await tick(t))[0].body, /JIDA/);
});

test('an earlier opt-out in supplied history prevents outreach', async () => {
  const { t, m } = await fixture(6);
  m.conversation_history.push({ from: 'merchant', body: 'Do not message me again', ts: april });
  await push('merchant', m, 2);
  assert.deepEqual(await tick(t), []);
});

test('a standalone merchant request can receive one next step and a later STOP is binding', async () => {
  const { t, m } = await fixture(6);
  const a = { conversation_id: 'standalone', merchant_id: m.merchant_id };
  assert.match((await reply(a, 'I want to join')).body, /Next step/);
  assert.equal((await reply(a, 'I want to join')).action, 'end');
  assert.equal((await reply({ ...a, conversation_id: 'new' }, 'STOP')).action, 'end');
  assert.deepEqual(await tick(t, next), []);
});

test('a real appointment needs relevant consent and returns a local time', async () => {
  const { t, c } = await fixture(3);
  t.kind = 'appointment_tomorrow';
  t.payload = { appointment_at: '2026-11-03T11:30:00Z' };
  await push('trigger', t, 2);
  const consent = { ...c.consent, scope: ['promotional_offers'] };
  await push('customer', { ...c, consent }, 2);
  assert.deepEqual(await tick(t, november), []);
  consent.scope = ['appointment_reminders'];
  await push('customer', { ...c, consent }, 3);
  const [a] = await tick(t, november);
  assert.equal(a.send_as, 'merchant_on_behalf');
  assert.match(a.body, /3 Nov, 5 pm/);
  assert.match((await reply(a, 'When is the appointment?', 2, november)).body, /3 Nov, 5 pm/);
});

test('a pricing question receives a supplied price, and a refusal ends the conversation', async () => {
  const { t } = await fixture(5);
  const [a] = await tick(t);
  assert.match((await reply(a, 'Kitna price hai?')).body, /₹4,999/);
  assert.equal((await reply(a, "No thanks, don't proceed", 3)).action, 'end');
});

// Additional checks for multi-turn conversations and context changes.
test('a merchant who commits after a question gets an actionable next step', async () => {
  const { t } = await fixture(4);
  const [a] = await tick(t);
  const explanation = await reply(a, 'Why did calls drop?');
  assert.equal(explanation.action, 'send');
  const yes = await reply(a, "OK let's do it. What's next?", 3);
  assert.equal(yes.action, 'send');
  assert.notEqual(yes.body, explanation.body);
  assert.match(yes.body, /phone|call button/i);
});

test('an accepted draft leads to a publishing step without claiming publication', async () => {
  const { t } = await fixture(6);
  const [a] = await tick(t);
  const draft = await reply(a, 'Yes please');
  assert.match(draft.body, /Diwali/);
  const ready = await reply(a, "Looks good, let's do it", 3);
  assert.equal(ready.action, 'send');
  assert.match(ready.body, /publish|post/i);
  assert.doesNotMatch(ready.body, /has been published|is now live|just posted/i);
});

test('a commitment on the fifth incoming turn is still handled', async () => {
  const { t } = await fixture(13);
  const [a] = await tick(t);
  assert.equal((await reply(a, 'Okay, send it', 5)).action, 'send');
  assert.equal((await reply(a, 'send it again', 6)).action, 'end');
});

test('supply and compliance messages show the source and the concrete change up front', async () => {
  const { t } = await fixture(2);
  const [reg] = await tick(t);
  assert.match(reg.body, /Dental Council of India circular/i);
  assert.match(reg.body, /1\.5 mSv.*1\.0 mSv/);
  const { t: stock } = await fixture(18);
  const [alert] = await tick(stock);
  assert.match(alert.body, /CDSCO alert/);
  assert.match(alert.body, /AT2024-1102.*AT2024-1108/);
});

test('a fresh bulletin with a different source uses that source in the answer', async () => {
  const { t, cat } = await fixture(2);
  const item = { id: 'fresh', kind: 'compliance', title: 'Logbook update',
    source: 'Regional bulletin 11', summary: 'Keep 4 registers.', actionable: 'Review your logbook.' };
  await push('category', { ...cat, digest: [item, ...cat.digest] }, 2);
  await push('trigger', { ...t, payload: { digest_item_id: item.id } }, 2);
  const [a] = await tick(t);
  assert.match(a.body, /Regional bulletin 11/);
  assert.match(a.body, /4 registers/);
  const cite = await reply(a, 'Can you share the source?');
  assert.match(cite.body, /Regional bulletin 11/);
  assert.doesNotMatch(cite.body, /DCI|radiograph|mSv/);
});

test('performance analysis uses the largest matching movement, independent of field order', async () => {
  const { t, m } = await fixture(24);
  await push('merchant', { ...m, performance: { ...m.performance, delta_7d: { views_pct: 0.01, calls_pct: 0.27 } } }, 2);
  await push('trigger', { ...t, payload: {} }, 2);
  const [a] = await tick(t);
  assert.match(a.body, /calls rose 27%/);
  assert.doesNotMatch(a.body, /kids yoga/);
});

test('a new performance snapshot cannot silently contradict a week-old figure in a trigger', async () => {
  const { t, m } = await fixture(4);
  await push('merchant', { ...m, performance: { ...m.performance, delta_7d: { calls_pct: 0.11 } } }, 2);
  const [a] = await tick(t);
  assert.match(a.body, /11%/);
  assert.doesNotMatch(a.body, /calls fell 50%/);
});

test('an explicit trigger interval stays separate from a seven-day snapshot', async () => {
  const { t } = await fixture(4);
  await push('trigger', { ...t, payload: { metric: 'calls', delta_pct: -0.14, window: '30d' } }, 2);
  assert.match((await tick(t))[0].body, /calls fell 14% over 30 days/);
});

test('bulk order planning opens with a usable local enquiry and keeps bulk pricing separate', async () => {
  const { t } = await fixture(13);
  const [a] = await tick(t);
  assert.match(a.body, /Indiranagar/);
  assert.match(a.body, /“[^”]*(headcount|people|meals)[^”]*”/i);
  assert.doesNotMatch(a.body, /free delivery/i);
  const quote = await reply(a, 'How much will it cost?');
  assert.match(quote.body, /149/);
  assert.match(quote.body, /bulk|group/i);
});

test('an opted-in recall lists two real choices, and option two means the second displayed time', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  assert.match(a.body, /5 Nov, 6 pm.*6 Nov, 5 pm/);
  const second = await reply(a, '2', 2, november);
  assert.match(second.body, /6 Nov, 5 pm/);
  assert.match(second.body, /preference|pasand/);
  assert.doesNotMatch(second.body, /booking confirmed|book ho gaya/i);
});

test('a bare YES after a two-time choice never picks a time for the customer', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  const answer = await reply(a, 'haan', 2, november);
  assert.equal(answer.action, 'send');
  assert.match(answer.body, /1.*2/);
  assert.doesNotMatch(answer.body, /aapki preference hai/);
});

test('slot numbering survives a refresh and a removed time is never silently reassigned', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  t.payload.available_slots[1] = { iso: '2026-11-09T17:00:00+05:30' };
  await push('trigger', t, 2);
  const answer = await reply(a, '2', 2, november);
  assert.match(answer.body, /ab list mein nahi|no longer listed/);
  assert.doesNotMatch(answer.body, /9 Nov.*preference/);
});

test('a customer price question uses only the matching active service', async () => {
  const { t, m } = await fixture(3);
  const [a] = await tick(t, november);
  const cost = await reply(a, 'Kitna charge hai?', 2, november);
  assert.match(cost.body, /299/);
  assert.doesNotMatch(cost.body, /499/);
  await push('merchant', { ...m, offers: [{ title: 'Deep Cleaning @ ₹999', status: 'active' }] }, 2);
  const refreshed = await reply(a, 'price?', 3, november);
  assert.doesNotMatch(refreshed.body, /₹/);
});

test('weekday evening preference is applied before chronological order', async () => {
  const { t } = await fixture(3);
  t.payload.available_slots = [
    { iso: '2026-11-07T18:30:00+05:30' },
    { iso: '2026-11-09T18:00:00+05:30' },
    { iso: '2026-11-10T17:00:00+05:30' },
  ];
  await push('trigger', t, 2);
  const [a] = await tick(t, november);
  assert.match(a.body, /9 Nov.*10 Nov/);
  assert.doesNotMatch(a.body, /7 Nov/);
});

test('a timing question is distinct from a request for a pause', async () => {
  const { t } = await fixture(3);
  const [a] = await tick(t, november);
  const q = await reply(a, 'Could I come tomorrow instead?', 2, november);
  assert.equal(q.action, 'send');
  assert.doesNotMatch(q.body, /booking confirmed|confirmed for tomorrow/i);
});

test('a refill via a caregiver considers morning delivery without revealing medicines', async () => {
  const { t } = await fixture(19);
  const [a] = await tick(t);
  assert.match(a.body, /सुबह/);
  assert.doesNotMatch(a.body, /Sharma|atorvastatin|metformin|diabetes/i);
});

test('gym winback uses a preferred time without disclosing personal health goals', async () => {
  const { t } = await fixture(15);
  const [a] = await tick(t);
  assert.match(a.body, /weekday evening/i);
  assert.doesNotMatch(a.body, /weight|fat|slim/i);
});

test('Saturday match advice uses a matching category bulletin, while other days avoid that claim', async () => {
  const { t } = await fixture(10);
  await push('trigger', { ...t, payload: { ...t.payload, match_time_iso: '2026-04-25T19:30:00+05:30' } }, 2);
  const [a] = await tick(t, '2026-04-25T10:30:00Z');
  assert.match(a.body, /Saturday.*12%|12%.*Saturday/);
  assert.match(a.body, /magicpin order data/i);
});

test('an injected positive review gets a thank-you without an apology for late delivery', async () => {
  const { t } = await fixture(11);
  await push('trigger', { ...t, payload: { theme: 'friendly_staff', sentiment: 'pos', occurrences_30d: 7 } }, 2);
  const [a] = await tick(t);
  assert.match(a.body, /7 reviews.*friendly staff/);
  const answer = await reply(a, 'please draft');
  assert.match(answer.body, /thank.*friendly staff/i);
  assert.doesNotMatch(answer.body, /sorry|delivery/i);
});

test('a research follow-up can turn into a customer draft without sharing the cohort count', async () => {
  const { t } = await fixture(1);
  const [a] = await tick(t);
  const summary = await reply(a, 'Yes send the summary');
  assert.match(summary.body, /38%/);
  const note = await reply(a, 'Draft a message for my patients', 3);
  assert.equal(note.action, 'send');
  assert.match(note.body, /draft.*clinic/i);
  assert.doesNotMatch(note.body, /124|high.risk|38%|sent to your/i);
});

test('a service choice honors the displayed price and rejects one withdrawn after the opening', async () => {
  const { t, m } = await fixture(8);
  const [a] = await tick(t);
  const answer = await reply(a, 'second one');
  assert.match(answer.body, /Hair Spa @ ₹499/);
  await push('merchant', { ...m, offers: m.offers.slice(0, 1) }, 2);
  const removed = await reply(a, '2', 3);
  assert.match(removed.body, /no longer listed/);
  assert.doesNotMatch(removed.body, /499/);
});

test('an unrelated question gets a boundary and the original thread can continue', async () => {
  const { t } = await fixture(11);
  const [a] = await tick(t);
  const answer = await reply(a, 'Can you also file my GST?');
  assert.equal(answer.action, 'send');
  assert.match(answer.body, /business enquiry/);
  assert.match((await reply(a, 'ok send me the reply', 3)).body, /late delivery/);
});
