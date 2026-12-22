# Choosing a message

1. Resolve each trigger against the current merchant, category and optional customer. Check the trigger's scope, availability and expiry at the supplied `now`.
2. Customer outreach requires an associated record, an allowed WhatsApp channel, a valid opt-in and the relevant consent scope. A promotional opt-in alone cannot authorize an appointment, recall or refill reminder.
3. `StrategySelector` limits candidates to the supplied kind. `ActionRanker` helps sort candidates within eligible topics. Its internal weights have no relationship to the organizer's score.
4. Each strategy returns an opening, CTA, rationale, template parameters and the material to deliver on acceptance. `facts.js` handles active offers, citations, language and Indian local time. Missing or conflicting facts may lead to a clarification or silence.
5. Order proposals by urgency, rank and trigger ID. Commit at most 20. Each merchant and customer has an independent record of keys, message bodies and last send time. Only accepted proposals enter that record.
6. A follow-up checks the current versions again. The bot can draft an answer, describe an offer or request a preference. It has no external booking, publication or payment system.

A missing reference to a particular digest item never silently selects a different study. An unlinked research request may use a single unambiguous, sourced research entry in the category. The rules are deterministic and cannot interpret every possible phrase or unseen event kind.
