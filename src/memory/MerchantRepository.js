'use strict';

const contexts = require('./contextStore');
const memory = require('./MemoryStore');
const states = require('./StateManager');

// The raw store is the single version authority. All writes are synchronous.
// Only materialize indices for lookup and conversation state for actual recipients.
class MerchantRepository {
  _ingest(scope, id, version, payload, apply) {
    const previous = contexts.get(scope, id);
    if (previous?.version >= version) {
      return contexts.upsert(scope, id, version, payload);
    }
    apply(previous?.payload);
    return contexts.upsert(scope, id, version, payload);
  }

  _attachCategory(m, category) {
    m.category = category;
    m.metrics.peerMedianCtr = category?.peer_stats?.avg_ctr ?? null;
    const agg = m.customer_aggregate;
    m.merchantState = states.compute(m.merchantId, {
      subscriptionStatus: m.subscription.status,
      hasActiveCampaign: m.campaigns.some(c => c?.status === 'active'),
      awaitingMerchantReply: m.conversationHistory.at(-1)?.speaker === 'vera',
      ctr: m.metrics.currentCtr,
      peerMedianCtr: m.metrics.peerMedianCtr,
      viewsDelta7d: m.performance?.delta_7d?.views_pct,
      activeCustomerConversations: m.customerContexts.size,
      lapsedCustomers: agg.lapsed_180d_plus,
      totalCustomers: agg.total_unique_ytd,
      hasStaleSignals: m.signals.some(s => String(s).startsWith('stale_posts')),
      hasPerformanceData: Boolean(m.performance),
    }).state;
  }

  ingestMerchantContext(id, version, payload) {
    return this._ingest('merchant', id, version, payload, () => {
      const m = memory.getOrCreate(id);
      memory.replaceContext(id, payload, version);
      this._attachCategory(m, contexts.getPayload('category', m.scope));
    });
  }

  ingestCategoryContext(slug, version, payload) {
    return this._ingest('category', slug, version, payload, () => {
      for (const id of memory.allMerchantIds()) {
        const m = this.getMerchant(id);
        if (m.currentVersion.merchant && m.scope === slug) {
          this._attachCategory(m, payload);
        }
      }
    });
  }

  ingestCustomerContext(id, version, payload) {
    if (!payload.merchant_id) {
      return { accepted: false, reason: 'customer_payload_missing_merchant_id' };
    }
    return this._ingest('customer', id, version, payload, previous => {
      const old = this.getMerchant(previous?.merchant_id);
      old?.customerContexts.delete(id);
      memory.getOrCreate(payload.merchant_id);
      memory.storeCustomer(payload.merchant_id, id, payload, version);
    });
  }

  ingestTriggerContext(id, version, payload) {
    if (!payload.merchant_id) {
      return { accepted: false, reason: 'trigger_payload_missing_merchant_id' };
    }
    return this._ingest('trigger', id, version, payload, previous => {
      const old = this.getMerchant(previous?.merchant_id);
      if (old) {
        old.triggerHistory = old.triggerHistory.filter(t => t.triggerId !== id);
      }
      const m = memory.getOrCreate(payload.merchant_id);
      m.triggerHistory.push({ triggerId: id, version, payload });
    });
  }

  getMerchant(id) {
    return memory.getMerchant(id);
  }

  getMerchantsByState(state) {
    return memory.allMerchantIds().filter(id => this.getMerchant(id)?.merchantState === state);
  }

  assembleContextBundle(merchantId, triggerId) {
    const merchant = this.getMerchant(merchantId);
    const trigger = contexts.getPayload('trigger', triggerId);
    if (!merchant?.currentVersion.merchant || trigger?.merchant_id !== merchantId) {
      return null;
    }
    const category = contexts.getPayload('category', merchant.scope);
    const customer = merchant.customerContexts.get(trigger.customer_id) ?? null;
    return { merchant, category, trigger, customer };
  }

  resolveActiveTriggers(ids = []) {
    const resolved = [];
    for (const triggerId of new Set(ids)) {
      const payload = contexts.getPayload('trigger', triggerId);
      if (payload) {
        resolved.push({ merchantId: payload.merchant_id, triggerId, payload });
      }
    }
    return resolved;
  }

  clearAll() {
    contexts.clear();
    states.clear();
    memory.clear();
  }
}

module.exports = new MerchantRepository();
