'use strict';

const { validateContextBody } = require('../validators/schemas');
const { pushContext } = require('../services/contextService');
const { success } = require('../utils/response');

function pushContextHandler(req, res) {
  try {
    validateContextBody(req.body);
  } catch (err) {
    const reason = err.details?.some(e => e.field === 'scope') ? 'invalid_scope' : 'invalid_context';
    return res.status(400).json({ accepted: false, reason, details: err.details || err.message });
  }
  const { scope, context_id: contextId, version, payload, delivered_at: deliveredAt } = req.body;
  if (scope === 'trigger' && (!payload.kind || !payload.scope)) {
    return res.status(400).json({ accepted: false, reason: 'invalid_trigger' });
  }
  const result = pushContext({ scope, contextId, version, payload, deliveredAt, log: req.log });
  if (!result.accepted) {
    return res.status(result.reason === 'stale_version' ? 409 : 400).json(result);
  }
  return success(res, result);
}

module.exports = { pushContextHandler };
