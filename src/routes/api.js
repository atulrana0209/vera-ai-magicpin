'use strict';
const { Router } = require('express');
const { pushContextHandler } = require('../controllers/contextController');
const { tickHandler } = require('../controllers/tickController');
const { replyHandler } = require('../controllers/replyController');
const { clearAll } = require('../services/contextService');
const config = require('../config');
const router = Router();

router.post('/context', pushContextHandler);
router.post('/tick', tickHandler);
router.post('/reply', replyHandler);

// Optional end-of-evaluation cleanup. No context data is written to disk.
router.post('/teardown', (req, res) => {
  if (config.teardownToken && req.get('authorization') !== `Bearer ${config.teardownToken}`) {
    return res.status(403).json({ accepted: false, reason: 'forbidden' });
  }
  clearAll();
  return res.json({ cleared: true });
});
module.exports = router;
