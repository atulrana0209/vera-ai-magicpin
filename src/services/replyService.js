'use strict';
const { touchSession } = require('./contextService');
const replies = require('../engine/ReplyEngine');
const analytics = require('../memory/AnalyticsManager');

function processReply(input) {
  touchSession();
  const start = Date.now();
  const action = replies.handleReply(input);
  if (input.merchantId) { analytics.recordReply(input.merchantId, Date.now() - start); }
  return action;
}
module.exports = { processReply };
