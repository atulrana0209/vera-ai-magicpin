'use strict';

// Run separately once the generator has created expanded/. This checks the
// decision and reply services with fresh in-memory state for every trigger.
// tests/http.test.js covers the HTTP transport and multi-record scenarios.
process.env.LOG_LEVEL = 'error';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clearAll, pushContext } = require('../src/services/contextService');
const { processTick } = require('../src/services/tickService');
const { processReply } = require('../src/services/replyService');

const root = path.resolve(__dirname, '../expanded');
if (!fs.existsSync(path.join(root, 'test_pairs.json'))) {
  console.error('First run verify_vera.py to generate the expanded dataset.');
  process.exit(1);
}
function load(folder) {
  const dir = path.join(root, folder);
  const records = new Map();
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    records.set(path.basename(file, '.json'), JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
  }
  return records;
}
const categories = load('categories');
const merchants = load('merchants');
const customers = load('customers');
const triggers = load('triggers');
assert.deepEqual([categories.size, merchants.size, customers.size, triggers.size], [5,50,200,100]);

const skipped = new Map();
let messages = 0;
for (const [id, t] of triggers) {
  clearAll();
  const m = merchants.get(t.merchant_id);
  const c = customers.get(t.customer_id);
  const now = t.payload?.due_date?.startsWith('2026-11') ? '2026-11-02T10:15:00Z' : '2026-04-26T10:15:00Z';
  function push(scope, contextId, payload) {
    assert.ok(payload, `Missing ${scope} for ${id}`);
    assert.ok(pushContext({ scope, contextId, payload, version: 1, deliveredAt: now }).accepted, id);
  }
  push('category', m.category_slug, categories.get(m.category_slug));
  push('merchant', m.merchant_id, m);
  if (t.customer_id) { push('customer', t.customer_id, c); }
  push('trigger', id, t);
  const tick = () => processTick({ now, availableTriggers: [id] }).actions;
  const actions = tick();
  assert.ok(actions.length <= 1, id);
  assert.deepEqual(tick(), [], `Duplicate send for ${id}`);
  if (!actions.length) {
    skipped.set(t.kind, (skipped.get(t.kind) || 0) + 1);
    continue;
  }
  const [a] = actions;
  messages++;
  assert.equal(a.trigger_id, id);
  assert.equal(a.merchant_id, t.merchant_id, id);
  assert.equal(a.customer_id, t.customer_id || null, id);
  assert.equal(a.send_as, t.scope === 'customer' ? 'merchant_on_behalf' : 'vera', id);
  assert.ok(a.body && a.rationale && a.template_name && a.template_params?.length, id);
  assert.doesNotMatch(a.body, /undefined|NaN|\{\{|<phone>/, id);
  assert.ok((a.body.match(/\?/g) || []).length <= 1, id);
  const sent = new Set([a.body]);
  function turn(message, turnNumber) {
    const result = processReply({ conversationId: a.conversation_id, merchantId: t.merchant_id,
      customerId: t.customer_id || null, fromRole: t.scope, message, turnNumber, receivedAt: now });
    assert.ok(['send', 'wait', 'end'].includes(result.action), id);
    if (result.action === 'send') {
      assert.ok(result.body && !sent.has(result.body), `Blank or repeated answer for ${id}`);
      sent.add(result.body);
    }
    return result.action;
  }
  assert.equal(turn('Yes, please send it', 2), 'send', id);
  turn("OK let's do it", 3);
  assert.equal(turn('STOP', 4), 'end', id);
}
clearAll();
assert.ok(messages > 0);
console.log(`Checked ${triggers.size} triggers. Sent ${messages} openings and withheld ${triggers.size - messages}.`);
console.table(Object.fromEntries(skipped));
console.log('Routing, repeat ticks, follow-ups and STOP checks passed. This is a functional test.');
