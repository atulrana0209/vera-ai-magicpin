'use strict';
const BaseStrategy = require('./BaseStrategy');
const { hindi, clean, snapshot } = require('./facts');

const { chooseSlot } = require('./scheduling');

class FollowUpStrategy extends BaseStrategy {
  constructor() { super('follow_up', []); }
  score({ merchant }) {
    const last = merchant.conversationHistory?.at(-1);
    return last?.speaker === 'merchant' && ['affirmative', 'intent_join', 'question'].includes(last.intent) ? 1 : 0;
  }

  respond({ ctx, plan, intent, message, conv }) {
    const { merchant, customer, trigger } = ctx;
    const hi = hindi(customer?.identity || merchant.identity) || /[\u0900-\u097f]|\b(kya|kaise|haan|bhejo|kitna)\b/i.test(message);
    const send = (body, rationale, cta = 'none') => ({ action: 'send', body, cta, rationale });
    if (intent === 'off_topic') {
      return send(hi ? 'Main sirf is business se judi enquiry mein madad kar sakti hoon.'
        : 'I can help with this business enquiry. That request is outside my scope.', 'Stay within the conversation topic.');
    }
    if (intent === 'gratitude') { return { action: 'end', rationale: 'The recipient acknowledged the message.' }; }
    if (intent === 'price') {
      return send(plan.price || (hi ? 'Iske liye confirmed price abhi available nahi hai.'
        : 'I don’t have a confirmed price for this. Please verify it with the business before proceeding.'),
      'Quote only a price tied to the current request.');
    }
    if (customer) {
      if (intent === 'question' && trigger.kind.startsWith('appointment')) {
        return send(plan.params[2], 'Restate the scheduled time without confirming on the customer’s behalf.');
      }
      if (['recall_due', 'trial_followup'].includes(trigger.kind) || intent === 'reschedule') {
        const timing = chooseSlot({ plan, conv, message, hi, intent, send });
        if (timing) { return timing; }
      }
      return send(plan.next, 'Continue the opted-in request without disclosing merchant data.',
        plan.next.endsWith('?') ? 'open_ended' : 'none');
    }
    if (plan.detail && /\b(source|citation|where.*from|reference|link)\b/i.test(message)) {
      return send(`Source — ${plan.detail}.`, 'Use the citation attached to the current item.');
    }
    if (plan.strategy === 'performance_recovery' && /\b(why|reason|cause|kyun)\b/i.test(message)) {
      const signal = clean(trigger.payload?.likely_driver).replaceAll('_', ' ');
      const detail = signal ? `The ${signal} is a possible factor. ` : '';
      return send(`${detail}The figures show a change, but they don’t establish the cause. ${snapshot(merchant)}`,
        'Explain the limits of the performance evidence. Keep the promised checklist available.');
    }
    if (conv.fulfilled && plan.strategy === 'engagement' && /research_digest/.test(trigger.kind) &&
        /(?:patient|customer).*(?:draft|post|message|whatsapp)|(?:draft|post|message|whatsapp).*(?:patient|customer)/i.test(message)) {
      conv.lastDraft = true;
      return send(`Draft for the clinic to review — “A reminder from ${merchant.identity.name}. Your follow-up schedule depends on your individual needs. Please contact us if you’d like to discuss when to visit next.”`,
        'Provide a patient-friendly draft for review without making a clinical recommendation or contacting patients.');
    }
    if (intent === 'affirmative' && conv.fulfilled === plan.next) {
      // This is approval of a delivered draft, not a second request for it.
      if (plan.next.startsWith('“') || conv.lastDraft) {
        if (plan.strategy === 'retention' || /research_digest/.test(trigger.kind)) {
          return send('Next step — check the wording and the recipient list. Use the draft only for customers who opted in to that type of message.',
            'Keep outreach under merchant control and respect consent.');
        }
        const location = merchant.identity.locality || merchant.identity.name;
        const channel = plan.strategy === 'review' ? 'the original review' :
          (trigger.kind === 'active_planning_intent' ? 'your enquiry reply' : 'your business profile');
        return send(`Next step for ${location} — copy the approved draft into ${channel}, check the details in preview and publish only when you’re ready.`,
          'The owner accepted the draft. Explain the manual approval step without claiming publication.');
      }
      if (plan.strategy === 'performance_recovery') {
        return send(`Next step for ${merchant.identity.name} — record the date of each check, then compare the same weekdays in the next reporting window.`,
          'Move from the completed checklist to an outcome check.');
      }
      if (plan.strategy === 'engagement' && plan.detail) {
        return send(`Next step — review the original notice from ${plan.detail} with your team before making any changes at ${merchant.identity.name}.`,
          'Offer a verification step after the cited material has already been delivered.');
      }
      return { action: 'end', rationale: 'The requested step has already been delivered.' };
    }
    if (trigger.kind === 'review_theme_emerged' && plan.cta === 'open_ended' && intent === 'informational') {
      conv.fulfilled = plan.next;
      conv.lastDraft = true;
      return send(`Draft — “Thank you for the feedback about ${merchant.identity.name}. Please message us privately with the visit date so our team can look into it.”`,
        'Keep personal details out of a public review response.');
    }
    if (trigger.kind === 'festival_upcoming' && !trigger.payload?.festival && !trigger.festival && intent === 'informational') {
      conv.fulfilled = plan.next;
      conv.lastDraft = true;
      const festival = clean(message).slice(0, 50);
      return send(`Draft for your review — “Planning for ${festival}? Message ${merchant.identity.name} with your preferred date to check availability.”`,
        'Use the festival the owner identified, leaving dates and prices open.');
    }
    if (['curious_ask_due', 'scheduled_recurring'].includes(trigger.kind) && (intent === 'informational' || (plan.options && /^[12]$/.test(message.trim())))) {
      const answer = clean(message).slice(0, 80);
      const which = /^(?:1|first|first one)$/i.test(answer) ? 0 : /^(?:2|second|second one)$/i.test(answer) ? 1 : -1;
      const topic = conv.opening.options?.[which] || answer;
      if (which >= 0 && !conv.opening.options) {
        return send('Which service or product do you mean?', 'Clarify an unnumbered selection.', 'open_ended');
      }
      if (which >= 0 && !plan.options?.includes(topic)) {
        return send('That option is no longer listed. Which current service should we feature?', 'Do not reuse an outdated offer.', 'open_ended');
      }
      conv.fulfilled = plan.next;
      conv.lastDraft = true;
      return send(`Draft for ${merchant.identity.name} — “Interested in ${topic}? Message us to check current options and timings.”`,
        'Use the merchant’s answer as the subject of the requested listing draft.');
    }
    if (intent === 'affirmative' || intent === 'question') {
      conv.fulfilled = plan.next;
      const prefix = hi ? 'Yeh raha — ' : (plan.next.startsWith('“') ? 'Draft — ' : '');
      return send(prefix + plan.next, 'Deliver the specific next step offered in this conversation.');
    }
    if (conv.delivered) {
      return { action: 'end', rationale: 'The requested material is already in this conversation.' };
    }
    conv.fulfilled = plan.next;
    return send(plan.next, 'Follow up on the original topic without starting a new pitch.');
  }

  // Standalone replay prompts may arrive without an earlier /tick.
  standalone(merchant) {
    const place = merchant.identity?.name;
    return { action: 'send', cta: 'none',
      body: `Next step for ${place} — review the listing’s contact details and opening hours. ${snapshot(merchant)} No changes have been published.`.trim(),
      rationale: 'No earlier action is linked. Give a reversible next step without claiming completion.' };
  }
}
module.exports = new FollowUpStrategy();
