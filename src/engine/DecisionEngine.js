'use strict';

const signals = require('./SignalExtractor');
const inference = require('./InferenceEngine');
const selector = require('./StrategySelector');
const ranker = require('./ActionRanker');
const suppression = require('./SuppressionEngine');
const composer = require('./MessageComposer');
const repository = require('../memory/MerchantRepository');
const conversations = require('../memory/conversationStore');
const history = require('../memory/ConversationManager');
const customers = require('../strategies/CustomerWinbackStrategy');
const { cleanVoice, clean } = require('../strategies/facts');
const { generateConversationId } = require('../utils/ids');
const { MAX_ACTIONS_PER_TICK } = require('../config/constants');
const logger = require('../utils/logger');

function isActive(t, now) {
  const when = Date.parse(now);
  return (!t.expires_at || Date.parse(t.expires_at) > when) &&
    (!t.starts_at || Date.parse(t.starts_at) <= when);
}

function isEligible(ctx) {
  const { merchant, category, trigger, now } = ctx;
  if (!category || !clean(merchant.identity?.name) || !clean(trigger.kind) || !isActive(trigger, now)) {
    return false;
  }
  if (trigger.payload?.category && trigger.payload.category !== merchant.scope) { return false; }
  if (trigger.scope === 'customer' || trigger.customer_id) {
    return trigger.scope === 'customer' && customers.eligible(ctx);
  }
  if (merchant.history.some(h => h.speaker === 'merchant' && history.intentOf(clean(h.body)) === 'opt_out')) {
    return false;
  }
  return trigger.scope === 'merchant' && !customers.kinds.has(trigger.kind);
}

// Keep business time separate from the server clock, including on a later reply.
function prepare(ctx) {
  if (!isEligible(ctx)) { return null; }
  const { merchant, category, trigger, customer, now } = ctx;
  const observations = inference.infer(signals.extract(merchant, category, trigger, customer, now), merchant);
  const choices = selector.selectCandidates(ctx, observations);
  const ranked = ranker.rank(choices, observations, merchant, trigger, merchant.suppressionKeys, Date.parse(now));
  if (!ranked) { return null; }
  const plan = ranked.best.strategyInstance.compose(ctx);
  if (!plan || !cleanVoice(plan.body, category) || !cleanVoice(plan.next, category)) { return null; }
  const final = composer.finalise(plan, merchant, trigger, category, observations, ranked);
  return { ...plan, body: final.message, cta: final.cta, score: ranked.best.total };
}

function evaluateTick({ now, resolvedTriggers }) {
  const actions = [];
  const proposals = [];
  for (const { merchantId, triggerId } of resolvedTriggers) {
    const bundle = repository.assembleContextBundle(merchantId, triggerId);
    if (!bundle) { continue; }
    try {
      const plan = prepare({ ...bundle, now });
      if (plan) { proposals.push({ ...bundle, plan, triggerId }); }
    } catch (error) {
      // A malformed context cannot block unrelated recipients in the batch.
      logger.warn('Unable to compose trigger', { error: error.name });
    }
  }

  // More urgent triggers take precedence. Ties have deterministic ordering.
  proposals.sort((a, b) => (b.trigger.urgency || 0) - (a.trigger.urgency || 0) ||
    b.plan.score - a.plan.score || a.triggerId.localeCompare(b.triggerId));

  for (const { merchant, trigger, customer, plan, triggerId } of proposals) {
    if (actions.length === MAX_ACTIONS_PER_TICK) { break; }
    const merchantId = merchant.merchantId;
    const customerId = customer?.customer_id || null;
    const sendAs = customer ? 'merchant_on_behalf' : 'vera';
    const key = trigger.suppression_key || triggerId;
    const recipient = suppression.recipient(merchant, customerId);
    if (suppression.blocks(recipient, now, key, plan.body)) { continue; }
    if (!customer && merchant.history.some(h => h.speaker === 'vera' &&
      (h.suppression_key === key || h.body === plan.body))) { continue; }

    // This is one synchronous commit. No other request can interleave a second send.
    const conversationId = generateConversationId(merchantId, triggerId);
    const conv = conversations.create({ conversationId, merchantId, customerId, triggerId, sendAs });
    conv.kind = trigger.kind;
    conv.opening = plan;
    conv.sentAt = now;
    conv.lastTurn = 1;
    conversations.appendTurn(conversationId, { from: sendAs, turn_number: 1, body: plan.body, timestamp: now });
    suppression.commit(recipient, now, key, plan.body);
    if (!customer) {
      history.recordOutbound({ merchantId, conversationId, body: plan.body, cta: plan.cta,
        rationale: plan.reason, triggerId, strategy: plan.strategy, suppression_key: key, sentAt: now });
    }
    actions.push({
      conversation_id: conversationId, merchant_id: merchantId, customer_id: customerId,
      send_as: sendAs, trigger_id: triggerId, template_name: `${sendAs}_${plan.strategy}_v1`,
      template_params: plan.params, body: plan.body, cta: plan.cta, suppression_key: key, rationale: plan.reason,
    });
  }
  return actions;
}

module.exports = { evaluateTick, isActive, isEligible, prepare };
