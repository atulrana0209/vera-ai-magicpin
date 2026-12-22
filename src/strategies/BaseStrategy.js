'use strict';

const { clean, contact, finish, hindi } = require('./facts');

// A plan pairs the opening with the deliverable promised by its one CTA.
// No external side effects occur during composition.
class BaseStrategy {
  constructor(name, kinds) {
    this.name = name;
    this.kinds = new Set(kinds);
  }

  score({ trigger }) {
    return this.kinds.has(trigger?.kind) ? 1 : 0;
  }

  plan({ merchant, trigger }, fact, question, next, reason, options = {}) {
    const name = contact(merchant);
    if (!name || !clean(fact) || !clean(next)) { return null; }
    const bilingual = hindi(merchant.identity);
    const ask = (bilingual && options.hi) || question;
    const sentence = clean(fact).replace(/^(Your|The|Use|For|It’s|This|Another|Searches|A)\b/, word => word.toLowerCase());
    const params = [name, /[.!?]”$/.test(sentence) ? sentence : finish(sentence), clean(ask)];
    return {
      body: `${name}, ${params[1]} ${params[2]}`,
      params, next: clean(next), strategy: this.name, reason,
      cta: options.cta || 'binary', price: options.price, detail: options.detail, options: options.options,
      suppression_key: trigger?.suppression_key || trigger?.id,
    };
  }
}

module.exports = BaseStrategy;
