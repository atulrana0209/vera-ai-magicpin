'use strict';
const { touchSession } = require('./contextService');
const repository = require('../memory/MerchantRepository');
const ticks = require('../memory/TickManager');
const engine = require('../engine/DecisionEngine');

function processTick({ now, availableTriggers = [], log }) {
  touchSession();
  const resolvedTriggers = repository.resolveActiveTriggers(availableTriggers);
  ticks.processTick({ now, activeTriggerIds: availableTriggers, resolvedTriggers, log });
  return { actions: engine.evaluateTick({ now, resolvedTriggers }) };
}

module.exports = { processTick };
