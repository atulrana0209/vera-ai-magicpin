'use strict';

const rateLimit = require('express-rate-limit');
const config = require('../config');
const { fail } = require('../utils/response');

module.exports = function createRateLimiter() {
  return rateLimit({
    windowMs: config.rateLimit.windowMs,
    max: config.rateLimit.max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: req => req.method === 'GET' && req.path === '/v1/healthz',
    keyGenerator: req => req.ip || req.socket.remoteAddress,
    handler: (req, res) => fail(res, 429, 'rate_limit_exceeded', 'Please wait for the current window to reset.'),
  });
};
