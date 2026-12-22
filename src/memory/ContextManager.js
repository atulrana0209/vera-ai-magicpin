'use strict';

const merchantRepository = require('./MerchantRepository');

const logger = require('../utils/logger');

/**
 * ContextManager — top-level orchestrator for POST /v1/context.
 *
 * Routes each context push to the correct MerchantRepository ingestion method
 * based on the scope field, then updates analytics regardless of outcome.
 *
 * This is the only module that services/contextService.js should interact with
 * for merchant-memory operations. It returns the exact response shape the
 * controller expects.
 */
class ContextManager {
  /**
   * Processes a context push from the judge.
   *
   * @param {object} params
   * @param {string} params.scope
   * @param {string} params.contextId
   * @param {number} params.version
   * @param {object} params.payload
   * @param {string} params.deliveredAt
   * @param {object} [params.log]
   * @returns {{ accepted: boolean, reason?: string, current_version?: number }}
   */
  push({ scope, contextId, version, payload, log = logger }) {
    log.debug('ContextManager: routing context push', { scope, contextId, version });

    let result;

    switch (scope) {
      case 'merchant':
        result = merchantRepository.ingestMerchantContext(contextId, version, payload);
        break;

      case 'category':
        result = merchantRepository.ingestCategoryContext(contextId, version, payload);
        break;

      case 'customer':
        result = merchantRepository.ingestCustomerContext(contextId, version, payload);
        break;

      case 'trigger':
        result = merchantRepository.ingestTriggerContext(contextId, version, payload);
        break;

      default:
        return { accepted: false, reason: 'invalid_scope' };
    }

    return result;
  }
}

module.exports = new ContextManager();
