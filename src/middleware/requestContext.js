'use strict';
const { generateRequestId } = require('../utils/ids');
const logger = require('../utils/logger');

function requestContext(req, res, next) {
  const requestId = req.get('x-request-id') || generateRequestId();
  res.locals.requestId = requestId;
  res.locals.startedAt = Date.now();
  res.locals.observability = {};
  req.log = logger.forRequest(requestId);
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Vera-Engine', 'vera-deterministic-v2');
  res.on('finish', () => {
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    req.log[level]('request completed', {
      method: req.method, status: res.statusCode, durationMs: Date.now() - res.locals.startedAt,
      strategy: res.locals.observability.strategy,
    });
  });
  next();
}
module.exports = requestContext;
