'use strict';

const store = require('../memory/contextStore');
const contexts = require('../memory/ContextManager');
const merchants = require('../memory/MerchantRepository');
const conversations = require('../memory/conversationStore');
const { generateAckId } = require('../utils/ids');

// Keep the simulation in one process. Health probes must never keep old records alive.
let idleTimer;
function touchSession() {
  if (idleTimer) { idleTimer.refresh(); return; }
  idleTimer = setTimeout(clearAll, 90 * 60 * 1000);
  idleTimer.unref();
}

function pushContext(input) {
  const result = contexts.push(input);
  if (!result.accepted) {
    return result;
  }
  touchSession();
  return { ...result, ack_id: generateAckId(input.contextId, input.version) };
}

function clearAll() {
  clearTimeout(idleTimer);
  idleTimer = null;
  merchants.clearAll();
  conversations.clear();
}

module.exports = { pushContext, touchSession, getContextCounts: () => store.counts(), clearAll };
