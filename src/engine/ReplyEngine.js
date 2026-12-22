'use strict';
const conversations = require('../memory/conversationStore');
const repo = require('../memory/MerchantRepository');
const history = require('../memory/ConversationManager');
const guard = require('./ReplayGuard');
const suppression = require('./SuppressionEngine');
const engine = require('./DecisionEngine');
const followUp = require('../strategies/FollowUpStrategy');
const { cleanVoice } = require('../strategies/facts');

const end = rationale => ({ action: 'end', rationale });
function delay(message) {
  const match = message.match(/(\d+)\s*(min|hour|hr|minute|ghant)/i);
  if (/tomorrow/i.test(message)) { return 86400; }
  return match ? Math.min(86400, Math.max(60, Number(match[1]) * (/^min/i.test(match[2]) ? 60 : 3600))) : 1800;
}

function handleReply(input) {
  const { conversationId: id, merchantId, customerId, fromRole, message, receivedAt, turnNumber } = input;
  const conv = conversations.get(id);
  const intent = history.intentOf(message);
  if (!conv) {
    const m = repo.getMerchant(merchantId);
    const knownSender = fromRole === 'merchant' ? !customerId && m?.currentVersion.merchant
      : customerId && m?.customerContexts.has(customerId);
    if (knownSender) {
      const target = suppression.recipient(m, customerId);
      if (intent === 'opt_out') { target.optedOut = true; }
      if (fromRole === 'merchant' && m.identity?.name && !target.optedOut && intent === 'affirmative') {
        // A standalone intent has no underlying offer or transaction to confirm.
        const reply = followUp.standalone(m);
        if (cleanVoice(reply.body, m.category)) {
          conversations.create({ conversationId: id, merchantId, sendAs: 'vera', triggerId: null });
          conversations.setState(id, 'ended');
          return reply;
        }
      }
    }
    return end('No active conversation matches this reply.');
  }
  const role = conv.customerId ? 'customer' : 'merchant';
  if (role !== fromRole || (merchantId && merchantId !== conv.merchantId) ||
      (customerId || null) !== conv.customerId) {
    return end('The sender does not match this conversation.');
  }
  const merchant = repo.getMerchant(conv.merchantId);
  const recipient = suppression.recipient(merchant, conv.customerId);
  if (intent === 'opt_out') { recipient.optedOut = true; }
  if (recipient.optedOut || conv.state === 'ended') {
    conversations.setState(id, 'ended');
    return end('The recipient has stopped this conversation.');
  }
  if (turnNumber <= conv.lastTurn || Date.parse(receivedAt) < Date.parse(conv.lastReceivedAt || conv.sentAt)) {
    return { action: 'wait', wait_seconds: 60, rationale: 'Ignore a duplicate or out-of-order turn.' };
  }
  conv.lastTurn = turnNumber;
  conv.lastReceivedAt = receivedAt;
  const ctx = repo.assembleContextBundle(conv.merchantId, conv.triggerId);
  if (!ctx || ctx.trigger.kind !== conv.kind || (ctx.trigger.customer_id || null) !== conv.customerId ||
      !engine.isEligible({ ...ctx, now: receivedAt })) {
    conversations.setState(id, 'ended');
    return end('The current trigger, audience or consent no longer permits a reply.');
  }
  ctx.now = receivedAt;
  const normalized = history.normalize(message);
  const repeats = conv.lastInbound === normalized ? conv.repeats + 1 : 1;
  conv.lastInbound = normalized;
  conv.repeats = repeats;
  conversations.appendTurn(id, { from: role, body: message, turn_number: turnNumber, timestamp: receivedAt });
  if (!conv.customerId) {
    history.recordInbound({ ...input, speaker: role, body: message });
  }
  conv.autoStreak = intent === 'automatic' ? (conv.autoStreak || 0) + 1 : 0;
  const decision = guard.evaluate({
    merchant, turnNumber, now: receivedAt, isAutoReply: intent === 'automatic' || repeats >= 3,
    consecutiveAutoReplies: Math.max(conv.autoStreak, repeats), observations: intent === 'negative' ? [{ observation: 'merchant_refused' }] : [],
  });
  let result = decision;
  if (!result && intent === 'defer') {
    result = { action: 'wait', wait_seconds: delay(message), rationale: 'Respect the requested pause.' };
  }
  if (!result) {
    const plan = engine.prepare(ctx);
    result = plan ? followUp.respond({ ctx, plan, conv, message, intent }) : end('The requested details are no longer available.');
  }
  if (result.action === 'send') {
    if (!cleanVoice(result.body, ctx.category) || conv.turns.some(t => t.from === conv.sendAs && t.body === result.body)) {
      result = end('No new, appropriate information to add.');
    } else {
      conv.delivered = true;
      conversations.appendTurn(id, { from: conv.sendAs, body: result.body, timestamp: receivedAt, turn_number: turnNumber + 1 });
      conversations.setState(id, 'active');
      recipient.waitUntil = -Infinity;
      if (!conv.customerId) {
        history.recordOutbound({ merchantId: conv.merchantId, conversationId: id, ...result,
          triggerId: conv.triggerId, strategy: 'follow_up', sentAt: receivedAt });
      }
    }
  }
  if (result.action === 'wait') {
    recipient.waitUntil = Date.parse(receivedAt) + result.wait_seconds * 1000;
    conversations.setState(id, 'waiting', new Date(recipient.waitUntil));
  }
  if (result.action === 'end') {
    conversations.setState(id, 'ended');
    if (intent === 'negative' || decision?.guard === 'auto_reply_threshold') {
      recipient.waitUntil = Date.parse(receivedAt) + 24 * 3600000;
    }
  }
  if (result.action === 'end') { return end(result.rationale); }
  if (result.action === 'wait') { return { action: 'wait', wait_seconds: result.wait_seconds, rationale: result.rationale }; }
  return result;
}
module.exports = { handleReply };
