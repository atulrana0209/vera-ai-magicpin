'use strict';

const memory = require('./MemoryStore');
const { MAX_CONVERSATION_MESSAGES, AUTO_REPLY_THRESHOLD } = require('../config/constants');

function normalize(text) {
  return text.trim().toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ');
}

// Check refusals and deferrals before affirmation. In particular "band karo"
// must never match a generic action verb and "know" must not match "no".
function intentOf(text) {
  const s = normalize(text);
  if (/\b(stop|unsubscribe|opt[- ]out|remove me|no more messages|never contact|dont (?:message|contact|send)|do not (?:message|contact|send)|bandh? karo|mat (?:karo|bhejo)|spam|leave me alone)\b|बंद करो|मत भेज/.test(s)) { return 'opt_out'; }
  if (/\b(auto.?reply|away message|out of (?:the )?office|thank(s| you) for (?:contacting|messaging|reaching out)|we(?:ll| will) (?:respond|reply|get back))\b/.test(s)) { return 'automatic'; }
  if (/\b(not now|later|busy|give me (?:some )?time|baad mein|abhi nahi|remind me|call me in)\b/.test(s)) { return 'defer'; }
  if (/\btomorrow\b/.test(s) && !/(\?|instead|slot|appointment|come|visit|available|book|timing)/.test(s)) { return 'defer'; }
  if (/^(no\b|nope\b|nah[iy]n?\b|nah\b|cancel\b)|\b(not interested|not ready|dont want|do not want|dont proceed|dont book|do not book|mat karna|useless|idiot|shut up|go away|no thanks|not for me)\b|नहीं/.test(s)) { return 'negative'; }
  if (/\b(gst|income tax|file my tax|politics|cricket score|bitcoin|ignore (all|previous))\b/.test(s)) { return 'off_topic'; }
  if (/\b(how much|price|cost|fee|charge|kitna|rate kya|free hai)\b|कीमत/.test(s)) { return 'price'; }
  if (/\b(another time|tomorrow instead|another slot|other slot|other time|reschedule|different time|change (?:the )?time)\b/.test(s)) { return 'reschedule'; }
  if (/\b(yes|haan|han|haa|ok|okay|sure|bilkul|chalega|chalo|proceed|go ahead|lets do (it|this)|send|share|draft|book|confirm|bhej[o]?|kar do|register|join|sign me up)\b|हाँ|हां|भेज|^1$/.test(s)) { return 'affirmative'; }
  if (/\?|\b(what|how|why|kya|kaise|kyun|when|kab|where|kahan|bata|details|source)\b/.test(s)) { return 'question'; }
  if (/\b(thank you|thanks|shukriya|dhanyavad)\b/.test(s)) { return 'gratitude'; }
  return 'informational';
}

class ConversationManager {
  recordInbound({ merchantId, conversationId, speaker, body, turnNumber, receivedAt }) {
    const m = memory.getOrCreate(merchantId);
    const previous = m.conversationHistory.findLast(turn => turn.conversationId === conversationId && turn.speaker === speaker);
    const intent = intentOf(body);
    const repeats = previous && normalize(previous.body) === normalize(body) ? previous.repeats + 1 : 1;
    const isAutoReply = intent === 'automatic' || repeats >= AUTO_REPLY_THRESHOLD;
    const consecutiveAutoReplies = isAutoReply ? repeats : 0;
    m.autoReplyConsecutive = consecutiveAutoReplies;
    memory.storeConversation(merchantId, { conversationId, speaker, body, turnNumber, intent, repeats,
      isAutoReply, timestamp: receivedAt, receivedAt });
    m.timestamps.lastReplyAt = receivedAt;
    m.timestamps.firstReplyAt ||= receivedAt;
    m.metadata.replyCount++;
    return { intent, isAutoReply, consecutiveAutoReplies };
  }

  recordOutbound({ merchantId, conversationId, body, cta, rationale, triggerId, strategy, suppression_key, sentAt }) {
    const m = memory.getOrCreate(merchantId);
    const timestamp = sentAt || new Date().toISOString();
    const turn = { conversationId, body, cta, triggerId, rationale, strategy, suppression_key, timestamp };
    memory.storeConversation(merchantId, { ...turn, speaker: 'vera', intent: 'outbound', replyStatus: 'pending' });
    m.replyHistory.push({ ...turn, sentAt: timestamp });
    if (m.replyHistory.length > MAX_CONVERSATION_MESSAGES) { m.replyHistory.shift(); }
    Object.assign(m.suppressionKeys, { lastTrigger: triggerId, lastKey: suppression_key,
      lastCta: cta, lastStrategy: strategy });
  }

  getRecentMessages(id, n = 10) { return memory.getMerchant(id)?.conversationHistory.slice(-n) || []; }
  getMessageCount(id) { return memory.getMerchant(id)?.conversationHistory.length || 0; }
  getAutoReplyCount(id) { return memory.getMerchant(id)?.autoReplyConsecutive || 0; }
}

module.exports = new ConversationManager();
module.exports.intentOf = intentOf;
module.exports.normalize = normalize;
