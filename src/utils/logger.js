'use strict';

const { createLogger, format, transports } = require('winston');
const config = require('../config');

// Emit operational details only. Do not persist message contents or merchant
// identifiers in rotating log files after the evaluation.
const logger = createLogger({
  level: config.log.level,
  format: format.combine(
    format(info => {
      for (const key of Object.keys(info)) {
        if (!['level', 'message', 'method', 'status', 'durationMs', 'strategy', 'code'].includes(key)) {
          delete info[key];
        }
      }
      return info;
    })(),
    format.timestamp(), format.json()
  ),
  transports: [new transports.Console()],
  exitOnError: false,
});
logger.forRequest = requestId => logger.child({ requestId });
module.exports = logger;
